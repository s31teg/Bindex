"use client";

import { Flashlight, Keyboard } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  adjustFromScan,
  lookupCode,
  nameCodes,
  takeOneOut,
  undoFromScan,
} from "@/app/(app)/scan/actions";
import {
  BottomSheet,
  IconButton,
  SegmentedControl,
  useToast,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import {
  CAMERA_PROBLEM_TEXT,
  type CameraProblem,
  cameraProblemFromError,
  canRetryCamera,
  checkCameraSupport,
} from "./camera";
import { createScanDecider, type Take } from "./decide";
import { decodePhoto, grabFrame, loadDetector, readCodes } from "./decode";
import { frameToView, liveCrop, type Size, scanSquare } from "./geometry";
import { ManualEntry } from "./manual-entry";
import {
  captionFor,
  type Marker,
  type ScanCode,
  type TakeOutcome,
} from "./markers";
import { pauseAfter } from "./pace";
import { choosePhotoCode, type PhotoOption } from "./photo-choice";
import { PhotoChoiceSheet, type PhotoChoiceState } from "./photo-choice-sheet";
import { ScanCaption } from "./scan-caption";
import { browserStorage, openingMode, storeMode } from "./scan-mode";
import { ScanOverlay } from "./scan-overlay";
import {
  isSheetResult,
  ScanSheet,
  type SheetResult,
  type SheetStatus,
} from "./scan-sheet";
import { codeKey } from "./sighting";
import {
  createTakeKeys,
  NoAnswerError,
  outcomeOfAnswerError,
  withDeadline,
} from "./take-keys";
import type { CodeName, ScanItem, ScanLookup, ScanMode } from "./types";
import "./scan-dark.css";

type CameraState =
  | { status: "starting" }
  | { status: "running" }
  | { status: "unavailable"; problem: CameraProblem };

const MODES = [
  { value: "look", label: "Look up" },
  { value: "take", label: "Take out" },
  { value: "count", label: "Count" },
] as const;

const newKey = () =>
  `${Date.now().toString(36)}-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;

const nameOf = (item: ScanItem) =>
  item.spec ? `${item.name} ${item.spec}` : item.name;

function leftText(item: ScanItem): string {
  if (item.quantity === 0) return "None left.";
  if (item.state === "low") {
    return `${item.quantity} left. Low${item.min ? `, minimum ${item.min}` : ""}.`;
  }
  return `${item.quantity} left.`;
}

/** How many readings in a row may fail to load the decoder before the screen says so. */
const DECODER_FAILURES = 3;

/**
 * The scan screen. With a secure page and a camera it reads the rear camera
 * several times a second and outlines every code in view. The square in the
 * middle decides: one code in it is taken by itself once it has been the only
 * one, steady, for about half a second; several are never guessed, and the
 * person taps the one they want, as they tap a code outside the square. What
 * is read and taken is decided in decide.ts, which has no browser in it; this
 * component feeds it the camera's readings, taps and sheets and runs what it
 * says. Without a camera it says why in a sentence and offers a photo of the
 * label or the typed code. A Bindex label link is read whatever its host and
 * letter case; the server decides what the text is (see handlers.ts).
 */
export function Scanner({ mode: modeParam }: { mode?: string } = {}) {
  const router = useRouter();
  const toast = useToast();
  const [decider] = useState(createScanDecider);
  // The idempotency keys of Take out: a take whose outcome is unknown keeps its key for a while.
  const [takeKeys] = useState(() => createTakeKeys(newKey));
  const [mode, setModeState] = useState<ScanMode>("look");
  const [camera, setCamera] = useState<CameraState>({ status: "starting" });
  const [torch, setTorch] = useState<{ supported: boolean; on: boolean }>({
    supported: false,
    on: false,
  });
  const [requests, setRequests] = useState(0);
  const [result, setResult] = useState<SheetResult | null>(null);
  const [status, setStatus] = useState<SheetStatus | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualMessage, setManualMessage] = useState<string | null>(null);
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [view, setView] = useState<Size>({ width: 0, height: 0 });
  const [photoChoice, setPhotoChoice] = useState<PhotoChoiceState | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const markersRef = useRef<Marker[]>([]);
  const namesRunRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modeRef = useRef<ScanMode>(mode);
  const wantedRef = useRef(true);
  const runRef = useRef(0);
  const decoderFailuresRef = useRef(0);
  const backoffRef = useRef(0);
  modeRef.current = mode;
  const busy = requests > 0;

  // A visit opens in the mode its address names (?mode=take-out, from a
  // shortcut or the Home Screen), else the one used last on this device. Read
  // after the first render, so the server's markup and the browser's agree.
  useEffect(() => {
    const opening = openingMode(modeParam, browserStorage());
    modeRef.current = opening;
    setModeState(opening);
  }, [modeParam]);

  const setMode = useCallback(
    (next: ScanMode) => {
      modeRef.current = next;
      setModeState(next);
      storeMode(browserStorage(), next);
      // A code that was half confirmed in the old mode starts again in the new one.
      decider.modeChanged(performance.now());
    },
    [decider],
  );

  // --- What a scan does ---------------------------------------------------------------

  const closeSheet = useCallback(() => {
    setResult(null);
    setStatus(null);
    decider.resume("sheet", performance.now());
  }, [decider]);

  const showTaken = useCallback(
    (taken: { item: ScanItem; movementId: number }) => {
      const { item, movementId } = taken;
      toast.show({
        message: `Removed 1 ${nameOf(item)}. ${leftText(item)}`,
        kind: item.state === "ok" ? "success" : "info",
        action: {
          label: "Undo",
          onAction: async () => {
            try {
              const undone = await undoFromScan({
                movementId,
                itemId: item.id,
              });
              toast.show(
                undone.ok
                  ? {
                      message: `Put back 1 ${nameOf(undone.data.item)}. ${undone.data.item.quantity} left.`,
                    }
                  : { message: undone.error.message, kind: "error" },
              );
            } catch {
              toast.show({
                message: "Could not undo. Check the connection.",
                kind: "error",
              });
            }
          },
        },
      });
    },
    [toast],
  );

  const handleLookup = useCallback(
    (lookup: ScanLookup) => {
      if (lookup.kind === "place" || lookup.kind === "count-line") {
        const href = lookup.kind === "place" ? lookup.place.href : lookup.href;
        router.push(href as Route);
        return;
      }
      if (isSheetResult(lookup)) {
        // Reading stays paused until the sheet closes.
        decider.pause("sheet", performance.now());
        setStatus(null);
        setResult(lookup);
      }
    },
    [router, decider],
  );

  /**
   * Looks `raw` up, or takes it in Take out. `decided` is true for a take the
   * decision asked for (the scan or a tap), which it has already marked as
   * running; a typed code or a choice from a photo starts its own request, and
   * is refused, quietly, when a request for the same code is still running.
   */
  const handleText = useCallback(
    async (raw: string, decided = false) => {
      const text = raw.trim();
      if (!text) return;
      const key = codeKey(text);
      if (!decided && !decider.begin(key, performance.now())) {
        toast.show({
          message:
            modeRef.current === "take"
              ? "Already taking that one."
              : "Already looking that one up.",
        });
        return;
      }
      setRequests((count) => count + 1);
      const taking = modeRef.current === "take";
      // Not known until the server answers: a call that throws or never answers leaves it unknown.
      let outcome: TakeOutcome = "unknown";
      try {
        if (taking) {
          // The same key as the last try of this code whose outcome is unknown, so a take that was done is not done twice.
          const taken = await withDeadline(
            takeOneOut({ text, key: takeKeys.keyFor(key, performance.now()) }),
          );
          if (!taken.ok) {
            // A refusal is an answer. An answer that says the server failed is not: it may or may not have taken it.
            outcome = outcomeOfAnswerError(taken.error.code);
            toast.show({
              message:
                outcome === "unknown"
                  ? `${taken.error.message} It may or may not have been taken. Tap the label to try again; within two minutes it is not taken twice.`
                  : taken.error.message,
              kind: "error",
            });
          } else if (taken.data.kind === "taken") {
            outcome = "ok";
            showTaken(taken.data);
          } else {
            outcome = "ok";
            handleLookup(taken.data.lookup);
          }
        } else {
          const found = await withDeadline(
            lookupCode({ text, mode: modeRef.current }),
          );
          if (!found.ok) {
            outcome = "refused";
            toast.show({ message: found.error.message, kind: "error" });
          } else {
            outcome = "ok";
            handleLookup(found.data);
          }
        }
      } catch (error) {
        const silent = error instanceof NoAnswerError;
        toast.show({
          message: taking
            ? `${silent ? "No answer from Bindex" : "Could not reach Bindex"}. It may or may not have been taken. Tap the label to try again; within two minutes it is not taken twice.`
            : "Could not reach Bindex. Check the connection and try again.",
          kind: "error",
        });
      } finally {
        setRequests((count) => Math.max(0, count - 1));
        const now = performance.now();
        if (taking) takeKeys.settle(key, outcome, now);
        // However it ended, whatever is in view now is held: nothing is retried by itself.
        decider.finish(key, now, outcome);
      }
    },
    [decider, takeKeys, handleLookup, showTaken, toast],
  );

  const handleTextRef = useRef(handleText);
  handleTextRef.current = handleText;

  /** Runs what the decision asked for. */
  const runTakes = useCallback((takes: Take[]) => {
    for (const take of takes) void handleTextRef.current(take.value, true);
  }, []);

  // --- Quick amounts in the sheet ----------------------------------------------------------

  const adjust = useCallback(async (item: ScanItem, amount: number) => {
    try {
      const done = await adjustFromScan({
        itemId: item.id,
        locationId: item.locationId,
        delta: amount,
        key: newKey(),
      });
      if (!done.ok) {
        setStatus({ kind: "error", message: done.error.message });
        return;
      }
      const { movementId } = done.data;
      setResult({ kind: "item", item: done.data.item });
      setStatus({
        kind: "ok",
        message:
          amount < 0
            ? `Removed ${-amount}. ${done.data.item.quantity} left.`
            : `Added ${amount}. ${done.data.item.quantity} left.`,
        undo: async () => {
          try {
            const undone = await undoFromScan({ movementId, itemId: item.id });
            if (undone.ok) {
              setResult({ kind: "item", item: undone.data.item });
              setStatus({
                kind: "ok",
                message: `Undone. ${undone.data.item.quantity} left.`,
              });
            } else {
              setStatus({ kind: "error", message: undone.error.message });
            }
          } catch {
            setStatus({
              kind: "error",
              message: "Could not undo. Check the connection.",
            });
          }
        },
      });
    } catch {
      setStatus({
        kind: "error",
        message: "Could not reach Bindex. Check the connection.",
      });
    }
  }, []);

  // --- Photo and typed code ----------------------------------------------------------------

  const showMarkers = useCallback((next: Marker[]) => {
    if (next.length === 0 && markersRef.current.length === 0) return;
    markersRef.current = next;
    setMarkers(next);
  }, []);

  const closePhotoChoice = useCallback(() => {
    namesRunRef.current += 1;
    setPhotoChoice(null);
    decider.resume("photo", performance.now());
  }, [decider]);

  const choosePhotoOption = useCallback(
    (option: PhotoOption) => {
      namesRunRef.current += 1;
      setPhotoChoice(null);
      // The request starts first, so reading stays paused until it is done.
      void handleTextRef.current(option.value);
      decider.resume("photo", performance.now());
    },
    [decider],
  );

  /** A tap on a marker takes that code, whatever the square says. */
  const pickMarker = useCallback(
    (marker: Marker) => runTakes(decider.tap(performance.now(), marker.key)),
    [decider, runTakes],
  );

  // The "Type a code" sheet: the camera does not read behind it, and what is in view when it closes is not a new scan.
  const openManual = useCallback(() => {
    decider.pause("typing", performance.now());
    setManualOpen(true);
  }, [decider]);

  const closeManual = useCallback(() => {
    setManualOpen(false);
    decider.resume("typing", performance.now());
  }, [decider]);

  const readPhoto = useCallback(
    async (file: File) => {
      setManualMessage(null);
      setRequests((count) => count + 1);
      try {
        const choice = choosePhotoCode(await decodePhoto(file));
        if (choice.kind === "none") {
          setManualMessage(
            "No label found in that photo. Move closer, keep the label flat and in good light, and try again.",
          );
          return;
        }
        if (choice.kind === "one") {
          closeManual();
          await handleTextRef.current(choice.value);
          return;
        }
        // Several different codes: never guess. List them, with names when the lookup knows them.
        decider.pause("photo", performance.now());
        closeManual();
        const run = ++namesRunRef.current;
        setPhotoChoice({
          options: choice.options,
          more: choice.more,
          names: {},
          named: false,
          failed: false,
        });
        let names: Record<string, CodeName> = {};
        let failed = false;
        try {
          const answer = await nameCodes({
            texts: choice.options.map((option) => option.value),
          });
          if (answer.ok) {
            names = Object.fromEntries(
              answer.data.names.map((entry) => [entry.text, entry]),
            );
          } else {
            failed = true;
          }
        } catch {
          // The list still works with the codes alone.
          failed = true;
        }
        if (run === namesRunRef.current) {
          setPhotoChoice((current) =>
            current ? { ...current, names, named: true, failed } : current,
          );
        }
      } catch {
        const loaded = await loadDetector().then(
          () => true,
          () => false,
        );
        setManualMessage(
          loaded
            ? "That photo could not be read. Try another one."
            : CAMERA_PROBLEM_TEXT.decoder,
        );
      } finally {
        setRequests((count) => Math.max(0, count - 1));
      }
    },
    [decider, closeManual],
  );

  const submitCode = useCallback(
    (text: string) => {
      setManualMessage(null);
      void handleTextRef.current(text);
      closeManual();
    },
    [closeManual],
  );

  // --- The camera -------------------------------------------------------------------------------

  const stopCamera = useCallback(() => {
    runRef.current += 1;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    const video = videoRef.current;
    if (video) video.srcObject = null;
    decider.clearView(performance.now());
    markersRef.current = [];
    setMarkers([]);
    setTorch((current) => ({ ...current, on: false }));
  }, [decider]);

  const startCamera = useCallback(async () => {
    const problem = checkCameraSupport({
      isSecureContext: window.isSecureContext,
      hasMediaDevices: Boolean(navigator.mediaDevices?.getUserMedia),
    });
    if (problem) {
      setCamera({ status: "unavailable", problem });
      return;
    }
    stopCamera();
    const run = runRef.current;
    decoderFailuresRef.current = 0;
    backoffRef.current = 0;
    setCamera({ status: "starting" });
    // Warm the decoder while the camera opens.
    void loadDetector().catch(() => undefined);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
    } catch (error) {
      if (run === runRef.current) {
        setCamera({
          status: "unavailable",
          problem: cameraProblemFromError(error),
        });
      }
      return;
    }
    const video = videoRef.current;
    if (run !== runRef.current || !video || !wantedRef.current) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    streamRef.current = stream;
    video.srcObject = stream;
    video.muted = true;
    await video.play().catch(() => undefined);
    const track = stream.getVideoTracks()[0];
    const capabilities = (track?.getCapabilities?.() ?? {}) as {
      torch?: boolean;
    };
    setTorch({ supported: Boolean(capabilities.torch), on: false });
    setCamera({ status: "running" });

    /** The decoder could not be loaded: back off, and after a few tries say so and stop. */
    const decoderFailed = () => {
      decoderFailuresRef.current += 1;
      if (decoderFailuresRef.current >= DECODER_FAILURES) {
        stopCamera();
        setCamera({ status: "unavailable", problem: "decoder" });
        return;
      }
      backoffRef.current = 1000 * 2 ** (decoderFailuresRef.current - 1);
    };

    /** One reading: grab what is on the screen, decode it, and let the decision mark and take. */
    const read = async () => {
      const stage = stageRef.current;
      if (!stage) return;
      const size = { width: stage.clientWidth, height: stage.clientHeight };
      // Nothing is read until the picture and the box that shows it both have a size.
      const crop = liveCrop(
        { width: video.videoWidth, height: video.videoHeight },
        size,
      );
      if (!crop) return;
      try {
        await loadDetector();
      } catch {
        if (run === runRef.current) decoderFailed();
        return;
      }
      decoderFailuresRef.current = 0;
      canvasRef.current ??= document.createElement("canvas");
      // The reading is dated by when its picture was taken, not by when the decoder finished with it:
      // a dwell is time the label stood still in the pictures, whatever the decoder took.
      const grabbedAt = performance.now();
      const frame = grabFrame(video, canvasRef.current, crop);
      const found = frame ? await readCodes(frame) : [];
      if (run !== runRef.current) return;
      const codes: ScanCode[] = found.map((code) => ({
        value: code.value,
        frame: code.points,
        crop,
        points: code.points.map((point) => frameToView(point, crop, size)),
      }));
      const takes = decider.reading(grabbedAt, codes, scanSquare(size));
      showMarkers(decider.markers());
      runTakes(takes);
    };

    const tick = async () => {
      if (run !== runRef.current) return;
      const started = performance.now();
      try {
        if (!decider.paused() && !document.hidden && video.readyState >= 2) {
          await read();
        } else {
          showMarkers(decider.age(started));
        }
      } catch {
        // A frame that cannot be read is skipped; the next one tries again.
      }
      if (run === runRef.current) {
        const backoff = backoffRef.current;
        backoffRef.current = 0;
        timerRef.current = setTimeout(
          tick,
          pauseAfter(performance.now() - started) + backoff,
        );
      }
    };
    timerRef.current = setTimeout(tick, pauseAfter(0));
  }, [stopCamera, showMarkers, decider, runTakes]);

  useEffect(() => {
    wantedRef.current = true;
    void startCamera();
    // The page is on the screen again: what the camera shows when it restarts is not a new scan.
    const onShown = () => {
      decider.viewReturned();
      if (wantedRef.current && !streamRef.current) void startCamera();
    };
    const onVisibility = () => {
      if (document.hidden) stopCamera();
      else onShown();
    };
    // A page restored from the back/forward cache (pagehide stopped its camera); a first load is not one.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) onShown();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("pagehide", stopCamera);
    return () => {
      wantedRef.current = false;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("pagehide", stopCamera);
      stopCamera();
    };
  }, [startCamera, stopCamera, decider]);

  // The size of the box that holds the video: the markers and the square are placed in it.
  const unavailableNow = camera.status === "unavailable";
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || unavailableNow) return;
    const measure = () =>
      setView((current) =>
        current.width === stage.clientWidth &&
        current.height === stage.clientHeight
          ? current
          : { width: stage.clientWidth, height: stage.clientHeight },
      );
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [unavailableNow]);

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torch.on;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorch((current) => ({ ...current, on: next }));
    } catch {
      toast.show({ message: "The torch did not turn on.", kind: "error" });
    }
  }

  // --- Drawing ---------------------------------------------------------------------------------------

  const unavailable = camera.status === "unavailable";
  const modeControl = (
    <SegmentedControl
      items={MODES}
      value={mode}
      label="What a scan does"
      onChange={(value) => setMode(value as ScanMode)}
    />
  );
  const sheets = (
    <>
      <ScanSheet
        result={result}
        onClose={closeSheet}
        onAmount={adjust}
        onStartCheck={(code) =>
          router.push(`/check/start?place=${encodeURIComponent(code)}` as Route)
        }
        status={status}
      />
      <PhotoChoiceSheet
        choice={photoChoice}
        onChoose={choosePhotoOption}
        onClose={closePhotoChoice}
      />
      <BottomSheet open={manualOpen} onClose={closeManual} title="Type a code">
        {manualOpen && (
          <ManualEntry
            onSubmitText={submitCode}
            onPhoto={readPhoto}
            busy={busy}
            message={manualMessage}
          />
        )}
      </BottomSheet>
    </>
  );

  return (
    <div
      data-scan-screen=""
      className={cx(
        "relative flex flex-col overflow-hidden bg-bg text-ink",
        "max-lg:fixed max-lg:inset-x-0 max-lg:top-0 max-lg:bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] max-lg:z-20",
        "lg:mx-auto lg:my-6 lg:h-[36rem] lg:max-w-xl lg:rounded-lg lg:border lg:border-wall",
      )}
    >
      <h1 className="sr-only">Scan</h1>
      {unavailable ? (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] pt-[calc(16px+env(safe-area-inset-top))] pb-4 lg:pt-4">
          <p className="type-h1 m-0" aria-hidden="true">
            Scan
          </p>
          {modeControl}
          <ManualEntry
            reason={CAMERA_PROBLEM_TEXT[camera.problem]}
            onRetryCamera={
              canRetryCamera(camera.problem)
                ? () => void startCamera()
                : undefined
            }
            onSubmitText={submitCode}
            onPhoto={readPhoto}
            busy={busy}
            message={manualMessage}
            lead={camera.problem === "decoder" ? "code" : "photo"}
          />
        </div>
      ) : (
        <div
          ref={stageRef}
          className="relative min-h-0 flex-1 overflow-hidden bg-bg"
        >
          {/* The picture is for the eyes. What it holds is said by the caption and by a button on every code. */}
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="absolute inset-0 size-full object-cover"
          />
          {/* The row itself takes no taps, so the empty parts of it never cover a code that is shown under it; the controls do. */}
          <div
            data-scan-controls=""
            className="pointer-events-none absolute z-20 right-[max(0.75rem,env(safe-area-inset-right))] left-[max(0.75rem,env(safe-area-inset-left))] top-[calc(12px+env(safe-area-inset-top))] flex flex-wrap items-center gap-2 max-[359px]:justify-between lg:top-3"
          >
            <span className="pointer-events-auto flex-none rounded-md bg-scrim">
              <IconButton
                icon={Keyboard}
                label="Type a code"
                onClick={openManual}
              />
            </span>
            {/* Under 360 px the modes take their own row, so no label breaks in two. */}
            <div className="pointer-events-auto order-last min-w-0 basis-full rounded-md bg-scrim p-0.5 min-[360px]:order-none min-[360px]:flex-1 min-[360px]:basis-0">
              {modeControl}
            </div>
            {torch.supported ? (
              <span
                className={cx(
                  "pointer-events-auto flex-none rounded-md",
                  torch.on ? "bg-inverse" : "bg-scrim",
                )}
              >
                <IconButton
                  icon={Flashlight}
                  label="Torch"
                  aria-pressed={torch.on}
                  onClick={toggleTorch}
                  className={torch.on ? "text-on-inverse" : undefined}
                />
              </span>
            ) : (
              <span className="size-11 flex-none" aria-hidden="true" />
            )}
          </div>
          <ScanOverlay markers={markers} view={view} onPick={pickMarker} />
          <ScanCaption
            text={captionFor(markers, {
              starting: camera.status === "starting",
              busy,
              mode,
            })}
          />
        </div>
      )}
      {sheets}
    </div>
  );
}
