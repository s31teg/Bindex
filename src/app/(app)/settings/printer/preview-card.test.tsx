import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PrinterView } from "@/components/printing/types";
import {
  buildLabelUrl,
  fitLabel,
  PART_TEMPLATE,
  partLabel,
  renderLabelSvg,
} from "@/lib/labels";
import { PreviewCard } from "./preview-card";

const printer = (o: Partial<PrinterView> = {}): PrinterView => ({
  id: "p1",
  name: "ZD420d",
  host: "192.0.2.10",
  port: 9100,
  dpmm: 8,
  labelWidthMm: 35,
  labelHeightMm: 15,
  mediaTracking: "gap",
  darkness: null,
  speed: null,
  offsetX: 0,
  offsetY: 0,
  qrYNudge: 0,
  qrMagnification: 3,
  glyphWidthRatio: 0.5,
  asciiFold: true,
  useStoredFormats: false,
  isDefault: true,
  info: null,
  state: {
    kind: "ready",
    title: "Ready",
    lines: [],
    warnings: [],
    checkedAt: null,
    renderedAt: "2026-11-27T14:00:00Z",
  },
  ...o,
});

function drawing(html: string): string {
  const match = /src="data:image\/svg\+xml;charset=utf-8,([^"]+)"/.exec(html);
  return decodeURIComponent(
    (match?.[1] ?? "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&"),
  );
}

describe("PreviewCard", () => {
  it("draws the label with the printer's glyph width ratio, the one it was fitted with", () => {
    const ratio = 0.5;
    const html = renderToStaticMarkup(
      <PreviewCard
        printer={printer({ glyphWidthRatio: ratio })}
        baseUrl="https://bindex.example.com"
      />,
    );
    const fitted = fitLabel({
      template: PART_TEMPLATE,
      text: partLabel({
        spec: "M3×5×4",
        name: "Heat-set insert",
        material: "Brass",
      }),
      qrPayload: buildLabelUrl("https://bindex.example.com", "7K2Q9X"),
      options: { asciiFold: true, glyphWidthRatio: ratio },
    });
    const expected = renderLabelSvg(PART_TEMPLATE, fitted, {
      dpmm: 8,
      glyphWidthRatio: ratio,
    });
    const drawn = drawing(html);
    expect(drawn).toBe(expected);
    // Not the 0.6 default drawing of the same fitted label.
    expect(drawn).not.toBe(renderLabelSvg(PART_TEMPLATE, fitted, { dpmm: 8 }));
  });
});
