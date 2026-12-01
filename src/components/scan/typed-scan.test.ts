import { describe, expect, it } from "vitest";
import {
  EMPTY_TYPED_BUFFER,
  stepTypedScan,
  TYPED_STALE_MS,
  type TypedBuffer,
  type TypedKey,
} from "./typed-scan";

const key = (
  name: string,
  at: number,
  extra: Partial<TypedKey> = {},
): TypedKey => ({
  key: name,
  at,
  ctrl: false,
  meta: false,
  alt: false,
  editable: false,
  ...extra,
});

/** Plays keys one after another, as a reader or a person sends them. */
function play(
  keys: readonly TypedKey[],
  from: TypedBuffer = EMPTY_TYPED_BUFFER,
) {
  let buffer = from;
  const prevented: boolean[] = [];
  const scans: (string | null)[] = [];
  for (const k of keys) {
    const step = stepTypedScan(buffer, k);
    buffer = step.buffer;
    prevented.push(step.preventDefault);
    scans.push(step.scan);
  }
  return { buffer, prevented, scans };
}

/** The keys of a text, 10 ms apart, then Enter. */
function reader(text: string, start = 0): TypedKey[] {
  const keys = [...text].map((c, i) => key(c, start + i * 10));
  return [...keys, key("Enter", start + text.length * 10)];
}

describe("a scan from a hand-held reader (Put away)", () => {
  it("is four characters or more and Enter, and the buffer is empty after it", () => {
    const { scans, buffer } = play(reader("5012345678900"));
    expect(scans.at(-1)).toBe("5012345678900");
    expect(scans.slice(0, -1).every((s) => s === null)).toBe(true);
    expect(buffer).toEqual(EMPTY_TYPED_BUFFER);
    expect(play(reader("ABCD")).scans.at(-1)).toBe("ABCD");
  });

  it("is no scan with three characters: Enter is prevented all the same and the buffer is empty", () => {
    const { scans, prevented, buffer } = play(reader("ABC"));
    expect(scans.at(-1)).toBeNull();
    expect(prevented.at(-1)).toBe(true);
    expect(buffer).toEqual(EMPTY_TYPED_BUFFER);
  });

  it("keeps the buffer over the Shift before each capital: BX-4417-M3 sent as a reader sends it is one scan", () => {
    const keys: TypedKey[] = [];
    let at = 0;
    for (const c of "BX-4417-M3") {
      if (/[A-Z]/.test(c)) {
        at += 5;
        keys.push(key("Shift", at));
      }
      at += 5;
      keys.push(key(c, at));
    }
    keys.push(key("Enter", at + 5));
    const { scans, prevented } = play(keys);
    expect(scans.at(-1)).toBe("BX-4417-M3");
    // A Shift on its own is never taken; every character and the Enter are.
    keys.forEach((k, i) => {
      expect(prevented[i]).toBe(k.key !== "Shift");
    });
  });

  it("ignores CapsLock, AltGraph, Control, Alt and Meta on their own", () => {
    for (const name of ["CapsLock", "AltGraph", "Control", "Alt", "Meta"]) {
      const before: TypedBuffer = { text: "AB", last: 100 };
      const step = stepTypedScan(before, key(name, 150));
      expect(step.buffer).toBe(before);
      expect(step.preventDefault).toBe(false);
      expect(step.scan).toBeNull();
    }
  });

  it("starts again after a gap over 1000 ms, and an Enter after such a buffer keeps its default", () => {
    const stale = play([
      ...reader("AB").slice(0, 2),
      key("C", 2 * 10 + TYPED_STALE_MS + 1),
      key("D", 2 * 10 + TYPED_STALE_MS + 11),
    ]);
    expect(stale.buffer.text).toBe("CD");

    const enter = stepTypedScan(
      { text: "ABCDEF", last: 0 },
      key("Enter", TYPED_STALE_MS + 1),
    );
    expect(enter.preventDefault).toBe(false);
    expect(enter.scan).toBeNull();
    expect(enter.buffer).toEqual(EMPTY_TYPED_BUFFER);
    // Exactly 1000 ms is still fresh.
    expect(
      stepTypedScan({ text: "ABCD", last: 0 }, key("Enter", TYPED_STALE_MS))
        .scan,
    ).toBe("ABCD");
  });

  it("prevents a Space and an Enter after a buffered key, so a reader never presses a focused button", () => {
    const space = stepTypedScan({ text: "A", last: 0 }, key(" ", 10));
    expect(space.preventDefault).toBe(true);
    expect(space.buffer.text).toBe("A ");
    const enter = stepTypedScan({ text: "A", last: 0 }, key("Enter", 10));
    expect(enter.preventDefault).toBe(true);
  });

  it("leaves a Space and an Enter with nothing buffered to press a focused button for a person", () => {
    for (const name of [" ", "Enter"]) {
      const step = stepTypedScan(EMPTY_TYPED_BUFFER, key(name, 10));
      expect(step.preventDefault).toBe(false);
      expect(step.scan).toBeNull();
      expect(step.buffer).toEqual(EMPTY_TYPED_BUFFER);
    }
  });

  it("empties the buffer on Escape, Tab or an arrow and keeps their defaults", () => {
    for (const name of ["Escape", "Tab", "ArrowDown"]) {
      const step = stepTypedScan({ text: "ABCD", last: 0 }, key(name, 10));
      expect(step.buffer).toEqual(EMPTY_TYPED_BUFFER);
      expect(step.preventDefault).toBe(false);
      expect(step.scan).toBeNull();
    }
  });

  it("does not act inside an editable element or with Ctrl, Meta or Alt held, and leaves the buffer alone", () => {
    const before: TypedBuffer = { text: "AB", last: 100 };
    for (const extra of [
      { editable: true },
      { ctrl: true },
      { meta: true },
      { alt: true },
    ]) {
      const step = stepTypedScan(before, key("c", 110, extra));
      expect(step.buffer).toBe(before);
      expect(step.preventDefault).toBe(false);
      expect(step.scan).toBeNull();
    }
    expect(
      stepTypedScan(before, key("Enter", 110, { editable: true }))
        .preventDefault,
    ).toBe(false);
  });

  it("takes the text of a reader that sends a space inside the code", () => {
    expect(play(reader("5 012345 678900")).scans.at(-1)).toBe(
      "5 012345 678900",
    );
  });
});
