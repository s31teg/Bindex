import { describe, expect, it } from "vitest";
import {
  parse,
  remember,
  restoreStep,
  SCROLL_CAP,
  serialise,
} from "./scroll-memory";

describe("remember", () => {
  it("keeps the latest value of a key, as the most recent", () => {
    const memory = remember(new Map(), "a", 10);
    remember(memory, "b", 20);
    remember(memory, "a", 30);
    expect([...memory]).toEqual([
      ["b", 20],
      ["a", 30],
    ]);
  });

  it("holds at most 50 entries and drops the oldest", () => {
    const memory = new Map<string, number>();
    for (let i = 0; i < SCROLL_CAP + 5; i += 1)
      remember(memory, `k${i}`, i + 1);
    expect(memory.size).toBe(50);
    expect(memory.has("k0")).toBe(false);
    expect(memory.has("k4")).toBe(false);
    expect(memory.has("k5")).toBe(true);
    expect(memory.has(`k${SCROLL_CAP + 4}`)).toBe(true);
  });

  it("honours another cap and rounds", () => {
    const memory = remember(remember(new Map(), "a", 1.4, 1), "b", 2.6, 1);
    expect([...memory]).toEqual([["b", 3]]);
  });
});

describe("parse and serialise", () => {
  it("round-trips in order", () => {
    const memory = remember(remember(new Map(), "a", 1), "b", 735);
    expect([...parse(serialise(memory))]).toEqual([...memory]);
  });

  it("garbage is an empty memory", () => {
    for (const text of [
      null,
      undefined,
      "",
      "not json",
      "{}",
      "42",
      '"x"',
      "[1,2]",
      '[["a"]]',
      '[["a","b"]]',
      '[["a",null]]',
    ]) {
      expect(parse(text).size).toBe(0);
    }
  });

  it("keeps the good pairs of a partly good text", () => {
    expect([...parse('[["a",5],["b"],["c",7]]')]).toEqual([
      ["a", 5],
      ["c", 7],
    ]);
  });

  it("applies the cap to what it reads", () => {
    const text = JSON.stringify(
      Array.from({ length: 60 }, (_, i) => [`k${i}`, i + 1]),
    );
    expect(parse(text).size).toBe(50);
  });
});

describe("restoreStep", () => {
  it("nothing remembered, or the top: done", () => {
    expect(restoreStep({ target: undefined, scrollY: 0, room: 900 })).toBe(
      "done",
    );
    expect(restoreStep({ target: 0, scrollY: 50, room: 900 })).toBe("done");
  });

  it("already within two pixels: done", () => {
    expect(restoreStep({ target: 735, scrollY: 733, room: 900 })).toBe("done");
    expect(restoreStep({ target: 735, scrollY: 737, room: 900 })).toBe("done");
  });

  it("the page is tall enough: scroll", () => {
    expect(restoreStep({ target: 735, scrollY: 0, room: 735 })).toBe("scroll");
    expect(restoreStep({ target: 735, scrollY: 0, room: 733 })).toBe("scroll");
  });

  it("the page is still short: wait", () => {
    expect(restoreStep({ target: 735, scrollY: 0, room: 0 })).toBe("wait");
    expect(restoreStep({ target: 735, scrollY: 300, room: 732 })).toBe("wait");
  });
});
