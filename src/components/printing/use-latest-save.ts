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
 * The save function may change between renders; the newest one is used.
 */
export function useLatestSave<T>(
  save: (value: T) => Promise<ActionOutcome<Note>>,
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
          try {
            return noteFrom(await latest.current(value));
          } catch {
            return UNREACHABLE_NOTE;
          }
        },
        {
          onStart: () => {
            setBusy(true);
            setNote(null);
          },
          onResult: setNote,
          onIdle: () => setBusy(false),
        },
      ),
  );
  useEffect(() => () => saver.dispose(), [saver]);
  return { saver, busy, note };
}
