import { describe, expect, it } from "vitest";
import {
  type SettleEvent,
  type SettleState,
  sameValue,
  settleStart,
  settleStep,
} from "./use-settled";

const run = <T>(
  state: SettleState<T>,
  ...events: SettleEvent<T>[]
): SettleState<T> => events.reduce(settleStep, state);

const start = () => settleStart("M2×4.3.2");

describe("settleStep, the reducer behind useSettled", () => {
  it("starts showing the value it is given, so the server and the browser draw the same", () => {
    const state = start();
    expect(state.shown).toBe("M2×4.3.2");
    expect(state.latest).toBe("M2×4.3.2");
    expect(state.held).toBe(false);
  });

  it("keeps what is shown while the value changes", () => {
    const state = run(start(), { type: "change", value: "M2×4×3.2" });
    expect(state.shown).toBe("M2×4.3.2");
    expect(state.latest).toBe("M2×4×3.2");
  });

  it("shows the latest value when the timer runs out", () => {
    const state = run(
      start(),
      { type: "change", value: "M2×4" },
      { type: "change", value: "M2×4×3" },
      { type: "due" },
    );
    expect(state.shown).toBe("M2×4×3");
  });

  it("shows the latest value at once on a flush, and remembers its key", () => {
    const state = run(
      start(),
      { type: "change", value: "M3" },
      { type: "flush", key: 4 },
    );
    expect(state.shown).toBe("M3");
    expect(state.flushKey).toBe(4);
  });

  it("treats a change to an equal value as no change", () => {
    const first = settleStart({ name: "Nut", spec: "M3" });
    const same = settleStep(first, {
      type: "change",
      value: { name: "Nut", spec: "M3" },
    });
    expect(same).toBe(first);
  });

  it("holds what is shown while a press is on the field: a due update waits", () => {
    const state = run(
      start(),
      { type: "hold" },
      { type: "change", value: "M2×4×3.2" },
      { type: "due" },
    );
    expect(state.shown).toBe("M2×4.3.2");
    expect(state.latest).toBe("M2×4×3.2");
    expect(state.due).toBe(true);
  });

  it("holds what is shown while a press is on the field: a flush waits too (the blur the press itself caused)", () => {
    const state = run(
      start(),
      { type: "hold" },
      { type: "change", value: "M2×4×3.2" },
      { type: "flush", key: 1 },
    );
    expect(state.shown).toBe("M2×4.3.2");
    expect(state.due).toBe(true);
    expect(state.flushKey).toBe(1);
  });

  it("applies what came due the moment the press is released", () => {
    const state = run(
      start(),
      { type: "hold" },
      { type: "change", value: "M2×4×3.2" },
      { type: "flush", key: 1 },
      { type: "release" },
    );
    expect(state.shown).toBe("M2×4×3.2");
    expect(state.held).toBe(false);
    expect(state.due).toBe(false);
  });

  it("applies nothing on release when nothing came due, and the timer still runs", () => {
    const released = run(
      start(),
      { type: "hold" },
      { type: "change", value: "M2×4" },
      { type: "release" },
    );
    expect(released.shown).toBe("M2×4.3.2");
    expect(settleStep(released, { type: "due" }).shown).toBe("M2×4");
  });

  it("does not change on a hold or a release it is already in", () => {
    const held = settleStep(start(), { type: "hold" });
    expect(settleStep(held, { type: "hold" })).toBe(held);
    const free = start();
    expect(settleStep(free, { type: "release" })).toBe(free);
  });

  it("applies the newest value on release when more was typed after the update came due", () => {
    const state = run(
      start(),
      { type: "hold" },
      { type: "change", value: "M2×4" },
      { type: "due" },
      { type: "change", value: "M2×4×3.2" },
      { type: "release" },
    );
    expect(state.shown).toBe("M2×4×3.2");
  });
});

describe("sameValue", () => {
  it("compares plain objects by their fields", () => {
    expect(sameValue({ a: 1, b: "x" }, { a: 1, b: "x" })).toBe(true);
    expect(sameValue({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameValue({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameValue("x", "x")).toBe(true);
    expect(sameValue(null, { a: 1 })).toBe(false);
  });
});
