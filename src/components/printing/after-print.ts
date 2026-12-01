import type { Note } from "./note";

/** How long the green notice shows before a popup closes. */
export const CLOSE_AFTER_MS = 3000;

/** What a popup does after a label is sent: close, or stay open. */
export type AfterPrint = "close" | "stay";

export type AfterPrintTimers = {
  set: (callback: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};

const BROWSER_TIMERS: AfterPrintTimers = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** The green notice: a label that was handed to the printer. */
export function isSentNote(
  note: Note | null,
): note is Note & { sent: { short: string } } {
  return note !== null && note.tone === "ok" && note.sent !== undefined;
}

/**
 * Whether the notice shows its short sentence and "Keep open" (a popup that
 * closes by itself), or today's sentence and detail (everywhere else). Once
 * the close was cancelled (`kept`) the popup stays, so the notice shows its
 * whole text, detail lines included.
 */
export function showsShortSentence(
  mode: AfterPrint,
  inPopup: boolean,
  kept = false,
): boolean {
  return mode === "close" && inPopup && !kept;
}

/**
 * The scroll margin (CSS) the result region gets before it is scrolled into
 * view. On a page on a phone the tab bar and the item page's action bar are
 * fixed over the bottom of the screen, so the result must stop above them: the
 * same measure as the page's bottom padding and the toasts (`--tab-bar-offset`,
 * `--action-bar-offset`) plus 16 px. In a popup, or from 1024 px where nothing
 * is fixed there, 16 px. Set as a style when the result appears rather than as
 * a class, so the markup of the block before a press is unchanged.
 */
export function revealMargin(inPopup: boolean, phone: boolean): string {
  if (inPopup || !phone) return "1rem";
  return "calc(var(--tab-bar-offset, calc(4rem + 1px + env(safe-area-inset-bottom))) + var(--action-bar-offset, 0px) + 1rem)";
}

export type AfterPrintOptions = {
  /** Brings the result area into view. Called for every new note before anything else. */
  reveal: () => void;
  /** Closes the popup and raises the toast with this sentence. */
  close: (toastText: string) => void;
  /** Called when the close is scheduled or stops being scheduled. */
  onClosingChange: (closing: boolean) => void;
  timers?: AfterPrintTimers;
};

export type AfterPrintController = {
  /**
   * A new result (or null when the result was cleared). Every note is
   * scrolled into view. Only a sent note in a popup in "close" mode starts the
   * 3 s timer; a failure, a refusal, a roll note, "stay" mode and a block that
   * is not in a popup never close.
   */
  result: (note: Note | null, mode: AfterPrint, inPopup: boolean) => void;
  /** A click or a key press in the popup, or "Keep open": the popup stays. */
  cancel: () => void;
  /** Stops the timer without a word, for when the block goes away. */
  dispose: () => void;
  isClosing: () => boolean;
};

/**
 * The close of a label popup after a label is sent, without React so the
 * timing can be tested with fake timers. A touch scroll is not an event the
 * popup passes in, so it does not cancel.
 */
export function createAfterPrint(
  options: AfterPrintOptions,
): AfterPrintController {
  const timers = options.timers ?? BROWSER_TIMERS;
  let handle: unknown;
  let scheduled = false;

  const stop = () => {
    if (scheduled) timers.clear(handle);
    scheduled = false;
  };

  function cancel() {
    if (!scheduled) return;
    stop();
    options.onClosingChange(false);
  }

  return {
    result(note, mode, inPopup) {
      const was = scheduled;
      stop();
      if (note !== null) options.reveal();
      if (isSentNote(note) && mode === "close" && inPopup) {
        const toastText = note.sent.short;
        scheduled = true;
        handle = timers.set(() => {
          scheduled = false;
          options.onClosingChange(false);
          options.close(toastText);
        }, CLOSE_AFTER_MS);
        if (!was) options.onClosingChange(true);
        return;
      }
      if (was) options.onClosingChange(false);
    },
    cancel,
    dispose: stop,
    isClosing: () => scheduled,
  };
}
