"use client";

import { useEffect, useRef } from "react";
import {
  EMPTY_TYPED_BUFFER,
  stepTypedScan,
  type TypedBuffer,
} from "./typed-scan";

const EDITABLE = "input, textarea, select, [contenteditable]";

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const editable = target.closest(EDITABLE);
  // contenteditable="false" is not editable.
  return (
    editable !== null && editable.getAttribute("contenteditable") !== "false"
  );
}

/**
 * Takes a hand-held reader's scan on a desktop: the characters it types and
 * the Enter that ends them, with no field focused (design-spec amendment 45,
 * 11.9; the rule is `stepTypedScan`). It listens on the document in the
 * capture phase, so a focused button never sees the keys of a scan: a reader
 * can never press Add. It is on only while `enabled` (Put away); everywhere
 * else the keys are untouched.
 */
export function useTypedScan(
  enabled: boolean,
  onScan: (text: string) => void,
): void {
  const handler = useRef(onScan);
  handler.current = onScan;

  useEffect(() => {
    if (!enabled) return;
    let buffer: TypedBuffer = EMPTY_TYPED_BUFFER;
    // A Space that went into the buffer: its keyup must not press a focused button either.
    let spaceTaken = false;

    const onKeyDown = (event: KeyboardEvent) => {
      const step = stepTypedScan(buffer, {
        key: event.key,
        at: event.timeStamp,
        ctrl: event.ctrlKey,
        meta: event.metaKey,
        alt: event.altKey,
        editable: isEditable(event.target),
      });
      buffer = step.buffer;
      if (step.preventDefault) event.preventDefault();
      if (event.key === " ") spaceTaken = step.preventDefault;
      if (step.scan !== null) handler.current(step.scan);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === " " && spaceTaken) {
        spaceTaken = false;
        event.preventDefault();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("keyup", onKeyUp, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("keyup", onKeyUp, true);
    };
  }, [enabled]);
}
