import { describe, expect, it } from "vitest";
import {
  buildLabelUrl,
  charBudget,
  charLength,
  DEFAULT_GLYPH_WIDTH_RATIO,
  DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
  type FittedLabel,
  fitLabel,
  fitWithTail,
  foldLabelLine,
  LAYOUT_VERSION,
  PART_TEMPLATE,
  partLabel,
  resolveFields,
  selectTier,
  truncateText,
} from "@/lib/labels";
import { buildInlineJob, formatName, type PrinterProfile } from "./zpl";

/**
 * The labels of the demo data (docs/cli.md, `seed-demo`) must print exactly
 * the bytes they printed before a part's long name could flow on to the third
 * line: the owner has the stored formats on a real printer.
 */

/** The seven demo parts, as scripts/cli/seed-demo.ts creates them. */
const DEMO_PARTS = [
  { name: "Heat-set insert", spec: "M3×5×4", material: "Brass" },
  { name: "Heat-set insert", spec: "M2×3.5×4", material: "Brass" },
  { name: "Socket cap screw", spec: "M3×23", material: "Steel" },
  { name: "Button head screw", spec: "M3×12", material: "Steel" },
  { name: "Hex nut", spec: "M3", material: "Steel" },
  { name: "Disc magnet", spec: "6×3 mm", material: "N52" },
  { name: "Ball bearing", spec: "608-2RS", material: "Steel" },
] as const;

const qrPayload = buildLabelUrl("https://bindex.example.com", "7K2Q9X");

/** The fitting as it was before: every line cut to its own budget, a bag's quantity kept whole. */
function legacyFit(
  input: Parameters<typeof partLabel>[0],
  ratio: number,
): FittedLabel {
  const text = partLabel(input);
  const prepared = text.lines.map((line) => foldLabelLine(line));
  const tier = selectTier(
    PART_TEMPLATE.fields[0]?.sizes ?? [],
    charLength(prepared[0] ?? ""),
    ratio,
  ).tier;
  const tail = text.keepTail ? foldLabelLine(text.keepTail) : "";
  const lines: string[] = [];
  const truncated: boolean[] = [];
  resolveFields(PART_TEMPLATE, tier).forEach((field, index, all) => {
    const line = prepared[index] ?? "";
    const budget = charBudget(field, ratio);
    const cut =
      tail !== "" && index === all.length - 1 && line.endsWith(tail)
        ? fitWithTail(line.slice(0, -tail.length).trimEnd(), tail, budget)
        : truncateText(line, budget);
    lines.push(cut.text);
    truncated.push(cut.truncated);
  });
  return { tier, lines, truncated, qrPayload };
}

const printer = (dpmm: 8 | 12): PrinterProfile => ({
  name: "Workshop printer",
  dpmm,
  labelWidthMm: "35",
  labelHeightMm: "15",
  mediaTracking: "gap",
  darkness: null,
  speed: null,
  offsetX: 0,
  offsetY: 0,
  qrYNudge: 0,
  qrMagnification: null,
});

describe("the labels of the demo data", () => {
  const cases = DEMO_PARTS.flatMap((part) =>
    [null, 20].map((labelQty) => ({ ...part, labelQty })),
  );

  it.each(
    cases,
  )("$name $spec (quantity $labelQty) fits and prints as it did", (part) => {
    for (const ratio of [
      DEFAULT_GLYPH_WIDTH_RATIO,
      DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
    ]) {
      const now = fitLabel({
        template: PART_TEMPLATE,
        text: partLabel(part),
        qrPayload,
        options: { glyphWidthRatio: ratio },
      });
      const before = legacyFit(part, ratio);
      expect(now.tier).toBe(before.tier);
      expect(now.lines).toEqual(before.lines);
      expect(now.truncated).toEqual(before.truncated);
      expect(now.truncated.some(Boolean)).toBe(false);
      for (const dpmm of [8, 12] as const) {
        const job = (label: FittedLabel) =>
          buildInlineJob({
            template: PART_TEMPLATE,
            tier: label.tier,
            data: label,
            printer: printer(dpmm),
            copies: 1,
          });
        expect(job(now)).toBe(job(before));
      }
    }
  });

  it("prints these lines on a new printer, the first two with and without a bag's quantity", () => {
    const lines = (part: (typeof DEMO_PARTS)[number], labelQty?: number) =>
      fitLabel({
        template: PART_TEMPLATE,
        text: partLabel({ ...part, labelQty }),
        qrPayload,
      }).lines;
    expect(lines(DEMO_PARTS[0])).toEqual([
      "M3x5x4",
      "HEAT-SET INSERT",
      "BRASS",
    ]);
    expect(lines(DEMO_PARTS[0], 20)).toEqual([
      "M3x5x4",
      "HEAT-SET INSERT",
      "BRASS  20 PCS",
    ]);
    expect(lines(DEMO_PARTS[3])).toEqual([
      "M3x12",
      "BUTTON HEAD SCREW",
      "STEEL",
    ]);
    expect(lines(DEMO_PARTS[6], 20)).toEqual([
      "608-2RS",
      "BALL BEARING",
      "STEEL  20 PCS",
    ]);
  });

  it("keeps the stored formats the printer already holds: the layout version and names are untouched", () => {
    expect(LAYOUT_VERSION).toBe(1);
    expect(
      (["A", "B", "C"] as const).map((tier) => formatName(PART_TEMPLATE, tier)),
    ).toEqual(["BXP1A", "BXP1B", "BXP1C"]);
  });
});
