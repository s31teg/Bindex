import { describe, expect, it } from "vitest";
import { sheetClosedUnderneath } from "./sheet-closed";

describe("a Put away sheet the browser has closed before the app heard of it", () => {
  it("is closed when its dialog is no longer open", () => {
    expect(sheetClosedUnderneath({ open: false })).toBe(true);
  });

  it("is not closed while its dialog is open, or when there is no dialog to ask", () => {
    expect(sheetClosedUnderneath({ open: true })).toBe(false);
    expect(sheetClosedUnderneath(null)).toBe(false);
  });
});
