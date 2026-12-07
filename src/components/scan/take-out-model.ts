import type { ToastKind } from "@/components/ui/toast-controller";
import { leftText } from "./left-text";
import type { TakeOutcome } from "./markers";
import { nameOf } from "./put-away-model";
import type { ScanItem, TakeFrom, TakeOutView } from "./types";

/**
 * The rules of the Take out sheet, kept apart from the sheet so they can be tested without a browser. A reading
 * opens the sheet and takes nothing; only its one primary writes, and it writes the number the screen shows, at the
 * place the screen shows. Everything is decided here: what the sheet can do, what it says, what a redraw keeps, and
 * what the green pop-up says after a take and after its Undo.
 */

export type TakeStatus = {
  kind: "none" | "status" | "alert";
  text: string;
  /** What wrote it: "block" a blocked reason (it goes when the sheet stops being blocked), "answer" a press's answer. */
  of: "none" | "block" | "answer";
};

/** "done" is never drawn: the sheet closes in the same update that shows the pop-up. */
export type TakePhase = "editing" | "taking" | "done";

export type TakeState = {
  /** `view.from` is the chosen place. */
  view: TakeOutView;
  /** 1..what the chosen place holds whenever the sheet is not blocked; a blocked sheet keeps the number. */
  amount: number;
  /** A typed number outside 1..what is there is kept as typed. */
  over: boolean;
  phase: TakePhase;
  /** The last press has no known answer: the number and the place are locked and the key is kept. */
  unknown: boolean;
  status: TakeStatus;
  /** A hand-held reader's scan meanwhile, drawn after the status. */
  notice: string | null;
};

export type TakeEvent =
  | { type: "amount"; value: number }
  | { type: "over"; value: boolean }
  | { type: "place"; locationId: string }
  | { type: "press" }
  | { type: "taken" }
  | { type: "refused"; message: string }
  | { type: "unknown"; text: string }
  | { type: "view"; view: TakeOutView }
  | { type: "notice"; text: string };

export const NONE: TakeStatus = { kind: "none", text: "", of: "none" };

export const TAKING_WORD = "Taking out…";
export const LOCKED_TAKE_LINE =
  "Kept as it was until Bindex answers, so it is not taken twice.";
export const ALREADY_BACK =
  "It was already put back. Scan the label again to see how many are left.";

/** How many are at the chosen place; 0 when the part has no place or none there. */
export const there = (view: TakeOutView): number => view.from?.quantity ?? 0;

/** The fullest other place the part can be taken from, to point to in a sentence. */
function otherWithSome(view: TakeOutView): TakeFrom | null {
  return (
    view.places.find(
      (place) =>
        place.locationId !== view.from?.locationId &&
        place.quantity > 0 &&
        !place.archived,
    ) ?? null
  );
}

/**
 * Why nothing can be taken from the view the sheet shows, or null. The first that holds: the part is archived, it has
 * no place, the place is archived, none there. The last two point to the fullest other place that holds some. Always
 * given the view the sheet shows (with the chosen place kept), never a view as the server answered it.
 */
export function blockedReason(view: TakeOutView): string | null {
  if (view.item.archived) {
    return `${nameOf(view.item)} is archived. Restore it from its page to take stock out.`;
  }
  if (!view.from) {
    return `${nameOf(view.item)} has no place yet, so there is nothing to take out.`;
  }
  const other = otherWithSome(view);
  const pointer = other
    ? ` Choose ${other.short} above: it has ${other.quantity}.`
    : "";
  if (view.from.archived) {
    return `${view.from.short} is archived or inside an archived place, so nothing can be taken out of it.${pointer}`;
  }
  if (view.from.quantity === 0) {
    return `There are none in ${view.from.short} to take out.${pointer}`;
  }
  return null;
}

export type TakeChip = {
  value: string;
  label: string;
  /** The count at the place, quieter after the label; read after it by a screen reader as `detailLabel`. */
  detail: string;
  detailLabel: string;
};

/**
 * The chips of "Where it comes from": every place that holds some, and the chosen place when it holds none now
 * (so the person sees what changed). Empty when fewer than two.
 */
