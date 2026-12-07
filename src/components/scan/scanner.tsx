"use client";

import { Flashlight, Keyboard } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  adjustFromScan,
  lookupCode,
  nameCodes,
  pairBarcode,
  pairBarcodeByLabel,
  putAwayViewAction,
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
import { PUT_AWAY_ENTRY_HELP } from "./manual-entry-logic";
import {
  captionFor,
  type Marker,
  type PutWait,
  type ScanCode,
  type TakeOutcome,
} from "./markers";
import { pauseAfter } from "./pace";
import { choosePhotoCode, type PhotoOption } from "./photo-choice";
import { PhotoChoiceSheet, type PhotoChoiceState } from "./photo-choice-sheet";
import { nameOf as itemName, scannedNotice } from "./put-away-model";
import { type JustPaired, PutAwaySheet } from "./put-away-sheet";
import { ScanCaption } from "./scan-caption";
import { browserStorage, openingMode, storeMode } from "./scan-mode";
import { ScanOverlay } from "./scan-overlay";
import {
  isSheetResult,
  ScanSheet,
  type SheetResult,
  type SheetStatus,
} from "./scan-sheet";
import { ScanWaitButton, ScanWaitNotice } from "./scan-wait";
import { sheetClosedUnderneath } from "./sheet-closed";
import { codeKey } from "./sighting";
import {
  createTakeKeys,
  NoAnswerError,
  newKey,
  withDeadline,
} from "./take-keys";
import { scanWhileTakeOpen } from "./take-out-model";
import { TakeOutSheet } from "./take-out-sheet";
import {
  focusHolder,
  openedByTypedForm,
  shouldFocusCodeField,
} from "./typed-focus";
import type {
  CodeName,
  PutAwayView,
  ScanItem,
  ScanLookup,
  ScanMode,
  TakeOutView,
} from "./types";
import { useTypedScan } from "./use-typed-scan";
import { WhichItemSheet, type WhichItemState } from "./which-item-sheet";
import { chosenBy } from "./which-model";
import { WhichOneSheet, type WhichOneState } from "./which-one-sheet";
import "./scan-dark.css";

type CameraState =
  | { status: "starting" }
  | { status: "running" }
  | { status: "unavailable"; problem: CameraProblem };

const MODES = [
  { value: "look", label: "Look up" },
  { value: "take", label: "Take out" },
  { value: "count", label: "Count" },
  { value: "put", label: "Put away" },
] as const;

/** What Put away has open: an item's sheet (M31), "Which item is this?" (M32) or "Which one came in?" (M33). */
type PutOpen =
  | {
      kind: "item";
      id: number;
      view: PutAwayView;
      paired: JustPaired | null;
      amount: number | undefined;
      /** The typed form began the sheet (or the chain it belongs to), for where focus goes after the pop-up's Undo. */
      fromForm?: boolean;
    }
  | { kind: "which-item"; id: number; state: WhichItemState }
  | { kind: "which-one"; id: number; state: WhichOneState };

