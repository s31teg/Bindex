import type { TakeOutcome } from "./markers";

/**
 * The idempotency keys of the scanner's sheets, so that nothing is ever taken (or put away) twice and nothing is
 * retried by itself. A press of a sheet sends a key; the server does what the press asks once for a key and answers
 * the same for a key it has seen. A key stands for one press, named by its subject: the part, the place and the number
 * the sheet showed (Take out) or the like (Put away). So:
 *
 *  - when the outcome is known (the server answered, yes or no), the key is spent and the next press of that subject
 *    gets a new one. "No" is a real refusal (invalid, in conflict, not found, none left); an answer that says the
 *    server itself failed is not one (`outcomeOfAnswerError`);
 *  - when it is not known (the call threw, no answer came, or the server failed: it may or may not have done it), the
 *    next press of the same subject, in the same sheet or in a new one opened for the same part, place and number,
 *    reuses the same key for `KEY_REUSE_MS`: a press the server already did is answered, not done again;
 *  - a Take out that succeeded after its sheet was gone keeps its key like an unknown one only when another sheet is
 *    open at that moment or a lookup is waiting whose sheet opens next (the pop-up is drawn beneath it and the person
 *    may not have seen it), until that pop-up's
 *    Undo is pressed: `spend` ends it then, because a person who undid the take has seen it and the next press of that
 *    subject is a take of its own. With no sheet over the pop-up the person was told, and the key is spent.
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
  /** The key for a press of `subject` that starts now. */
  keyFor: (subject: string, now: number) => string;
  /** The press of `subject` ended with this outcome; a key survives only an unknown one. */
  settle: (subject: string, outcome: TakeOutcome, now: number) => void;
  /** Ends the kept key of `subject` when it is still `key`: a newer press's key is left alone. */
  spend: (subject: string, key: string) => void;
};

export function createTakeKeys(
  mint: () => string,
  reuseMs = KEY_REUSE_MS,
): TakeKeys {
  const pending = new Map<string, { key: string; at: number }>();
  return {
    keyFor(subject, now) {
      const before = pending.get(subject);
      if (before && now - before.at < reuseMs) return before.key;
      const key = mint();
      pending.set(subject, { key, at: now });
      return key;
    },
    settle(subject, outcome, now) {
      if (outcome === "unknown") {
        const before = pending.get(subject);
        // The time counts from this try: the server may have done it just now.
        if (before) pending.set(subject, { key: before.key, at: now });
      } else {
        pending.delete(subject);
      }
    },
    spend(subject, key) {
      if (pending.get(subject)?.key === key) pending.delete(subject);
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
