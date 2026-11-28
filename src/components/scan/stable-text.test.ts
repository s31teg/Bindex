import { describe, expect, it } from "vitest";
import { createStableText, STABLE_MS, type Timers } from "./stable-text";

/** A clock the test moves by hand. */
function fakeTimers() {
  let now = 0;
  let next = 1;
  const pending = new Map<number, { at: number; callback: () => void }>();
  const timers: Timers = {
    setTimeout(callback, ms) {
      const id = next++;
      pending.set(id, { at: now + ms, callback });
      return id;
    },
    clearTimeout(handle) {
      pending.delete(handle as number);
    },
  };
  return {
    timers,
    advance(ms: number) {
      const until = now + ms;
      for (;;) {
        const due = [...pending.entries()]
          .filter(([, timer]) => timer.at <= until)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        pending.delete(due[0]);
        now = due[1].at;
        due[1].callback();
      }
      now = until;
    },
  };
}

describe("createStableText", () => {
  it("announces a sentence only after it has stayed for about a second", () => {
    expect(STABLE_MS).toBe(1000);
    const clock = fakeTimers();
    const said: string[] = [];
    const stable = createStableText(
      (text) => said.push(text),
      1000,
      clock.timers,
    );
    stable.set("Found label 7K2Q9X.");
    clock.advance(999);
    expect(said).toEqual([]);
    clock.advance(1);
    expect(said).toEqual(["Found label 7K2Q9X."]);
  });

  it("says nothing about sentences that change several times a second", () => {
    const clock = fakeTimers();
    const said: string[] = [];
    const stable = createStableText(
      (text) => said.push(text),
      1000,
      clock.timers,
    );
    const sentences = [
      "Point at a Bindex label",
      "Label AAAAAA is outside the square. Move it into the square, or tap it.",
      "Found label AAAAAA.",
    ];
    for (let step = 0; step < 24; step++) {
      stable.set(sentences[step % 3] as string);
      clock.advance(125);
    }
    expect(said).toEqual([]);
    // The phone settles: the last sentence is announced a second later.
    clock.advance(1000);
    expect(said).toEqual([sentences[(24 - 1) % 3]]);
  });

  it("restarts the wait when the sentence changes, and does not restart it for the same sentence", () => {
    const clock = fakeTimers();
    const said: string[] = [];
    const stable = createStableText(
      (text) => said.push(text),
      1000,
      clock.timers,
    );
    stable.set("A");
    clock.advance(600);
    stable.set("A");
    clock.advance(400);
    expect(said).toEqual(["A"]);
    stable.set("B");
    clock.advance(600);
    stable.set("C");
    clock.advance(999);
    expect(said).toEqual(["A"]);
    clock.advance(1);
    expect(said).toEqual(["A", "C"]);
  });

  it("does not repeat a sentence that was announced and came back after a glitch", () => {
    const clock = fakeTimers();
    const said: string[] = [];
    const stable = createStableText(
      (text) => said.push(text),
      1000,
      clock.timers,
    );
    stable.set("A");
    clock.advance(1000);
    stable.set("B");
    clock.advance(300);
    stable.set("A");
    clock.advance(5000);
    expect(said).toEqual(["A"]);
  });

  it("drops a pending announcement when stopped", () => {
    const clock = fakeTimers();
    const said: string[] = [];
    const stable = createStableText(
      (text) => said.push(text),
      1000,
      clock.timers,
    );
    stable.set("A");
    stable.stop();
    clock.advance(5000);
    expect(said).toEqual([]);
  });
});
