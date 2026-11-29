"use client";

import { useCallback, useRef, useState } from "react";
import {
  type ActionOutcome,
  type Note,
  noteFrom,
  onlyPasswordWrong,
} from "./note";

export const UNREACHABLE_NOTE: Note = {
  tone: "fail",
  text: "Could not reach Bindex. Check your connection, then try again.",
};

/**
 * Runs one server action at a time for a section and keeps its result in
 * words. `busy` is the key of the action in flight (so only its button shows
 * a progress word); `note` is the last result (none when the only error is
 * the password, which its field shows). A rejected call (the network
 * dropped) becomes a failure note: nothing ends silently.
 */
export function useBusyNote() {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const running = useRef(false);

  const run = useCallback(
    async (key: string, work: () => Promise<ActionOutcome<Note>>) => {
      if (running.current) return null;
      running.current = true;
      setBusy(key);
      setNote(null);
      let result: Note;
      try {
        const outcome = await work();
        // The password field carries its own error: no second line below.
        if (onlyPasswordWrong(outcome)) return null;
        result = noteFrom(outcome);
      } catch {
        result = UNREACHABLE_NOTE;
      } finally {
        running.current = false;
        setBusy(null);
      }
      setNote(result);
      return result;
    },
    [],
  );

  return { busy, note, run, setNote };
}

/** "" and "-" are no number; anything else is parsed. NaN is what zod then rejects in words. */
export function toNumber(text: string): number {
  const trimmed = text.trim().replace(",", ".");
  return trimmed === "" ? Number.NaN : Number(trimmed);
}

/** Empty means "leave it to the printer": null. */
export function toNullableNumber(text: string): number | null {
  return text.trim() === "" ? null : toNumber(text);
}
