import { describe, expect, it, vi } from "vitest";
import { createUpdateScreens } from "./update-screens";

describe("the update screens on the page", () => {
  it("counts the screens that came and not yet went, and tells listeners", () => {
    const screens = createUpdateScreens();
    const listener = vi.fn();
    screens.subscribe(listener);
    expect(screens.count()).toBe(0);
    const gone = screens.add();
    expect(screens.count()).toBe(1);
    expect(listener).toHaveBeenCalledTimes(1);
    gone();
    expect(screens.count()).toBe(0);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("counts a screen going twice only once", () => {
    const screens = createUpdateScreens();
    const first = screens.add();
    screens.add();
    first();
    first();
    expect(screens.count()).toBe(1);
  });

  it("stops telling a listener that unsubscribed", () => {
    const screens = createUpdateScreens();
    const listener = vi.fn();
    const stop = screens.subscribe(listener);
    stop();
    screens.add();
    expect(listener).not.toHaveBeenCalled();
  });
});