export function takeChips(view: TakeOutView): TakeChip[] {
  const chips = view.places.map((place) => ({
    value: place.locationId,
    label: place.short,
    detail: String(place.quantity),
    detailLabel: String(place.quantity),
  }));
  if (
    view.from &&
    !view.places.some((place) => place.locationId === view.from?.locationId)
  ) {
    chips.push({
      value: view.from.locationId,
      label: view.from.short,
      detail: String(view.from.quantity),
      detailLabel: String(view.from.quantity),
    });
  }
  return chips.length >= 2 ? chips : [];
}

/** The chips are drawn when two or more places can be chosen, and never for an archived part. */
export const chipsShown = (state: TakeState): boolean =>
  !state.view.item.archived && takeChips(state.view).length >= 2;

/** Nothing can be changed while a press runs or while its answer is unknown. */
export const locked = (state: TakeState): boolean =>
  state.phase !== "editing" || state.unknown;

/** A press sends a request: editing, not blocked, not out of range. An unknown answer may be sent again. */
export const canSend = (state: TakeState): boolean =>
  state.phase === "editing" &&
  blockedReason(state.view) === null &&
  !state.over;

/** The stepper is drawn unless the sheet is blocked. */
export const stepperShown = (state: TakeState): boolean =>
  blockedReason(state.view) === null;

/**
 * The stepper's React key. A change of place, or of the count there, remounts it, so a number held as typed is never
 * checked against a limit it was not typed for.
 */
export const stepperKey = (state: TakeState): string =>
  `${state.view.from?.locationId ?? "none"}:${there(state.view)}`;

/** Between 1 and what is there (1 when nothing is). */
const clamp = (n: number, view: TakeOutView): number =>
  Math.min(Math.max(1, there(view)), Math.max(1, Math.floor(n)));

/** A view the sheet can act on fits the number to 1..there; a blocked one keeps it, so choosing another place finds it again. */
const fit = (n: number, view: TakeOutView): number =>
  blockedReason(view) ? n : clamp(n, view);

type Left = Pick<ScanItem, "quantity" | "state" | "min" | "minByDefault">;
type Named = Pick<ScanItem, "name" | "spec">;

/** The pop-up after a take: "Removed 3 Heat-set insert M3×5×4. 129 left." and the low sentence after it. */
export const doneText = (removed: number, item: Named & Left): string =>
  `Removed ${removed} ${nameOf(item)}. ${leftText(item)}`;

/** The pop-up after Undo. */
export const undoneText = (
  removed: number,
  item: Named,
  left: number,
): string => `Put back ${removed} ${nameOf(item)}. ${left} left.`;

export const takeNotice = (text: string): string =>
  `Scanned ${text}. Take out or close this one first.`;

/** The key of a press: the part, the place and the number, so a changed number or place is a new take. */
export const takeKeyOf = (
  itemId: string,
  locationId: string,
  amount: number,
): string => `${itemId}.${locationId}.${amount}`;

/** The line under a number kept as typed, or null. */
export function amountError(state: TakeState): string | null {
  if (!state.over || blockedReason(state.view)) return null;
  const n = there(state.view);
  return n === 1
    ? `Only 1 is in ${state.view.from?.name}: enter 1.`
    : `Enter an amount from 1 to ${n}.`;
}

export type TakeButton = { text: string; unavailable: boolean; inert: boolean };

/** The primary: its words, whether it is drawn unavailable, and whether a press does nothing at all. */
export function takeButton(state: TakeState): TakeButton {
  if (state.phase !== "editing") {
    return { text: TAKING_WORD, unavailable: true, inert: true };
  }
  if (blockedReason(state.view)) {
    return { text: "Take out", unavailable: true, inert: false };
  }
  if (state.over) return { text: "Take out", unavailable: true, inert: true };
  return { text: `Take out ${state.amount}`, unavailable: false, inert: false };
}

