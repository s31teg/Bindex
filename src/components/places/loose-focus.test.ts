import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FIRST_CONTROL,
  FOCUS_GIVE_UP_MS,
  FOCUS_TICK_MS,
  type FocusEnv,
  type FocusNode,
  firstOf,
  followFocus,
} from "./loose-focus";

/** A card made of named controls; `present` says which of them are on the page now. */
function makeCard() {
  const present = new Set<string>();
  const focused: string[] = [];
  const scrolled: string[] = [];
  let top = 0;
  const node = (name: string): FocusNode => ({
    querySelector: () => null,
    querySelectorAll: () => [],
    getAttribute: () => null,
    focus: () => focused.push(name),
  });
  const root: FocusNode = {
    querySelector: (selector) =>
      present.has(selector) ? node(selector) : null,
    querySelectorAll: () => [],
    getAttribute: () => null,
    focus: () => {},
    scrollIntoView: () => scrolled.push("root"),
    getBoundingClientRect: () => ({ top }),
  };
  return {
    root,
    present,
    focused,
    scrolled,
    setTop: (value: number) => {
      top = value;
    },
  };
}

function makeEnv(card: ReturnType<typeof makeCard>) {
  const state = { onCard: true, dialog: false, lost: true };
  const env: FocusEnv = {
    root: () => (state.onCard ? card.root : null),
    dialogOpen: () => state.dialog,
    focusLost: () => state.lost,
    viewportHeight: () => 800,
    later: (fn, ms) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
  };
  return { env, state };
}

const step = () => ({
  placeId: "p1",
  target: firstOf("[edit]", FIRST_CONTROL),
  fallback: firstOf("[heading]"),
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("followFocus", () => {
  it("puts focus on the target once it is there and focus is lost, then stops", () => {
    const card = makeCard();
    const { env } = makeEnv(card);
    followFocus(step(), env);
    vi.advanceTimersByTime(FOCUS_TICK_MS * 3);
    expect(card.focused).toEqual([]);
    card.present.add("[edit]");
    vi.advanceTimersByTime(FOCUS_TICK_MS * 2);
    expect(card.focused).toEqual(["[edit]"]);
    vi.advanceTimersByTime(FOCUS_GIVE_UP_MS);
    expect(card.focused).toEqual(["[edit]"]);
  });

  it("prefers the first selector and falls to the next control", () => {
    const card = makeCard();
    const { env } = makeEnv(card);
    card.present.add(FIRST_CONTROL);
    followFocus(step(), env);
    vi.advanceTimersByTime(FOCUS_TICK_MS);
    expect(card.focused).toEqual([FIRST_CONTROL]);
  });

  it("waits while a sheet is open and does not move focus that is somewhere sensible", () => {
    const card = makeCard();
    const { env, state } = makeEnv(card);
    card.present.add("[edit]");
    state.dialog = true;
    followFocus(step(), env);
    vi.advanceTimersByTime(FOCUS_TICK_MS * 4);
    expect(card.focused).toEqual([]);
    state.dialog = false;
    state.lost = false;
    vi.advanceTimersByTime(FOCUS_TICK_MS * 4);
    expect(card.focused).toEqual([]);
    // The control that had it is gone: now it is lost, and the target gets it.
    state.lost = true;
    vi.advanceTimersByTime(FOCUS_TICK_MS);
    expect(card.focused).toEqual(["[edit]"]);
  });

  it("waits for the page to show the new state when the step says so", () => {
    const card = makeCard();
    const { env } = makeEnv(card);
    let shown = false;
    card.present.add("[edit]");
    followFocus({ ...step(), ready: () => shown }, env);
    vi.advanceTimersByTime(FOCUS_TICK_MS * 5);
    expect(card.focused).toEqual([]);
    shown = true;
    vi.advanceTimersByTime(FOCUS_TICK_MS);
    expect(card.focused).toEqual(["[edit]"]);
  });

  it("finds the card again when it is drawn somewhere else (not on the page for a moment)", () => {
    const card = makeCard();
    const { env, state } = makeEnv(card);
    card.present.add("[edit]");
    state.onCard = false;
    followFocus(step(), env);
    vi.advanceTimersByTime(FOCUS_TICK_MS * 3);
    expect(card.focused).toEqual([]);
    state.onCard = true;
    vi.advanceTimersByTime(FOCUS_TICK_MS);
    expect(card.focused).toEqual(["[edit]"]);
  });

  it("scrolls a card that is above or far below the screen into view first, and leaves one that is in view", () => {
    const above = makeCard();
    above.setTop(-349);
    above.present.add("[edit]");
    followFocus({ ...step(), scroll: true }, makeEnv(above).env);
    vi.advanceTimersByTime(FOCUS_TICK_MS);
    expect(above.scrolled).toEqual(["root"]);
    expect(above.focused).toEqual(["[edit]"]);

    const inView = makeCard();
    inView.setTop(120);
    inView.present.add("[edit]");
    followFocus({ ...step(), scroll: true }, makeEnv(inView).env);
    vi.advanceTimersByTime(FOCUS_TICK_MS);
    expect(inView.scrolled).toEqual([]);
    expect(inView.focused).toEqual(["[edit]"]);
  });

  it("gives up after a few seconds, taking the fallback when it exists", () => {
    const card = makeCard();
    const { env } = makeEnv(card);
    followFocus(step(), env);
    card.present.add("[heading]");
    vi.advanceTimersByTime(FOCUS_GIVE_UP_MS - FOCUS_TICK_MS);
    expect(card.focused).toEqual([]);
    vi.advanceTimersByTime(FOCUS_TICK_MS * 3);
    expect(card.focused).toEqual(["[heading]"]);
  });

  it("never moves focus when the owner has put it somewhere sensible for the whole time", () => {
    const card = makeCard();
    const { env, state } = makeEnv(card);
    state.lost = false;
    card.present.add("[edit]");
    card.present.add("[heading]");
    followFocus(step(), env);
    vi.advanceTimersByTime(FOCUS_GIVE_UP_MS * 2);
    expect(card.focused).toEqual([]);
  });

  it("a newer step cancels the one before it, and cancel stops it", () => {
    const card = makeCard();
    const { env } = makeEnv(card);
    const first = vi.fn(() => null);
    followFocus({ placeId: "p1", target: first }, env);
    card.present.add("[edit]");
    const stop = followFocus(step(), env);
    vi.advanceTimersByTime(FOCUS_TICK_MS * 2);
    expect(first).not.toHaveBeenCalled();
    expect(card.focused).toEqual(["[edit]"]);
    stop();
    vi.advanceTimersByTime(FOCUS_GIVE_UP_MS);
    expect(card.focused).toEqual(["[edit]"]);
  });
});
