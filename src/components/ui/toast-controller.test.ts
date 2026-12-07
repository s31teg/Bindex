import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createToastController,
  toastDuration,
  toastRegion,
} from "./toast-controller";

describe("toastDuration", () => {
  it("is 5 s, 10 s with an action, and never for an error", () => {
    expect(toastDuration({ message: "x" })).toBe(5_000);
    expect(toastDuration({ message: "x", kind: "info" })).toBe(5_000);
    expect(
      toastDuration({ message: "x", action: { label: "Undo", onAction() {} } }),
    ).toBe(10_000);
    expect(toastDuration({ message: "x", kind: "error" })).toBeUndefined();
    expect(
      toastDuration({
        message: "x",
        kind: "error",
        action: { label: "Retry", onAction() {} },
      }),
    ).toBeUndefined();
  });

  it("gives the green done kind a success's life: 5 s, 10 s with an action", () => {
    expect(toastDuration({ message: "x", kind: "done" })).toBe(5_000);
    expect(
      toastDuration({
        message: "x",
        kind: "done",
        action: { label: "Undo", onAction() {} },
      }),
    ).toBe(10_000);
  });

  it("lets durationMs override every default", () => {
    expect(toastDuration({ message: "x", durationMs: 1_000 })).toBe(1_000);
    expect(
      toastDuration({ message: "x", kind: "error", durationMs: 3_000 }),
    ).toBe(3_000);
  });
});

describe("toastRegion", () => {
  it("announce false keeps the toast out of the live regions", () => {
    expect(toastRegion({})).toBe("status");
    expect(toastRegion({ kind: "info" })).toBe("status");
    expect(toastRegion({ kind: "error" })).toBe("alert");
    expect(toastRegion({ kind: "success", announce: false })).toBe("none");
    expect(toastRegion({ kind: "error", announce: false })).toBe("none");
    expect(toastRegion({ announce: true })).toBe("status");
  });

  it("the green done kind is a polite status, like a success", () => {
    expect(toastRegion({ kind: "done" })).toBe("status");
    expect(toastRegion({ kind: "done", announce: false })).toBe("none");
  });

  it("an unannounced toast still shows for 5 s", () => {
    expect(toastDuration({ message: "x", announce: false })).toBe(5_000);
  });
});

