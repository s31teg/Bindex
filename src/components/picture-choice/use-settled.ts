"use client";

import { useEffect, useReducer } from "react";

/**
 * A value that follows another one, late (design-spec amendment 48, section
 * 9.2): what the Picture field shows is what the form held 600 ms after the
 * typing stopped, or at once when a field is left, and never while a finger is
 * on the field.
 *
 * `settleStep` is the pure reducer the hook drives; the hook adds one timer.
 */

export type SettleState<T> = {
  /** What the caller shows. */
  shown: T;
  /** What the value is now. */
  latest: T;
  /** An update came due (the timer ran out, or a flush) while held: it applies on release. */
  due: boolean;
  held: boolean;
  /** The last flush key seen. */
  flushKey: number;
};

export type SettleEvent<T> =
  | { type: "change"; value: T }
  | { type: "due" }
  | { type: "flush"; key?: number }
  | { type: "hold" }
  | { type: "release" };

/** Two values are the same when they are, or when they are plain objects with the same fields. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  ) {
    return false;
  }
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) =>
    Object.is(
      (a as Record<string, unknown>)[key],
      (b as Record<string, unknown>)[key],
    ),
  );
}

/** The first state: what is shown is the value itself, so the server and the browser draw the same. */
export function settleStart<T>(value: T, flushKey = 0): SettleState<T> {
  return { shown: value, latest: value, due: false, held: false, flushKey };
}

/** Applies what came due: the latest value is shown. */
const apply = <T>(state: SettleState<T>): SettleState<T> => ({
  ...state,
  shown: state.latest,
  due: false,
});

export function settleStep<T>(
  state: SettleState<T>,
  event: SettleEvent<T>,
): SettleState<T> {
  switch (event.type) {
    case "change":
      return sameValue(state.latest, event.value)
        ? state
        : { ...state, latest: event.value };
    case "due":
    case "flush": {
      const flushKey =
        event.type === "flush" && event.key !== undefined
          ? event.key
          : state.flushKey;
      const next = { ...state, flushKey };
      // A press is on the field: what it shows stays, and the update waits for the press to end.
      return next.held ? { ...next, due: true } : apply(next);
    }
    case "hold":
      return state.held ? state : { ...state, held: true };
    case "release": {
      if (!state.held) return state;
      const next = { ...state, held: false };
      return next.due ? apply(next) : next;
    }
  }
}

/**
 * The value 600 ms (`delayMs`) after it last changed, or at once when
 * `flushKey` changes; while `held` is true it keeps returning what it returned
 * when `held` became true, and applies any update that came due at once when
 * `held` turns false. Its first value is `value` itself, on the server and in
 * the browser alike.
 *
 * The hook reads its inputs while it renders, so a press, a change and a flush
 * that arrive together are seen together, in that order.
 */
export function useSettled<T>(
  value: T,
  delayMs: number,
  flushKey: number,
  held: boolean,
): T {
  const [state, dispatch] = useReducer(settleStep<T>, undefined, () =>
    settleStart(value, flushKey),
  );
  if (held !== state.held) dispatch({ type: held ? "hold" : "release" });
  if (!sameValue(value, state.latest)) dispatch({ type: "change", value });
  if (flushKey !== state.flushKey) dispatch({ type: "flush", key: flushKey });

  const waiting = !sameValue(state.shown, state.latest) && !state.due;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the timer restarts when the latest value changes
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => dispatch({ type: "due" }), delayMs);
    return () => clearTimeout(timer);
  }, [waiting, state.latest, delayMs]);

  return state.shown;
}
