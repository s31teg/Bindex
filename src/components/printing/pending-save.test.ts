import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PendingSave } from "./pending-save";

describe("PendingSave", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("saves the last value after the quiet moment", () => {
    const save = vi.fn();
    const pending = new PendingSave<number>();
    pending.schedule(2, 700, save);
    vi.advanceTimersByTime(300);
    pending.schedule(20, 700, save);
    vi.advanceTimersByTime(699);
    expect(save).not.toHaveBeenCalled();
    expect(pending.waiting).toBe(true);
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledExactlyOnceWith(20);
    expect(pending.waiting).toBe(false);
  });

  it("take() hands over the waiting value and the timer never saves it again", () => {
    const save = vi.fn();
    const pending = new PendingSave<number>();
    pending.schedule(20, 700, save);
    expect(pending.take()).toBe(20);
    vi.advanceTimersByTime(5000);
    expect(save).not.toHaveBeenCalled();
    expect(pending.take()).toBeNull();
  });

  it("cancel drops the value", () => {
    const save = vi.fn();
    const pending = new PendingSave<number>();
    pending.schedule(20, 700, save);
    pending.cancel();
    vi.advanceTimersByTime(5000);
    expect(save).not.toHaveBeenCalled();
    expect(pending.waiting).toBe(false);
  });
});
