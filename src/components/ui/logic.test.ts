import { describe, expect, it, vi } from "vitest";
import { choiceKind } from "./choice-group";
import { COPIED_MS, copyAnnouncement, copyText } from "./code-block-logic";
import { isBackdropClick, restoreFocus } from "./modal-logic";
import { flipToggle } from "./toggle";

describe("flipToggle", () => {
  it("an uncontrolled switch remembers the new state and reports it", () => {
    const remember = vi.fn();
    const report = vi.fn();
    expect(flipToggle(false, false, remember, report)).toBe(true);
    expect(remember).toHaveBeenCalledWith(true);
    expect(report).toHaveBeenCalledWith(true);
    expect(flipToggle(true, false, remember, report)).toBe(false);
    expect(remember).toHaveBeenLastCalledWith(false);
  });

  it("a controlled switch only reports; its owner passes the value back", () => {
    const remember = vi.fn();
    const report = vi.fn();
    flipToggle(true, true, remember, report);
    expect(remember).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith(false);
  });

  it("works with no listener", () => {
    expect(flipToggle(false, false, () => {})).toBe(true);
  });
});

describe("choiceKind", () => {
  it("an href makes a link, onChange a button, neither a static span", () => {
    expect(choiceKind({ href: "/a" }, false)).toBe("link");
    expect(choiceKind({ href: "/a" }, true)).toBe("link");
    expect(choiceKind({}, true)).toBe("button");
    expect(choiceKind({}, false)).toBe("static");
  });
});

describe("copyText", () => {
  it("resolves true when the clipboard accepts the text", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    await expect(copyText(write, "claude mcp add")).resolves.toBe(true);
    expect(write).toHaveBeenCalledWith("claude mcp add");
  });

  it("resolves false, without throwing, when the clipboard refuses", async () => {
    const write = vi.fn().mockRejectedValue(new Error("denied"));
    await expect(copyText(write, "x")).resolves.toBe(false);
  });

  it("announces only a successful copy, and shows 'Copied' for 2 s", () => {
    expect(copyAnnouncement(true)).toBe("Copied to clipboard");
    expect(copyAnnouncement(false)).toBe("");
    expect(COPIED_MS).toBe(2000);
  });
});

describe("modal rules", () => {
  it("closes on a click on the dialog itself, not on its content", () => {
    const dialog = {};
    expect(isBackdropClick(dialog, dialog, true)).toBe(true);
    expect(isBackdropClick({}, dialog, true)).toBe(false);
  });

  it("never closes on the backdrop when that is switched off", () => {
    const dialog = {};
    expect(isBackdropClick(dialog, dialog, false)).toBe(false);
  });

  it("returns focus to the opener if it is still on the page", () => {
    const focus = vi.fn();
    expect(restoreFocus({ isConnected: true, focus })).toBe(true);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("does not focus an opener that has left the page, or none", () => {
    const focus = vi.fn();
    expect(restoreFocus({ isConnected: false, focus })).toBe(false);
    expect(restoreFocus(null)).toBe(false);
    expect(focus).not.toHaveBeenCalled();
  });
});
