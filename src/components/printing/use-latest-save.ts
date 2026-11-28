"use client";

import { useEffect, useRef, useState } from "react";
import { type ActionOutcome, type Note, noteFrom } from "./note";
import { LatestSave } from "./pending-save";
import { UNREACHABLE_NOTE } from "./use-busy-note";

/**
 * The saver of a typed value for a section: a `LatestSave` that turns every
 * answer into a note. `busy` is true from the first save of a run to the
 * last; `note` says what the last save did (or that it failed). A value that
 * is waiting when the section unmounts is saved, not dropped.
 *
 * A save that fails keeps its value unsaved (see pending-save.ts), and its note
 * says what was not saved (`what`: "The quantity"), not only what went wrong.
 * The value is tried again by the next change, by `flush`, and when the page
 * is hidden or closed: a quantity typed a moment before a reload, a closed tab
 * or the phone discarding the page is saved at once, as the draft is.
 *
 * The save function may change between renders; the newest one is used.
 */
export function useLatestSave<T>(
  save: (value: T) => Promise<ActionOutcome<Note>>,
  what = "The value",
) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  const [saver] = useState(
    () =>
      new LatestSave<T, Note>(
        async (value) => {
          let note: Note;
          try {
            note = noteFrom(await latest.current(value));
          } catch {
            note = UNREACHABLE_NOTE;
          }
          return note.tone === "fail" ? unsaved(what, note) : note;
        },
        {
          onStart: () => {
            setBusy(true);
            setNote(null);
          },
          onResult: setNote,
          onIdle: () => setBusy(false),
          isFailure: (result) => result.tone === "fail",
        },
      ),
  );
  useEffect(() => {
    const stop = saveWhenHidden(saver, document, window);
    return () => {
      stop();
      saver.dispose();
    };
  }, [saver]);
  return { saver, busy, note };
}

/**
 * Saves what is waiting (or failed) at once when the page is leaving or hidden:
 * `pagehide` (a reload, a closed tab) and `visibilitychange` to hidden (the
 * phone locks, the browser discards the page). Returns the function that stops
 * listening.
 */
export function saveWhenHidden(
  saver: { flush(): Promise<unknown> },
  doc: Pick<EventTarget, "addEventListener" | "removeEventListener"> & {
    visibilityState: string;
  },
  win: Pick<EventTarget, "addEventListener" | "removeEventListener">,
): () => void {
  const onVisibility = () => {
    if (doc.visibilityState === "hidden") void saver.flush();
  };
  const onPageHide = () => void saver.flush();
  doc.addEventListener("visibilitychange", onVisibility);
  win.addEventListener("pagehide", onPageHide);
  return () => {
    doc.removeEventListener("visibilitychange", onVisibility);
    win.removeEventListener("pagehide", onPageHide);
  };
}

/** A failure note that says what was not saved: "The quantity was not saved. Could not reach Bindex." */
export function unsaved(what: string, note: Note): Note {
  const reason = note.text.replace(/^Not saved\.?\s*/, "");
  return {
    ...note,
    text: reason
      ? `${what} was not saved. ${reason}`
      : `${what} was not saved.`,
  };
}
