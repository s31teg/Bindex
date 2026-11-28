"use client";

import { Keyboard, Zap } from "lucide-react";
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
import { extractCode } from "@/lib/codes";
import {
  CAMERA_PROBLEM_TEXT,
  type CameraProblem,
  cameraProblemFromError,
  canRetryCamera,
  checkCameraSupport,
} from "./camera";
import { decodePhoto, grabFrame, loadDetector, readCodes } from "./decode";
import { frameToView, liveCrop, type Size, scanSquare } from "./geometry";
import { ManualEntry } from "./manual-entry";
import {
  captionFor,
  type Marker,
  type Sighted,
  updateMarkers,
} from "./markers";
import { pauseAfter } from "./pace";
import { choosePhotoCode, type PhotoOption } from "./photo-choice";
import { PhotoChoiceSheet, type PhotoChoiceState } from "./photo-choice-sheet";
import { createRepeatFilter } from "./repeat-filter";
import { browserStorage, openingMode, storeMode } from "./scan-mode";
import { ScanOverlay } from "./scan-overlay";
import {
  isSheetResult,
  ScanSheet,
  type SheetResult,
  type SheetStatus,
} from "./scan-sheet";
import { agree, classify } from "./sighting";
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

/**
 * The scan screen. With a secure page and a camera it reads the rear camera
 * several times a second and outlines every code it finds. The square in the
 * middle decides: one code in it is taken by itself once two readings in a row
 * agree; several are never guessed, and the person taps the one they want, as
 * they tap a code outside the square. Without a camera it says why in a
 * sentence and offers a photo of the label or the typed code. A Bindex label
 * link is read whatever its host and letter case; the server decides what the
 * text is (see handlers.ts).
 */