/** The status line: the status with the notice after it as a second sentence, or the notice alone on an empty line. */
export function statusLine(state: TakeState): {
  kind: TakeStatus["kind"];
  text: string;
} {
  const { kind, text } = state.status;
  if (!state.notice) return { kind, text };
  if (kind === "none") return { kind: "status", text: state.notice };
  return { kind, text: `${text} ${state.notice}` };
}

const reasonStatus = (view: TakeOutView): TakeStatus => {
  const reason = blockedReason(view);
  return reason ? { kind: "status", text: reason, of: "block" } : NONE;
};

export function openTake(view: TakeOutView): TakeState {
  return {
    view,
    amount: 1,
    over: false,
    phase: "editing",
    unknown: false,
    status: reasonStatus(view),
    notice: null,
  };
}

/** A redraw keeps the place the person chose: its fresh count, or 0 when it no longer holds any. */
function keepChosen(
  chosen: TakeFrom | null,
  received: TakeOutView,
): TakeFrom | null {
  if (!chosen) return received.from;
  if (received.from?.locationId === chosen.locationId) return received.from;
  return (
    received.places.find((place) => place.locationId === chosen.locationId) ?? {
      ...chosen,
      quantity: 0,
    }
  );
}

export function stepTake(state: TakeState, event: TakeEvent): TakeState {
  switch (event.type) {
    case "amount":
      return locked(state)
        ? state
        : { ...state, amount: clamp(event.value, state.view) };
    case "over":
      return locked(state) ? state : { ...state, over: event.value };
    case "place": {
      if (locked(state)) return state;
      const place = state.view.places.find(
        (candidate) => candidate.locationId === event.locationId,
      );
      if (!place || place.locationId === state.view.from?.locationId) {
        return state;
      }
      const view = { ...state.view, from: place };
      return {
        ...state,
        view,
        amount: fit(state.amount, view),
        over: false,
        status: reasonStatus(view),
      };
    }
    case "press": {
      if (state.phase !== "editing") return state;
      const reason = blockedReason(state.view);
      if (reason) {
        return {
          ...state,
          status: { kind: "alert", text: reason, of: "block" },
          notice: null,
        };
      }
      if (state.over) return state;
      return { ...state, phase: "taking", notice: null };
    }
    case "taken":
      return state.phase !== "taking"
        ? state
        : { ...state, phase: "done", unknown: false };
    case "refused":
      return state.phase !== "taking"
        ? state
        : {
            ...state,
            phase: "editing",
            unknown: false,
            status: { kind: "alert", text: event.message, of: "answer" },
            notice: null,
          };
    case "unknown":
      return state.phase !== "taking"
        ? state
        : {
            ...state,
            phase: "editing",
            unknown: true,
            status: { kind: "alert", text: event.text, of: "answer" },
            notice: null,
          };
    case "view": {
      if (state.phase !== "editing" || state.unknown) return state;
      // The received view with the chosen place kept: whether the sheet is blocked, and why, is read from it, never
      // from the view as received (a redraw asked for the old place can arrive after the person chose another).
      const shown = {
        ...event.view,
        from: keepChosen(state.view.from, event.view),
      };
      // A new count remounts the stepper, so a number held as typed is dropped with its error.
      const over = there(shown) === there(state.view) ? state.over : false;
      const next = {
        ...state,
        view: shown,
        amount: fit(state.amount, shown),
        over,
      };
      const reason = blockedReason(shown);
      if (reason) {
        return {
          ...next,
          over: false,
          status: {
            kind: state.status.kind === "alert" ? "alert" : "status",
            text: reason,
            of: "block",
          },
        };
      }
      return state.status.of === "block" ? { ...next, status: NONE } : next;
    }
    case "notice":
      return state.phase === "done"
        ? state
        : { ...state, notice: takeNotice(event.text) };
  }
}

/** A reader's scan while the sheet is open: said in the sheet, unless the dialog was closed underneath (Escape), then handled. */
export function scanWhileTakeOpen(input: {
  closedUnderneath: boolean;
}): "notice" | "handle" {
  return input.closedUnderneath ? "handle" : "notice";
}

// --- A press that has no answer yet ---------------------------------------------------------------------------

