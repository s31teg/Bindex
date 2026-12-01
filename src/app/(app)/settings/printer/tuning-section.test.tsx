import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PrinterView } from "@/components/printing/types";
import { TuningSection } from "./tuning-section";

vi.mock("./actions", () => ({
  saveTuningAction: async () => ({ ok: false }),
}));

const printer = {
  id: "p1",
  name: "Workshop Zebra",
  offsetX: 0,
  offsetY: 0,
  qrYNudge: 0,
  qrMagnification: 3,
  glyphWidthRatio: 0.56,
  asciiFold: true,
} as unknown as PrinterView;

const LINE =
  "The offsets move 35 × 15 mm labels only. A 50 × 40 mm label is sent without them.";
const INTRO =
  "Measured in printer dots. Print a test label, then move everything in small steps until it sits inside the label.";

describe("the Fine tuning card", () => {
  it("is as it was with the second size off, byte for byte", () => {
    const off = renderToStaticMarkup(<TuningSection printer={printer} />);
    expect(
      renderToStaticMarkup(
        <TuningSection printer={printer} largeLabels={false} />,
      ),
    ).toBe(off);
    expect(off).not.toContain("35 × 15 mm labels only");
    expect(off).toContain(INTRO);
  });

  it("gains one small muted line under its introduction while the second size is on", () => {
    const off = renderToStaticMarkup(<TuningSection printer={printer} />);
    const on = renderToStaticMarkup(
      <TuningSection printer={printer} largeLabels />,
    );
    const line = `<p class="type-small text-muted">${LINE}</p>`;
    expect(on).toContain(line);
    expect(on.indexOf(line)).toBeGreaterThan(
      on.indexOf("sits inside the label."),
    );
    expect(on.indexOf(line)).toBeLessThan(on.indexOf("X offset (dots)"));
    // Removing the line gives the card as it is with the setting off.
    expect(on.replace(line, "")).toBe(off);
  });
});