export function Scanner({ mode: modeParam }: { mode?: string } = {}) {
  const router = useRouter();
  const toast = useToast();
  const [mode, setModeState] = useState<ScanMode>("look");
  const [camera, setCamera] = useState<CameraState>({ status: "starting" });
  const [torch, setTorch] = useState<{ supported: boolean; on: boolean }>({
    supported: false,
    on: false,
  });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SheetResult | null>(null);
  const [status, setStatus] = useState<SheetStatus | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualMessage, setManualMessage] = useState<string | null>(null);
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [view, setView] = useState<Size>({ width: 0, height: 0 });
  const [photoChoice, setPhotoChoice] = useState<PhotoChoiceState | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const markersRef = useRef<Marker[]>([]);
  const candidateRef = useRef<string | null>(null);
  const namesRunRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const filterRef = useRef(createRepeatFilter());
  const pausedRef = useRef(false);
  const modeRef = useRef<ScanMode>(mode);
  const lastKeyRef = useRef<string | null>(null);
  const wantedRef = useRef(true);
  const runRef = useRef(0);
  modeRef.current = mode;

  // A visit opens in the mode its address names (?mode=take-out, from a
  // shortcut or the Home Screen), else the one used last on this device. Read
  // after the first render, so the server's markup and the browser's agree.
  useEffect(() => {
    const opening = openingMode(modeParam, browserStorage());
    modeRef.current = opening;
    setModeState(opening);
  }, [modeParam]);

  const setMode = useCallback((next: ScanMode) => {
    modeRef.current = next;
    setModeState(next);
    storeMode(browserStorage(), next);
  }, []);

  // --- What a scan does ---------------------------------------------------------------

  const resume = useCallback(() => {
    // A label still in view when the sheet closes is not a new scan.
    if (lastKeyRef.current) {
      filterRef.current.hold(lastKeyRef.current, performance.now());
    }
    pausedRef.current = false;
  }, []);

  const closeSheet = useCallback(() => {
    setResult(null);
    setStatus(null);
    resume();
  }, [resume]);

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
        setStatus(null);
        setResult(lookup);
      }
    },
    [router],
  );

  const handleText = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      lastKeyRef.current = extractCode(text) ?? text;
      pausedRef.current = true;
      setBusy(true);
      let opened = false;
      try {
        if (modeRef.current === "take") {
          const taken = await takeOneOut({ text, key: newKey() });
          if (!taken.ok) {
            toast.show({ message: taken.error.message, kind: "error" });
          } else if (taken.data.kind === "taken") {
            showTaken(taken.data);
          } else {
            opened = true;
            handleLookup(taken.data.lookup);
          }
        } else {
          const found = await lookupCode({ text, mode: modeRef.current });
          if (!found.ok) {
            toast.show({ message: found.error.message, kind: "error" });
          } else {
            opened = true;
            handleLookup(found.data);
          }
        }
      } catch {
        toast.show({
          message:
            "Could not reach Bindex. Check the connection and try again.",
          kind: "error",
        });
      } finally {
        setBusy(false);
        // Only the sheet or a page change keeps scanning paused.
        if (!opened) pausedRef.current = false;
      }
    },
    [handleLookup, showTaken, toast],
  );

  const handleTextRef = useRef(handleText);
  handleTextRef.current = handleText;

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
    pausedRef.current = false;
  }, []);

  const choosePhotoOption = useCallback((option: PhotoOption) => {
    namesRunRef.current += 1;
    setPhotoChoice(null);
    // The camera stays paused: handleText takes over and resumes it when done.
    void handleTextRef.current(option.value);
  }, []);

  /** A tap on a marker takes that code, whatever the square says. */
  const pickMarker = useCallback((marker: Marker) => {
    if (pausedRef.current) return;
    // The same label taken a moment ago (a double tap) is not taken twice.
    if (!filterRef.current.accept(marker.key, performance.now())) return;
    candidateRef.current = null;
    void handleTextRef.current(marker.value);
  }, []);

  const readPhoto = useCallback(async (file: File) => {
    setManualMessage(null);
    setBusy(true);
    try {
      const choice = choosePhotoCode(await decodePhoto(file));
      if (choice.kind === "none") {
        setManualMessage(
          "No label found in that photo. Move closer, keep the label flat and in good light, and try again.",
        );
        return;
      }
      setManualOpen(false);
      if (choice.kind === "one") {
        await handleTextRef.current(choice.value);
        return;
      }
      // Several different codes: never guess. List them, with names when the lookup knows them.
      pausedRef.current = true;
      const run = ++namesRunRef.current;
      setPhotoChoice({
        options: choice.options,
        more: choice.more,
        names: {},
        named: false,
      });
      let names: Record<string, CodeName> = {};
      try {
        const answer = await nameCodes({
          texts: choice.options.map((option) => option.value),
        });
        if (answer.ok) {
          names = Object.fromEntries(
            answer.data.names.map((entry) => [entry.text, entry]),
          );
        }
      } catch {
        // The list still works with the codes alone.
      }
      if (run === namesRunRef.current) {
        setPhotoChoice((current) =>
          current ? { ...current, names, named: true } : current,
        );
      }
    } catch {
      setManualMessage("That photo could not be read. Try another one.");
    } finally {
      setBusy(false);
    }
  }, []);

  const submitCode = useCallback((text: string) => {
    setManualMessage(null);
    setManualOpen(false);
    void handleTextRef.current(text);
  }, []);

  // --- The camera -------------------------------------------------------------------------------

  const stopCamera = useCallback(() => {
    runRef.current += 1;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    const video = videoRef.current;
    if (video) video.srcObject = null;
    candidateRef.current = null;
    markersRef.current = [];
    setMarkers([]);
    setTorch((current) => ({ ...current, on: false }));
  }, []);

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

    /** One reading: grab the square, decode it, mark every code, and take the one the square holds. */
    const read = async () => {
      const crop = liveCrop({
        width: video.videoWidth,
        height: video.videoHeight,
      });
      const stage = stageRef.current;
      if (!crop || !stage) return;
      canvasRef.current ??= document.createElement("canvas");
      const frame = grabFrame(video, canvasRef.current, crop);
      const found = frame ? await readCodes(frame) : [];
      if (run !== runRef.current) return;
      const now = performance.now();
      if (pausedRef.current) {
        // A sheet opened while this reading ran: it is not a scan.
        candidateRef.current = null;
        showMarkers(updateMarkers(markersRef.current, [], now));
        return;
      }
      const size = { width: stage.clientWidth, height: stage.clientHeight };
      const sighting = classify(
        found.map((code) => ({
          value: code.value,
          frame: code.points,
          points: code.points.map((point) => frameToView(point, crop, size)),
        })),
        scanSquare(size),
      );
      const sighted: Sighted[] = sighting.placed.map((code) => ({
        key: code.key,
        value: code.value,
        label: code.label,
        role: sighting.roleOf(code),
        frame: code.frame,
        crop,
      }));
      showMarkers(updateMarkers(markersRef.current, sighted, now));
      // A code in view is the same sighting for the repeat filter, whether or not it is the target.
      for (const code of sighting.placed) {
        filterRef.current.seen(code.key, now);
      }
      const target = sighting.target;
      const { candidate, confirmed } = agree(
        candidateRef.current,
        target?.key ?? null,
      );
      candidateRef.current = candidate;
      if (target && confirmed && filterRef.current.accept(target.key, now)) {
        void handleTextRef.current(target.value);
      }
    };

    const tick = async () => {
      if (run !== runRef.current) return;
      const started = performance.now();
      try {
        if (!pausedRef.current && !document.hidden && video.readyState >= 2) {
          await read();
        } else {
          candidateRef.current = null;
          showMarkers(updateMarkers(markersRef.current, [], started));
        }
      } catch {
        // A frame that cannot be read is skipped; the next one tries again.
      }
      if (run === runRef.current) {
        timerRef.current = setTimeout(
          tick,
          pauseAfter(performance.now() - started),
        );
      }
    };
    timerRef.current = setTimeout(tick, pauseAfter(0));
  }, [stopCamera, showMarkers]);

  useEffect(() => {
    wantedRef.current = true;
    void startCamera();
    const onVisibility = () => {
      if (document.hidden) {
        stopCamera();
      } else if (wantedRef.current && !streamRef.current) {
        void startCamera();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", stopCamera);
    return () => {
      wantedRef.current = false;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", stopCamera);
      stopCamera();
    };
  }, [startCamera, stopCamera]);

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
      <BottomSheet
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        title="Type a code"
      >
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
          <div className="absolute z-20 right-[max(0.75rem,env(safe-area-inset-right))] left-[max(0.75rem,env(safe-area-inset-left))] top-[calc(12px+env(safe-area-inset-top))] flex flex-wrap items-center gap-2 max-[359px]:justify-between lg:top-3">
            <span className="flex-none rounded-md bg-scrim">
              <IconButton
                icon={Keyboard}
                label="Type a code"
                onClick={() => setManualOpen(true)}
              />
            </span>
            {/* Under 360 px the modes take their own row, so no label breaks in two. */}
            <div className="order-last min-w-0 basis-full rounded-md bg-scrim p-0.5 min-[360px]:order-none min-[360px]:flex-1 min-[360px]:basis-0">
              {modeControl}
            </div>
            {torch.supported ? (
              <span
                className={cx(
                  "flex-none rounded-md",
                  torch.on ? "bg-inverse" : "bg-scrim",
                )}
              >
                <IconButton
                  icon={Zap}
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
          <output
            data-scan-caption=""
            className="absolute z-20 inset-x-3 bottom-3 m-0 flex justify-center"
          >
            <span className="type-small rounded-sm bg-scrim px-2 py-1 text-center text-ink">
              {captionFor(markers, {
                starting: camera.status === "starting",
                busy,
              })}
            </span>
          </output>
        </div>
      )}
      {sheets}
    </div>
  );
}