/** What Put away waits for: the label of the place where an item goes, or the Bindex label of an item for a barcode. */
type WaitState =
  | { kind: "place"; view: PutAwayView; amount: number }
  | { kind: "label"; text: string };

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
  // Put away: what is open (M31 to M33), what it waits for, a reader scan refused while an Add is pending.
  const [put, setPut] = useState<PutOpen | null>(null);
  const [putError, setPutError] = useState<string | null>(null);
  const [wait, setWait] = useState<WaitState | null>(null);
  const [notice, setNotice] = useState<{ text: string; n: number } | null>(
    null,
  );
  const [closeRequest, setCloseRequest] = useState(0);
  // Take out: the sheet that asks how many, and a reader scan refused while it is open.
  const [takeSheet, setTakeSheet] = useState<{
    id: number;
    view: TakeOutView;
    /** The typed form began the sheet (or the chain it belongs to). */
    fromForm: boolean;
  } | null>(null);
  const [takeNotice, setTakeNotice] = useState<{
    text: string;
    n: number;
  } | null>(null);
  // How many times the page was shown (the first time, and each return from another screen).
  const [shown, setShown] = useState(0);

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
  const putRef = useRef<PutOpen | null>(null);
  const waitRef = useRef<WaitState | null>(null);
  const putAddedRef = useRef(false);
  const choosingRef = useRef(false);
  const putIdRef = useRef(0);
  const noticeRef = useRef(0);
  const takeRef = useRef<{
    id: number;
    view: TakeOutView;
    fromForm: boolean;
  } | null>(null);
  const takeIdRef = useRef(0);
  const takeNoticeRef = useRef(0);
  // D3: whether a typed Find is being answered, and whether the open sheet (or the chain of sheets) began there.
  const typedFormRef = useRef<HTMLDivElement>(null);
  const fromFormRef = useRef(false);
  const putFromFormRef = useRef(false);
  const takeFromFormRef = useRef(false);
  const requestsRef = useRef(0);
  putRef.current = put;
  waitRef.current = wait;
  modeRef.current = mode;
  requestsRef.current = requests;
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
      // A wait ends with a change of mode.
      waitRef.current = null;
      setWait(null);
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

  // --- Put away ---------------------------------------------------------------------------------

  /** Closes M31, M32 or M33. Given an `id`, only that sheet: a late close never closes the next one. */
  const closePut = useCallback(
    (id?: number) => {
      if (id !== undefined && putRef.current?.id !== id) return;
      putRef.current = null;
      putAddedRef.current = false;
      setPut(null);
      setPutError(null);
      setNotice(null);
      decider.resume("sheet", performance.now());
    },
    [decider],
  );

  const openPut = useCallback(
    (open: PutOpen) => {
      // Reading stays paused until the sheet closes.
      decider.pause("sheet", performance.now());
      setStatus(null);
      setResult(null);
      setPutError(null);
      setNotice(null);
      putAddedRef.current = false;
      putFromFormRef.current = openedByTypedForm({
        fromForm: fromFormRef.current,
        sheetWasOpen: putRef.current !== null,
        chainOrigin: putFromFormRef.current,
      });
      const opened =
        open.kind === "item"
          ? { ...open, fromForm: putFromFormRef.current }
          : open;
      putRef.current = opened;
      setPut(opened);
    },
    [decider],
  );

  const openItem = useCallback(
    (
      view: PutAwayView,
      extra: { paired?: JustPaired | null; amount?: number } = {},
    ) =>
      openPut({
        kind: "item",
        id: ++putIdRef.current,
        view,
        paired: extra.paired ?? null,
        amount: extra.amount,
      }),
    [openPut],
  );

  const openWhichItem = useCallback(
    (state: WhichItemState) =>
      openPut({ kind: "which-item", id: ++putIdRef.current, state }),
    [openPut],
  );

  /** The sheet closes into a wait: reading resumes and the caption says what is waited for. */
  const startWait = useCallback(
    (next: WaitState) => {
      waitRef.current = next;
      setWait(next);
      closePut();
    },
    [closePut],
  );

  const cancelWait = useCallback(() => {
    waitRef.current = null;
    setWait(null);
  }, []);

  // Leaving the screen (a link of M31, or M32's "Add it to Bindex" that opens Add item, and a save comes back here)
  // hides the page and keeps its state. What "Which item is this?" and "Which one came in?" said may be out of date
  // when the owner returns (the barcode may be remembered by then), and a wait is over: they close. M31 stays, and is
  // drawn again from the server when the page is shown again (`shown`), since the stock, the places and the label
  // may have changed meanwhile: what it says is then true again.
  useEffect(() => {
    setShown((count) => count + 1);
    return () => {
      waitRef.current = null;
      setWait(null);
      if (putRef.current && putRef.current.kind !== "item") closePut();
    };
  }, [closePut]);

  // --- Take out ---------------------------------------------------------------------------------

  /** Closes the Take out sheet. Given an `id`, only that sheet: a late close never closes the next one. */
  const closeTake = useCallback(
    (id?: number) => {
      if (id !== undefined && takeRef.current?.id !== id) return;
      takeRef.current = null;
      setTakeSheet(null);
      setTakeNotice(null);
      decider.resume("sheet", performance.now());
    },
    [decider],
  );

  /** A reading in Take out opens the sheet that asks how many. Nothing is taken until its button is pressed. */
  const openTake = useCallback(
    (view: TakeOutView) => {
      // Reading stays paused until the sheet closes.
      decider.pause("sheet", performance.now());
      setStatus(null);
      setResult(null);
      setTakeNotice(null);
      takeFromFormRef.current = openedByTypedForm({
        fromForm: fromFormRef.current,
        sheetWasOpen: takeRef.current !== null,
        chainOrigin: takeFromFormRef.current,
      });
      const open = {
        id: ++takeIdRef.current,
        view,
        fromForm: takeFromFormRef.current,
      };
      takeRef.current = open;
      setTakeSheet(open);
    },
    [decider],
  );

  // D3: a sheet that the typed form opened has closed (after Add, Take out, Done, Close or Escape). The Find button
  // that opened it is unavailable now (the field is cleared), so the browser has nowhere to put focus but the page
  // body: it goes to the form's code field, where the next code is typed. A sheet the camera opened is left alone.
  const focusCodeFieldIfOpenedHere = useCallback((fromForm: boolean) => {
    const active = document.activeElement;
    const field =
      typedFormRef.current?.querySelector<HTMLInputElement>(
        'input[name="code"]',
      ) ?? null;
    if (
      field &&
      shouldFocusCodeField({
        openedByTypedForm: fromForm,
        holder: focusHolder(
          active
            ? {
                isBody: active === document.body,
                disabled: (active as HTMLButtonElement).disabled === true,
                isConnected: active.isConnected,
              }
            : null,
        ),
      })
    ) {
      field.focus();
    }
  }, []);

  const putIsOpen = put !== null;
  const putWasOpenRef = useRef(false);
  useEffect(() => {
    if (putIsOpen) {
      putWasOpenRef.current = true;
      return;
    }
    if (!putWasOpenRef.current) return;
    putWasOpenRef.current = false;
    const fromForm = putFromFormRef.current;
    putFromFormRef.current = false;
    focusCodeFieldIfOpenedHere(fromForm);
  }, [putIsOpen, focusCodeFieldIfOpenedHere]);

  const takeIsOpen = takeSheet !== null;
  const takeWasOpenRef = useRef(false);
  useEffect(() => {
    if (takeIsOpen) {
      takeWasOpenRef.current = true;
      return;
    }
    if (!takeWasOpenRef.current) return;
    takeWasOpenRef.current = false;
    const fromForm = takeFromFormRef.current;
    takeFromFormRef.current = false;
    focusCodeFieldIfOpenedHere(fromForm);
  }, [takeIsOpen, focusCodeFieldIfOpenedHere]);

  /**
   * Cancel of a wait on the screen with no camera: the typed form is where the next code is typed, and the button
   * that held focus goes with the wait, so focus goes to the form's code field (as after a closed sheet, D3).
   */
  const cancelWaitInForm = useCallback(() => {
    typedFormRef.current
      ?.querySelector<HTMLInputElement>('input[name="code"]')
      ?.focus();
    cancelWait();
  }, [cancelWait]);

  /** A take while Put away waits: it answers the wait, and changes nothing but what the wait is for. */
  const answerWait = useCallback(
    async (text: string, waiting: WaitState): Promise<TakeOutcome> => {
      if (waiting.kind === "place") {
        const found = await withDeadline(lookupCode({ text, mode: "look" }));
        if (!found.ok) {
          toast.show({ message: found.error.message, kind: "error" });
          return "refused";
        }
        if (found.data.kind !== "place") {
          toast.show({
            message:
              "That is not a place's label. Scan the label of the place it goes in, or Cancel.",
          });
          return "ok";
        }
        const answer = await withDeadline(
          putAwayViewAction({
            itemId: waiting.view.item.id,
            locationId: found.data.place.id,
            ...(waiting.view.foundBy ? { foundBy: waiting.view.foundBy } : {}),
          }),
        );
        if (!answer.ok) {
          toast.show({ message: answer.error.message, kind: "error" });
          return "refused";
        }
        waitRef.current = null;
        setWait(null);
        openItem(answer.data.view, { amount: waiting.amount });
        return "ok";
      }
      const answer = await withDeadline(
        pairBarcodeByLabel({ text: waiting.text, label: text }),
      );
      if (!answer.ok) {
        toast.show({ message: answer.error.message, kind: "error" });
        return "refused";
      }
      const data = answer.data;
      switch (data.kind) {
        case "paired":
          waitRef.current = null;
          setWait(null);
          openItem(data.view, { paired: data.remembered });
          return "ok";
        case "choose":
          waitRef.current = null;
          setWait(null);
          openWhichItem({
            variant: "place",
            text: waiting.text,
            place: data.place,
            items: data.items,
          });
          return "ok";
        case "empty-place":
          toast.show({
            message: `Nothing is kept in ${data.place.short}. Scan the item's label, or Cancel.`,
          });
          return "ok";
        case "unknown-label":
          toast.show({
            message: `No part or place has the code ${data.code}.`,
          });
          return "ok";
        case "not-a-label":
          toast.show({
            message:
              "That is not a Bindex label. Scan the item's label or its place's, or Cancel.",
          });
          return "ok";
      }
    },
    [toast, openItem, openWhichItem],
  );

  /** A row chosen in M32 or M33: the item's sheet opens, and a barcode chosen for an item is remembered at once. */
  const chooseItem = useCallback(
    async (item: ScanItem) => {
      const open = putRef.current;
      if (!open || open.kind === "item") return;
      // A second press while the first one's answer is on its way does nothing (L4): it would ask the server twice,
      // and the second answer ("already pairs") would replace the sheet of the press that did pair, without its Undo.
      if (choosingRef.current) return;
      choosingRef.current = true;
      setRequests((count) => count + 1);
      try {
        if (open.kind === "which-one") {
          const { text, carried } = open.state;
          const answer = await withDeadline(
            putAwayViewAction({
              itemId: item.id,
              foundBy: chosenBy(carried ? "barcode" : "name", text),
            }),
          );
          if (answer.ok) openItem(answer.data.view);
          else toast.show({ message: answer.error.message, kind: "error" });
          return;
        }
        const state = open.state;
        if (state.variant === "unknown" && !state.rememberable) {
          // A text that reads as a Bindex code cannot be remembered: found by name, nothing paired.
          const answer = await withDeadline(
            putAwayViewAction({ itemId: item.id, foundBy: { by: "name" } }),
          );
          if (answer.ok) openItem(answer.data.view);
          else setPutError(answer.error.message);
          return;
        }
        const answer = await withDeadline(
          pairBarcode({ itemId: item.id, text: state.text }),
        );
        if (answer.ok) {
          openItem(answer.data.view, { paired: answer.data.remembered });
        } else {
          setPutError(answer.error.message);
        }
      } catch (error) {
        const message =
          error instanceof NoAnswerError
            ? "No answer from Bindex. Try again."
            : "Could not reach Bindex. Check the connection and try again.";
        if (open.kind === "which-one") {
          toast.show({ message, kind: "error" });
        } else {
          setPutError(message);
        }
      } finally {
        choosingRef.current = false;
        setRequests((count) => Math.max(0, count - 1));
      }
    },
    [openItem, toast],
  );

  const handleLookup = useCallback(
    (lookup: ScanLookup) => {
      // Take out asks how many, whatever the mode is by the time the answer comes (as Put away's sheet does).
      if (lookup.kind === "take-item") {
        openTake(lookup.view);
        return;
      }
      if (lookup.kind === "put-item") {
        openItem(lookup.view);
        return;
      }
      if (lookup.kind === "put-choose") {
        openPut({
          kind: "which-one",
          id: ++putIdRef.current,
          state: {
            text: lookup.text,
            carried: lookup.carried,
            items: lookup.items,
            total: lookup.total,
          },
        });
        return;
      }
      if (lookup.kind === "put-unknown") {
        openWhichItem({
          variant: "unknown",
          text: lookup.text,
          inPhotos: lookup.inPhotos,
          mightBe: lookup.mightBe,
          rememberable: lookup.rememberable,
        });
        return;
      }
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
    [router, decider, openItem, openPut, openTake, openWhichItem],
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
      if (modeRef.current === "put" && putRef.current) {
        const open = putRef.current;
        if (open.kind === "item") {
          if (!putAddedRef.current) {
            // Escape closes the dialog at once and the app hears of it a task later: a scan that ends in that
            // moment is a new scan, not a notice on a sheet that is gone.
            const dialog =
              document
                .querySelector('[data-put="status"]')
                ?.closest("dialog") ?? null;
            if (!sheetClosedUnderneath(dialog)) {
              // Before Add a scan changes nothing: the sheet says so (11.4).
              noticeRef.current += 1;
              setNotice({ text: scannedNotice(text), n: noticeRef.current });
              return;
            }
            closePut();
          } else {
            // After Add the sheet closes with its toast, and the scan is handled.
            setCloseRequest((count) => count + 1);
          }
        } else {
          // M32 and M33 give way to a scan: nothing is pending in them.
          closePut();
        }
      }
      // A Take out sheet is open (whatever the switch shows by now): a scan changes nothing, the sheet says so.
      if (takeRef.current) {
        // Escape closes the dialog at once and the app hears of it a task later: a scan that ends in that
        // moment is a new scan, not a notice on a sheet that is gone.
        const dialog =
          document.querySelector('[data-take="status"]')?.closest("dialog") ??
          null;
        if (
          scanWhileTakeOpen({
            closedUnderneath: sheetClosedUnderneath(dialog),
          }) === "notice"
        ) {
          takeNoticeRef.current += 1;
          setTakeNotice({ text, n: takeNoticeRef.current });
          return;
        }
        closeTake();
      }
      if (!decided && !decider.begin(key, performance.now())) {
        toast.show({ message: "Already looking that one up." });
        return;
      }
      setRequests((count) => count + 1);
      const waiting = modeRef.current === "put" ? waitRef.current : null;
      // Not known until the server answers: a call that throws or never answers leaves it unknown.
      let outcome: TakeOutcome = "unknown";
      try {
        if (waiting) {
          outcome = await answerWait(text, waiting);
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
      } catch {
        toast.show({
          message:
            "Could not reach Bindex. Check the connection and try again.",
          kind: "error",
        });
      } finally {
        setRequests((count) => Math.max(0, count - 1));
        // However it ended, whatever is in view now is held: nothing is retried by itself.
        decider.finish(key, performance.now(), outcome);
      }
    },
    [decider, handleLookup, toast, closePut, closeTake, answerWait],
  );

  const handleTextRef = useRef(handleText);
  handleTextRef.current = handleText;

  // A hand-held reader on a desktop: keys typed with no field focused and ended by Enter, in Put away, and in Take
  // out while its sheet is open (a focused button there would take a scan's Enter for a press).
  useTypedScan(
    mode === "put" || takeSheet !== null,
    (text) => void handleTextRef.current(text),
  );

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
      let undoing = false;
      setResult({ kind: "item", item: done.data.item });
      setStatus({
        kind: "ok",
        message:
          amount < 0
            ? `Removed ${-amount}. ${done.data.item.quantity} left.`
            : `Added ${amount}. ${done.data.item.quantity} left.`,
        undo: async () => {
          // One press: a second while this one is under way (a double tap) is not sent, or its answer
          // ("already undone") would replace the green note of the first.
          if (undoing) return;
          undoing = true;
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
          } finally {
            undoing = false;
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

  /** The typed form's Find: what it opens is the form's sheet. */
  const submitTypedHere = useCallback(
    async (text: string) => {
      setManualMessage(null);
      closeManual();
      fromFormRef.current = true;
      try {
        await handleTextRef.current(text);
      } finally {
        fromFormRef.current = false;
      }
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
  const putWait: PutWait | null = wait
    ? wait.kind === "place"
      ? { kind: "place", itemName: itemName(wait.view.item) }
      : { kind: "label" }
    : null;
  const modeControl = (
    <SegmentedControl
      items={MODES}
      value={mode}
      label="What a scan does"
      dense
      nowrap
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
            {...(mode === "put"
              ? { clearAfterSubmit: true, help: PUT_AWAY_ENTRY_HELP }
              : mode === "take"
                ? { clearAfterSubmit: true }
                : {})}
          />
        )}
      </BottomSheet>
      {takeSheet && (
        <TakeOutSheet
          key={takeSheet.id}
          view={takeSheet.view}
          keys={takeKeys}
          notice={takeNotice}
          onClose={() => closeTake(takeSheet.id)}
          // Undo on the pop-up took its button away: focus goes back to the typed field if the sheet began there.
          onUndone={() => focusCodeFieldIfOpenedHere(takeSheet.fromForm)}
          // A take answered after its sheet was gone is reported by a pop-up that a sheet open now would cover, and so
          // would the sheet of a lookup that is waiting behind the take (requests go one at a time): it opens a moment
          // after the answer.
          anotherSheetOpen={() =>
            document.querySelector("dialog[open]") !== null ||
            requestsRef.current > 0
          }
        />
      )}
      {put?.kind === "item" && (
        <PutAwaySheet
          key={put.id}
          view={put.view}
          paired={put.paired}
          initialAmount={put.amount}
          shown={shown}
          notice={notice}
          closeRequest={closeRequest}
          onScanWhere={(amount) =>
            startWait({ kind: "place", view: put.view, amount })
          }
          onClose={() => closePut(put.id)}
          onAddedChange={(added) => {
            putAddedRef.current = added;
          }}
          // Undo on the pop-up took its button away: focus goes back to the typed field if the sheet began there.
          onUndone={() => focusCodeFieldIfOpenedHere(put.fromForm ?? false)}
        />
      )}
      {put?.kind === "which-item" && (
        <WhichItemSheet
          key={put.id}
          state={put.state}
          error={putError}
          onChoose={(item) => void chooseItem(item)}
          onScanLabel={() => startWait({ kind: "label", text: put.state.text })}
          onClose={() => closePut(put.id)}
        />
      )}
      {put?.kind === "which-one" && (
        <WhichOneSheet
          key={put.id}
          state={put.state}
          onChoose={(item) => void chooseItem(item)}
          onNone={() =>
            openWhichItem({
              variant: "unknown",
              text: put.state.text,
              inPhotos: [],
              mightBe: [],
              rememberable: true,
            })
          }
          onClose={() => closePut(put.id)}
        />
      )}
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
          {putWait && (
            <ScanWaitNotice wait={putWait} onCancel={cancelWaitInForm} />
          )}
          <div ref={typedFormRef} className="contents">
            <ManualEntry
              reason={CAMERA_PROBLEM_TEXT[camera.problem]}
              onRetryCamera={
                canRetryCamera(camera.problem)
                  ? () => void startCamera()
                  : undefined
              }
              onSubmitText={(text) => void submitTypedHere(text)}
              onPhoto={readPhoto}
              busy={busy}
              message={manualMessage}
              lead={camera.problem === "decoder" ? "code" : "photo"}
              {...(mode === "put"
                ? { clearAfterSubmit: true, help: PUT_AWAY_ENTRY_HELP }
                : mode === "take"
                  ? { clearAfterSubmit: true }
                  : {})}
            />
          </div>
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
            className="pointer-events-none absolute z-20 right-[max(0.75rem,env(safe-area-inset-right))] left-[max(0.75rem,env(safe-area-inset-left))] top-[calc(12px+env(safe-area-inset-top))] flex flex-wrap items-center gap-2 max-[479px]:justify-between lg:top-3"
          >
            <span className="pointer-events-auto flex-none rounded-md bg-scrim">
              <IconButton
                icon={Keyboard}
                label="Type a code"
                onClick={openManual}
              />
            </span>
            {/* Under 480 px the four modes take their own row, so no label breaks in two. */}
            <div className="pointer-events-auto order-last min-w-0 basis-full rounded-md bg-scrim p-0.5 min-[480px]:order-none min-[480px]:flex-1 min-[480px]:basis-0">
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
            above={
              putWait ? (
                <ScanWaitButton wait={putWait} onCancel={cancelWait} />
              ) : undefined
            }
            text={captionFor(markers, {
              starting: camera.status === "starting",
              busy,
              mode,
              waiting: putWait,
            })}
          />
        </div>
      )}
      {sheets}
    </div>
  );
}
