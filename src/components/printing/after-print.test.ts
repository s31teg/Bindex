import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLOSE_AFTER_MS,
  createAfterPrint,
  isSentNote,
  revealMargin,
  showsShortSentence,
} from "./after-print";
import type { Note } from "./note";

const sent: Note = {
  tone: "ok",
  text: "Label sent to ZD420-203dpi (192.0.2.10:9100).",
  sent: { short: "Label sent to ZD420-203dpi." },
};

function setup() {
  const calls: string[] = [];
  const closing: boolean[] = [];
  const controller = createAfterPrint({
    reveal: () => calls.push("reveal"),
    close: (text) => calls.push(`close:${text}`),
    onClosingChange: (value) => closing.push(value),
  });
  return { calls, closing, controller };
}

describe("after a label is sent", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sent in close mode: scrolled into view first, then close after 3000 ms with the short sentence", () => {
    const { calls, closing, controller } = setup();
    controller.result(sent, "close", true);
    expect(calls).toEqual(["reveal"]);
    expect(closing).toEqual([true]);
    vi.advanceTimersByTime(CLOSE_AFTER_MS - 1);
    expect(calls).toEqual(["reveal"]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual(["reveal", "close:Label sent to ZD420-203dpi."]);
    expect(closing).toEqual([true, false]);
    expect(CLOSE_AFTER_MS).toBe(3000);
  });

  it("a click or key cancels; a scroll, which the popup never reports, does not", () => {
    const { calls, closing, controller } = setup();
    controller.result(sent, "close", true);
    vi.advanceTimersByTime(2000);
    // A touch scroll in the popup is no event for the controller: nothing here.
    vi.advanceTimersByTime(900);
    expect(controller.isClosing()).toBe(true);
    controller.cancel();
    expect(controller.isClosing()).toBe(false);
    vi.advanceTimersByTime(10_000);
    expect(calls).toEqual(["reveal"]);
    expect(closing).toEqual([true, false]);
  });

  it("Keep open cancels, and cancelling twice says nothing twice", () => {
    const { calls, closing, controller } = setup();
    controller.result(sent, "close", true);
    controller.cancel();
    controller.cancel();
    vi.advanceTimersByTime(5000);
    expect(calls).toEqual(["reveal"]);
    expect(closing).toEqual([true, false]);
  });

  it("stay never closes, but still brings the notice into view", () => {
    const { calls, closing, controller } = setup();
    controller.result(sent, "stay", true);
    vi.advanceTimersByTime(60_000);
    expect(calls).toEqual(["reveal"]);
    expect(closing).toEqual([]);
  });

  it("fail, warn and refusal never close", () => {
    const { calls, controller } = setup();
    const fail: Note = { tone: "fail", text: "Label not sent. Offline." };
    const warn: Note = {
      tone: "warn",
      text: "Nothing was sent. ZD420-203dpi has the 35 × 15 mm roll in.",
      roll: { printerId: "p", printerName: "ZD420-203dpi", load: "50x40" },
    };
    const saved: Note = { tone: "ok", text: "Saved." };
    for (const note of [fail, warn, saved]) {
      controller.result(note, "close", true);
      vi.advanceTimersByTime(60_000);
    }
    expect(calls).toEqual(["reveal", "reveal", "reveal"]);
  });

  it("no popup (the item page's card, the desktop panel) never closes", () => {
    const { calls, closing, controller } = setup();
    controller.result(sent, "close", false);
    vi.advanceTimersByTime(60_000);
    expect(calls).toEqual(["reveal"]);
    expect(closing).toEqual([]);
  });

  it("a cleared or replaced result stops the timer", () => {
    const { calls, closing, controller } = setup();
    controller.result(sent, "close", true);
    vi.advanceTimersByTime(1000);
    controller.result(null, "close", true);
    vi.advanceTimersByTime(10_000);
    expect(calls).toEqual(["reveal"]);
    expect(closing).toEqual([true, false]);
    controller.result(sent, "close", true);
    controller.result({ tone: "fail", text: "x" }, "close", true);
    vi.advanceTimersByTime(10_000);
    expect(calls).toEqual(["reveal", "reveal", "reveal"]);
  });

  it("dispose stops the timer without a word", () => {
    const { calls, closing, controller } = setup();
    controller.result(sent, "close", true);
    controller.dispose();
    vi.advanceTimersByTime(10_000);
    expect(calls).toEqual(["reveal"]);
    expect(closing).toEqual([true]);
  });
});

describe("what the notice says", () => {
  it("is green only for a sent note", () => {
    expect(isSentNote(sent)).toBe(true);
    expect(isSentNote({ tone: "ok", text: "Saved." })).toBe(false);
    expect(isSentNote({ ...sent, tone: "fail" })).toBe(false);
    expect(isSentNote({ ...sent, tone: "warn" })).toBe(false);
    expect(isSentNote(null)).toBe(false);
  });

  it("shows the short sentence only in a popup that closes", () => {
    expect(showsShortSentence("close", true)).toBe(true);
    expect(showsShortSentence("stay", true)).toBe(false);
    expect(showsShortSentence("close", false)).toBe(false);
    expect(showsShortSentence("stay", false)).toBe(false);
  });

  it("shows the whole note, detail lines included, once the close was cancelled", () => {
    expect(showsShortSentence("close", true, false)).toBe(true);
    expect(showsShortSentence("close", true, true)).toBe(false);
    expect(showsShortSentence("stay", true, true)).toBe(false);
  });
});

describe("where the notice is scrolled to", () => {
  it("on a phone, on a page, it stops above the tab bar and the fixed action bar", () => {
    const margin = revealMargin(false, true);
    expect(margin).toContain("--tab-bar-offset");
    expect(margin).toContain("--action-bar-offset");
    expect(margin).toContain("1rem");
  });

  it("in a popup, and from 1024 px, it keeps a plain 16 px", () => {
    expect(revealMargin(true, true)).toBe("1rem");
    expect(revealMargin(false, false)).toBe("1rem");
    expect(revealMargin(true, false)).toBe("1rem");
  });
});