const TRY_AGAIN =
  "It may or may not have been taken. Press Take out again: within two minutes it is not taken twice.";

/** What the sheet says when a press has no known answer: no answer in time, a call that threw, or the server's own failure. */
export function takeFailureText(
  kind: "unknown" | "silent" | "thrown",
  message?: string,
): string {
  if (kind === "silent") return `No answer from Bindex. ${TRY_AGAIN}`;
  if (kind === "thrown") return `Could not reach Bindex. ${TRY_AGAIN}`;
  return `${message ?? "Bindex could not take it."} ${TRY_AGAIN}`;
}

/**
 * What a press's answer does, decided apart from the sheet. A success is reported in the green pop-up whether or not
 * the sheet that sent it is still there (when the answer came within `ANSWER_DEADLINE_MS`: a later one is not
 * reported), and closes the sheet when it is. The key is spent by an answer that is known, and kept for two minutes by
 * one that is not. A success that came after the sheet was gone is a known answer too, with one exception: when
 * another sheet is open at that moment, or a lookup is waiting whose sheet opens next (`otherSheetOpen`), the pop-up
 * is drawn beneath it and may not be seen, so the key is kept like an unknown one, and a second press of the same number at the same place is
 * answered as the first, with nothing more taken, until the pop-up's Undo is pressed (`TakeKeys.spend`). With nothing
 * over the pop-up the person was told, and a second press is a take of its own. A refusal or an unknown answer after
 * the sheet is gone shows nothing (nothing changed, or the key is already kept).
 */
export function afterAnswer(
  answer: TakeOutcome,
  sheetGone: boolean,
  otherSheetOpen: boolean,
): { key: TakeOutcome; toast: boolean; closeSheet: boolean } {
  return {
    key: answer === "ok" && sheetGone && otherSheetOpen ? "unknown" : answer,
    toast: answer === "ok",
    closeSheet: answer === "ok" && !sheetGone,
  };
}

// --- Undo, on the pop-up ------------------------------------------------------------------------------------

export type AnswerError = {
  code: string;
  message: string;
  details?: Record<string, unknown> | undefined;
};

/** The refusal "That movement was already undone": a conflict that names the movement. Never matched by its words. */
export const isAlreadyUndone = (
  error: AnswerError,
  movementId: number,
): boolean =>
  error.code === "conflict" && error.details?.movementId === movementId;

export const undoFailureText = (kind: "silent" | "thrown"): string =>
  `${kind === "silent" ? "No answer from Bindex" : "Could not reach Bindex"}. It may or may not have been put back. Scan the label again to see how many are left.`;

/** A pop-up as the shared toast takes it. */
export type TakeToast = {
  kind: Extract<ToastKind, "done" | "info" | "error">;
  message: string;
};

/**
 * What the pop-up says after its Undo: the answer of the undo (the part after it), and for "already undone" the part
 * as read again (or null when it could not be read). A lost answer is an error with no retry.
 */
export function undoToast(
  answer:
    | { ok: true; item: Named & { quantity: number } }
    | { ok: false; error: AnswerError }
    | { thrown: "silent" | "thrown" },
  movementId: number,
  removed: number,
  fresh: (Named & { quantity: number }) | null,
): TakeToast {
  if ("thrown" in answer) {
    return { kind: "error", message: undoFailureText(answer.thrown) };
  }
  if (answer.ok) {
    return {
      kind: "done",
      message: undoneText(removed, answer.item, answer.item.quantity),
    };
  }
  if (isAlreadyUndone(answer.error, movementId)) {
    return fresh === null
      ? { kind: "info", message: ALREADY_BACK }
      : { kind: "done", message: undoneText(removed, fresh, fresh.quantity) };
  }
  return { kind: "error", message: answer.error.message };
}

/**
 * Whether Undo's answer is shown. Undo's own pop-up went when it was pressed, so anything showing when the answer
 * comes is newer: then only an error is shown (a possible failure is never hidden); a success would read as being
 * about the newer pop-up.
 */
export const undoAnswerShown = (
  out: TakeToast,
  newerShowing: boolean,
): boolean => !newerShowing || out.kind === "error";
