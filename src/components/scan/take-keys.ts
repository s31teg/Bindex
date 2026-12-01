import type { TakeOutcome } from "./markers";

/**
 * The idempotency keys of "Take out", so that nothing is ever taken twice and
 * nothing is retried by itself. A take sends a key; the server removes one
 * part for a key once and answers the same for a key it has seen. So:
 *
 *  - when the outcome is known (the server answered, yes or no), the key is
 *    spent and the next take of that code gets a new one. "No" is a real
 *    refusal (invalid, in conflict, not found, none left); an answer that says
 *    the server itself failed is not one (`outcomeOfAnswerError`);
 *  - when it is not known (the call threw, no answer came, or the server
 *    failed: it may or may not have done it), the next try for the same code,
 *    by a tap or after the label left and came back, reuses the same key for
 *    `KEY_REUSE_MS`: a take the server already did is answered, not done again.
 *
 * Pure: the key maker and the clock are passed in.
 */

/** How long a take whose outcome is unknown keeps its key. */
export const KEY_REUSE_MS = 120_000;

/** How long to wait for an answer before the outcome is called unknown. */
export const ANSWER_DEADLINE_MS = 20_000;

/**
 * What a failed answer of the server means for the key. Only a refusal is a
 * known "no". An answer that says the server failed (`internal_error`, or
 * `unavailable`: the database dropped, a dependency is down) says nothing
 * about whether the take was done, so the key is kept.
 */
export function outcomeOfAnswerError(code: string): "refused" | "unknown" {
  return code === "internal_error" || code === "unavailable"
    ? "unknown"
    : "refused";
}

/** A new idempotency key: the time in base 36 and twelve random characters. */
export const newKey = (): string =>
  `${Date.now().toString(36)}-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;

export type TakeKeys = {
  /** The key for a take of `code` that starts now. */
  keyFor: (code: string, now: number) => string;
  /** The take of `code` ended with this outcome; a key survives only an unknown one. */
  settle: (code: string, outcome: TakeOutcome, now: number) => void;
};

export function createTakeKeys(
  mint: () => string,
  reuseMs = KEY_REUSE_MS,
): TakeKeys {
  const pending = new Map<string, { key: string; at: number }>();
  return {
    keyFor(code, now) {
      const before = pending.get(code);
      if (before && now - before.at < reuseMs) return before.key;
      const key = mint();
      pending.set(code, { key, at: now });
      return key;
    },
    settle(code, outcome, now) {
      if (outcome === "unknown") {
        const before = pending.get(code);
        // The time counts from this try: the server may have done it just now.
        if (before) pending.set(code, { key: before.key, at: now });
      } else {
        pending.delete(code);
      }
    },
  };
}

/** Thrown by `withDeadline` when no answer came in time. */
export class NoAnswerError extends Error {
  constructor() {
    super("No answer in time");
    this.name = "NoAnswerError";
  }
}

/** The promise's answer, or a `NoAnswerError` when it takes longer than `ms`; a late answer is dropped. */
export function withDeadline<T>(
  promise: Promise<T>,
  ms = ANSWER_DEADLINE_MS,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new NoAnswerError()), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