describe("toast controller timing", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("starts empty and notifies subscribers of every change", () => {
    const toasts = createToastController();
    const listener = vi.fn();
    toasts.subscribe(listener);
    expect(toasts.getSnapshot()).toBeNull();
    toasts.show({ message: "Removed 5. 41 left." });
    expect(toasts.getSnapshot()?.message).toBe("Removed 5. 41 left.");
    expect(listener).toHaveBeenCalledTimes(1);
    toasts.dismiss();
    expect(toasts.getSnapshot()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("removes a plain toast after 5 s, not before", () => {
    const toasts = createToastController();
    toasts.show({ message: "Saved." });
    vi.advanceTimersByTime(4_999);
    expect(toasts.getSnapshot()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(toasts.getSnapshot()).toBeNull();
  });

  it("keeps a toast with an action for 10 s", () => {
    const toasts = createToastController();
    toasts.show({
      message: "Removed 1. 131 left.",
      action: { label: "Undo", onAction() {} },
    });
    vi.advanceTimersByTime(9_999);
    expect(toasts.getSnapshot()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(toasts.getSnapshot()).toBeNull();
  });

  it("a done toast replaces the current one and restarts the clock, and ends after 10 s with Undo", () => {
    const toasts = createToastController();
    toasts.show({ message: "First" });
    vi.advanceTimersByTime(4_000);
    toasts.show({
      message: "Removed 3. 129 left.",
      kind: "done",
      action: { label: "Undo", onAction() {} },
    });
    expect(toasts.getSnapshot()?.kind).toBe("done");
    vi.advanceTimersByTime(9_999);
    expect(toasts.getSnapshot()?.kind).toBe("done");
    vi.advanceTimersByTime(1);
    expect(toasts.getSnapshot()).toBeNull();
  });

  it("never times out an error", () => {
    const toasts = createToastController();
    toasts.show({ message: "Printer offline. Not printed.", kind: "error" });
    vi.advanceTimersByTime(10 * 60_000);
    expect(toasts.getSnapshot()?.kind).toBe("error");
    toasts.dismiss();
    expect(toasts.getSnapshot()).toBeNull();
  });

  it("replaces the current toast and restarts the clock for the new one", () => {
    const toasts = createToastController();
    const first = toasts.show({ message: "First" });
    vi.advanceTimersByTime(4_000);
    const second = toasts.show({ message: "Second" });
    expect(second).toBeGreaterThan(first);
    expect(toasts.getSnapshot()?.message).toBe("Second");
    // The first toast's 5 s would end here; the second must survive it.
    vi.advanceTimersByTime(1_000);
    expect(toasts.getSnapshot()?.message).toBe("Second");
    vi.advanceTimersByTime(4_000);
    expect(toasts.getSnapshot()).toBeNull();
  });

  it("replacing a timed toast with an error stops the old clock", () => {
    const toasts = createToastController();
    toasts.show({ message: "Saved." });
    toasts.show({ message: "Offline.", kind: "error" });
    vi.advanceTimersByTime(60_000);
    expect(toasts.getSnapshot()?.message).toBe("Offline.");
  });

  it("a dismissed toast's timer cannot remove the next one", () => {
    const toasts = createToastController();
    toasts.show({ message: "A" });
    toasts.dismiss();
    toasts.show({ message: "B", kind: "error" });
    vi.advanceTimersByTime(60_000);
    expect(toasts.getSnapshot()?.message).toBe("B");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an action that shows its own toast keeps it (dismiss, then act)", () => {
    const toasts = createToastController();
    const id = toasts.show({
      message: "Removed 1.",
      action: {
        label: "Undo",
        onAction: () => toasts.show({ message: "Restored." }),
      },
    });
    toasts.act(id);
    expect(toasts.getSnapshot()?.message).toBe("Restored.");
  });

  it("the pop-up is gone before its action runs, and a second press runs nothing: the green pop-up's Undo cannot be pressed twice", () => {
    const toasts = createToastController();
    const seen: Array<string | null> = [];
    const onAction = vi.fn(() => {
      seen.push(toasts.getSnapshot()?.message ?? null);
    });
    const id = toasts.show({
      message: "Removed 3. 129 left.",
      kind: "done",
      action: { label: "Undo", onAction },
    });
    toasts.act(id);
    toasts.act(id);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([null]);
    expect(toasts.getSnapshot()).toBeNull();
  });

  it("a press on a pop-up that a newer one replaced runs nothing, and a toast with no action does nothing", () => {
    const toasts = createToastController();
    const onAction = vi.fn();
    const old = toasts.show({
      message: "Removed 3.",
      kind: "done",
      action: { label: "Undo", onAction },
    });
    const next = toasts.show({ message: "Removed 1.", kind: "done" });
    toasts.act(old);
    toasts.act(next);
    expect(onAction).not.toHaveBeenCalled();
    expect(toasts.getSnapshot()?.message).toBe("Removed 1.");
  });

  it("stops notifying an unsubscribed listener", () => {
    const toasts = createToastController();
    const listener = vi.fn();
    const off = toasts.subscribe(listener);
    off();
    toasts.show({ message: "x" });
    expect(listener).not.toHaveBeenCalled();
  });

  it("takes custom timers, so the clock can be driven by hand", () => {
    const calls: number[] = [];
    let fire: (() => void) | undefined;
    const toasts = createToastController({
      set: (callback, ms) => {
        calls.push(ms);
        fire = callback;
        return 1;
      },
      clear: () => {},
    });
    toasts.show({ message: "x" });
    expect(calls).toEqual([5_000]);
    fire?.();
    expect(toasts.getSnapshot()).toBeNull();
  });
});
