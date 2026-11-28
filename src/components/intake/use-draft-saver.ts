"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { updateDraft } from "@/app/(app)/add/actions";
import type { DraftFields } from "./form-state";

export type SaveState = "idle" | "saving" | "saved" | "error";

const TYPING_DELAY_MS = 600;
const RETRY_DELAY_MS = 4000;

/**
 * Saves edits to the draft as they are made. Changes made close together are
 * sent as one; one request is in flight at a time and each carries everything
 * changed since the last, so a slow connection never reorders edits. A failed
 * save keeps its changes and tries again, and `flush` lets the Save button
 * wait for whatever is still pending. The draft is also flushed when the page
 * is hidden (the phone locks, the tab changes), which is when a debounce timer
 * would otherwise never fire.
 */
export function useDraftSaver(intakeId: string) {
  const pending = useRef<DraftFields>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const [state, setState] = useState<SaveState>("idle");
  const [message, setMessage] = useState<string | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const send = useCallback(async () => {
    while (Object.keys(pending.current).length > 0) {
      const patch = pending.current;
      pending.current = {};
      setState("saving");
      let failure: string | null = null;
      try {
        const result = await updateDraft({ id: intakeId, patch });
        if (!result.ok) failure = result.error.message;
      } catch {
        failure = "The connection dropped.";
      }
      if (failure !== null) {
        // Keep the failed changes, under anything typed since.
        pending.current = { ...patch, ...pending.current };
        setState("error");
        setMessage(failure);
        clearTimer();
        timer.current = setTimeout(() => {
          timer.current = null;
          chain.current = chain.current.then(send);
        }, RETRY_DELAY_MS);
        return;
      }
    }
    setState("saved");
    setMessage(null);
  }, [intakeId, clearTimer]);

  const flush = useCallback(() => {
    clearTimer();
    chain.current = chain.current.then(send);
    return chain.current;
  }, [send, clearTimer]);

  const queue = useCallback(
    (fields: DraftFields, options: { immediate?: boolean } = {}) => {
      pending.current = { ...pending.current, ...fields };
      clearTimer();
      timer.current = setTimeout(
        () => {
          timer.current = null;
          chain.current = chain.current.then(send);
        },
        options.immediate ? 0 : TYPING_DELAY_MS,
      );
    },
    [send, clearTimer],
  );

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
      // Leaving the screen with an edit still waiting: send it now.
      if (Object.keys(pending.current).length > 0) void flush();
    };
  }, [flush]);

  return { queue, flush, state, message };
}
