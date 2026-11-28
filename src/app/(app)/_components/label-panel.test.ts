import { describe, expect, it } from "vitest";
import { DEFAULT_PRINTER_GLYPH_WIDTH_RATIO } from "@/lib/labels";
import { previewGlyphRatio } from "./label-panel";

describe("previewGlyphRatio", () => {
  it("is the default printer's ratio, as a number", () => {
    // The database returns numeric columns as strings.
    expect(previewGlyphRatio({ glyphWidthRatio: "0.900" })).toBe(0.9);
    expect(previewGlyphRatio({ glyphWidthRatio: 0.5 })).toBe(0.5);
  });

  it("is a new printer's default when there is no printer", () => {
    expect(previewGlyphRatio(null)).toBe(DEFAULT_PRINTER_GLYPH_WIDTH_RATIO);
  });
});
