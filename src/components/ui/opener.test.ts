import { describe, expect, it } from "vitest";
import { PRESS_WINDOW_MS, pickOpener } from "./opener";

type El = { name: string; isConnected: boolean };
const el = (name: string, isConnected = true): El => ({ name, isConnected });
const body = el("body");
const main = el("main");
// The page and the container Safari focuses instead of a pressed button are not controls.
const isControl = (e: El) => e !== body && e !== main;

describe("pickOpener", () => {
  it("the focused control is the opener (Chrome focuses what is pressed)", () => {
    const button = el("button");
    expect(
      pickOpener({
        active: button,
        isControl,
        pressed: { element: el("other"), at: 0 },
        now: 10,
      }),
    ).toBe(button);
  });

  it("with focus on the body (Safari does not focus a pressed button), the control just pressed", () => {
    const button = el("button");
    expect(
      pickOpener({
        active: body,
        isControl,
        pressed: { element: button, at: 100 },
        now: 180,
      }),
    ).toBe(button);
    expect(
      pickOpener({
        active: null,
        isControl,
        pressed: { element: button, at: 100 },
        now: 180,
      }),
    ).toBe(button);
  });

  it("a press longer ago than the window is not what opened it", () => {
    const button = el("button");
    expect(
      pickOpener({
        active: body,
        isControl,
        pressed: { element: button, at: 0 },
        now: PRESS_WINDOW_MS + 1,
      }),
    ).toBe(body);
    expect(
      pickOpener({
        active: body,
        isControl,
        pressed: { element: button, at: 0 },
        now: PRESS_WINDOW_MS,
      }),
    ).toBe(button);
  });

  it("a control that is gone from the page cannot be returned to", () => {
    expect(
      pickOpener({
        active: body,
        isControl,
        pressed: { element: el("gone", false), at: 0 },
        now: 5,
      }),
    ).toBe(body);
  });

  it("with focus on the container the browser focused instead of the pressed button (WebKit: the main landmark), the control just pressed", () => {
    const button = el("button");
    expect(
      pickOpener({
        active: main,
        isControl,
        pressed: { element: button, at: 100 },
        now: 150,
      }),
    ).toBe(button);
    // Nothing pressed lately: whatever has the focus.
    expect(
      pickOpener({ active: main, isControl, pressed: null, now: 150 }),
    ).toBe(main);
  });

  it("no press and no focus: nothing", () => {
    expect(
      pickOpener({ active: null, isControl, pressed: null, now: 5 }),
    ).toBeNull();
  });
});
