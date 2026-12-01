import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ANSWER_DEADLINE_MS,
  createTakeKeys,
  KEY_REUSE_MS,
  NoAnswerError,
  outcomeOfAnswerError,
  withDeadline,
} from "./take-keys";

function counter() {
  let n = 0;
  return () => `key-${++n}`;
}

describe("createTakeKeys: one set of keys for one sheet", () => {
  it("never shares a pending key between two sets, so a new packet's Add is a new press", () => {
    // Put away makes a set for every sheet it opens (put-away-sheet.tsx): the key of an Add whose answer was lost
    // belongs to that sheet. Were the set shared, the next packet of the same item, place and amount would reuse the
    // key, the server would answer the first movement and write nothing, and a real delivery would go uncounted.
    const subject = "item.place.10";
    const mint = counter();
    const first = createTakeKeys(mint);
    const second = createTakeKeys(mint);
    const lost = first.keyFor(subject, 0);
    first.settle(subject, "unknown", 10);
    expect(first.keyFor(subject, 1_000)).toBe(lost);
    expect(second.keyFor(subject, 2_000)).not.toBe(lost);
  });

  it("mints a different key on every call", async () => {
    const { newKey } = await import("./take-keys");
    expect(newKey()).not.toBe(newKey());
    expect(newKey()).toMatch(/^[0-9a-z]+-[0-9a-f]{12}$/);
  });
});

describe("createTakeKeys: nothing is taken twice", () => {
  it("reuses the key of a take whose outcome is unknown, for a limited time", () => {
    const keys = createTakeKeys(counter());
    const first = keys.keyFor("AAAAAA", 0);
    keys.settle("AAAAAA", "unknown", 100);
    // A tap, or the label leaving and coming back, within two minutes: the same key.
    expect(keys.keyFor("AAAAAA", 5_000)).toBe(first);
    keys.settle("AAAAAA", "unknown", 5_100);
    expect(keys.keyFor("AAAAAA", 100_000)).toBe(first);
    // The limit counts from the last try.
    keys.settle("AAAAAA", "unknown", 100_100);
    expect(keys.keyFor("AAAAAA", 100_100 + KEY_REUSE_MS - 1)).toBe(first);
    keys.settle("AAAAAA", "unknown", 100_100 + KEY_REUSE_MS - 1);
    // After two minutes with no try, the earlier take is forgotten: a new key.
    expect(keys.keyFor("AAAAAA", 400_000)).not.toBe(first);
  });

  it("uses a new key after an answer, yes or no", () => {
    for (const outcome of ["ok", "refused"] as const) {
      const keys = createTakeKeys(counter());
      const first = keys.keyFor("AAAAAA", 0);
      keys.settle("AAAAAA", outcome, 100);
      expect(keys.keyFor("AAAAAA", 200)).not.toBe(first);
    }
  });

  it("a known answer after unknown tries spends the key", () => {
    const keys = createTakeKeys(counter());
    const first = keys.keyFor("AAAAAA", 0);
    keys.settle("AAAAAA", "unknown", 10);
    expect(keys.keyFor("AAAAAA", 20)).toBe(first);
    keys.settle("AAAAAA", "ok", 30);
    expect(keys.keyFor("AAAAAA", 40)).not.toBe(first);
  });

  it("keeps the codes apart", () => {
    const keys = createTakeKeys(counter());
    const a = keys.keyFor("AAAAAA", 0);
    const b = keys.keyFor("BBBBBB", 0);
    expect(a).not.toBe(b);
    keys.settle("AAAAAA", "unknown", 10);
    keys.settle("BBBBBB", "ok", 10);
    expect(keys.keyFor("AAAAAA", 20)).toBe(a);
    expect(keys.keyFor("BBBBBB", 20)).not.toBe(b);
  });
});

describe("withDeadline", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("passes an answer on, and an error", async () => {
    await expect(withDeadline(Promise.resolve(7))).resolves.toBe(7);
    await expect(withDeadline(Promise.reject(new Error("x")))).rejects.toThrow(
      "x",
    );
  });

  it("gives up when no answer comes, and drops a late one", async () => {
    let late: (value: number) => void = () => {};
    const slow = new Promise<number>((resolve) => {
      late = resolve;
    });
    const waiting = withDeadline(slow);
    const rejected = expect(waiting).rejects.toBeInstanceOf(NoAnswerError);
    await vi.advanceTimersByTimeAsync(ANSWER_DEADLINE_MS);
    await rejected;
    late(1);
  });
});

describe("an answer that says the server failed keeps the key (F3)", () => {
  it.each([
    "internal_error",
    "unavailable",
  ])("%s: the outcome is unknown, so the next try of that code sends the same key", (code) => {
    expect(outcomeOfAnswerError(code)).toBe("unknown");
    const keys = createTakeKeys(counter());
    const first = keys.keyFor("AAAAAA", 0);
    keys.settle("AAAAAA", outcomeOfAnswerError(code), 100);
    expect(keys.keyFor("AAAAAA", 3_000)).toBe(first);
  });

  it.each([
    "validation_error",
    "conflict",
    "insufficient_stock",
    "not_found",
    "unauthorised",
    "forbidden",
    "rate_limited",
  ])("%s: a real refusal spends the key", (code) => {
    expect(outcomeOfAnswerError(code)).toBe("refused");
    const keys = createTakeKeys(counter());
    const first = keys.keyFor("AAAAAA", 0);
    keys.settle("AAAAAA", outcomeOfAnswerError(code), 100);
    expect(keys.keyFor("AAAAAA", 3_000)).not.toBe(first);
  });
});
