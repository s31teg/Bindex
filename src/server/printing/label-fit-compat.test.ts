import { describe, expect, it } from "vitest";
import {
  buildLabelUrl,
  charBudget,
  charLength,
  type FittedLabel,
  fitLabel,
  fitWarnings,
  fitWithTail,
  foldLabelLine,
  PART_TEMPLATE,
  partLabel,
  renderLabelSvg,
  resolveFields,
  selectTier,
  tidy,
  truncateText,
} from "@/lib/labels";
import { buildInlineJob, buildRecallJob, type PrinterProfile } from "./zpl";

/**
 * Compares the label fitting with a reconstruction of it, over 5,760
 * combinations of name, size, material, quantity, glyph ratio and resolution.
 * The reconstruction is `legacyFit` below, written for this test: the fitting
 * as it was before a part's name could flow on to the third line, every line
 * cut to its own budget and a bag's quantity kept whole. It is not code taken
 * from a commit: the first commit's `fitLabel` already lets the name flow on,
 * so there is no commit to compare with. It uses today's helpers
 * (`selectTier`, `truncateText`, `fitWithTail`), so it shows what the flow-on
 * changed and nothing else.
 *
 * The owner has stored formats on a real printer: a label that fitted before
 * the name could flow on to the third line must print the same bytes now, and
 * a name that flowed must lose nothing silently. Kept so it stays true.
 */

const qrPayload = buildLabelUrl("https://bindex.example.com", "7K2Q9X");

/** The fitting as it was: every line cut to its own budget, a bag's quantity kept whole. */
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

const WORDS = [
  "A",
  "NUT",
  "HEX",
  "BOLT",
  "SCREW",
  "WASHER",
  "INSERT",
  "MACHINE",
  "BHCS",
  "STAINLESS",
  "COUNTERSUNK",
  "THREADED",
  "O-RING",
  "Ø5",
  "M3×5",
  "ÄÖÜ",
  "POLYTETRAFLUOROETHYLENE",
];

/** A fixed pseudo-random sequence, so the names are the same on every run. */
function names(): { name: string; length: number; style: number }[] {
  let seed = 7;
  const random = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const pick = () => WORDS[random(WORDS.length)] ?? "A";
  const out: { name: string; length: number; style: number }[] = [];
  for (let length = 1; length <= 40; length++) {
    for (let style = 0; style < 4; style++) {
      let name: string;
      if (style === 0) {
        name = "X".repeat(length);
      } else {
        let text = "";
        for (let guard = 0; charLength(text) < length && guard < 100; guard++) {
          text = text ? `${text} ${pick()}` : pick();
        }
        name = Array.from(text).slice(0, length).join("").trimEnd() || "X";
      }
      out.push({ name, length, style });
    }
  }
  return out;
}

const fieldTexts = (text: string) =>
  [...text.matchAll(/\^FD([^^]*)\^FS/g)].map((match) => match[1] ?? "");

const unescapeZpl = (text: string) =>
  text.replace(/_([0-9A-F]{2})/g, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );

const unescapeXml = (text: string) =>
  text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");

describe("the part label's fitting against the first commit's", () => {
  it("prints a label that fitted before byte for byte as before, and loses nothing silently from one that flows", () => {
    const problems: string[] = [];
    let compared = 0;
    let flowed = 0;
    for (const { name } of names()) {
      for (const spec of ["M4×10", null, "M3×5×4×10×12"]) {
        for (const material of [null, "Brass", "Stainless steel"]) {
          for (const labelQty of [null, 10]) {
            for (const ratio of [0.56, 0.6]) {
              const input = { name, spec, material, labelQty };
              const now = fitLabel({
                template: PART_TEMPLATE,
                text: partLabel(input),
                qrPayload,
                options: { glyphWidthRatio: ratio },
              });
              const before = legacyFit(input, ratio);
              compared++;
              const fittedBefore = !before.truncated.some(Boolean);
              for (const dpmm of [8, 12] as const) {
                const job = (label: FittedLabel) =>
                  buildInlineJob({
                    template: PART_TEMPLATE,
                    tier: label.tier,
                    data: label,
                    printer: printer(dpmm),
                    copies: 1,
                  });
                const recall = (label: FittedLabel) =>
                  buildRecallJob({
                    template: PART_TEMPLATE,
                    tier: label.tier,
                    data: label,
                    printer: printer(dpmm),
                    copies: 1,
                  });
                const where = `${JSON.stringify(input)} ratio ${ratio} dpmm ${dpmm}`;
                if (
                  fittedBefore &&
                  (job(now) !== job(before) || recall(now) !== recall(before))
                ) {
                  problems.push(`a fitted label changed: ${where}`);
                }
                if (
                  !fittedBefore &&
                  !before.truncated[1] &&
                  job(now) !== job(before)
                ) {
                  problems.push(`a name that fitted changed: ${where}`);
                }
                // The preview shows what the printer is given.
                const svg = renderLabelSvg(PART_TEMPLATE, now, {
                  dpmm,
                  glyphWidthRatio: ratio,
                });
                const shown = [
                  ...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g),
                ].map((match) => unescapeXml(match[1] ?? ""));
                const sent = fieldTexts(job(now)).slice(1).map(unescapeZpl);
                if (JSON.stringify(shown) !== JSON.stringify(sent)) {
                  problems.push(`the preview differs from the job: ${where}`);
                }
              }
              // A name that flows on to the third line keeps every character, or says it was cut.
              if (spec && partLabel(input).lines[2] === "") {
                if (now.lines.join("") !== before.lines.join("")) flowed++;
                const want = tidy(foldLabelLine(name));
                const got = [now.lines[1], now.lines[2]]
                  .filter(Boolean)
                  .join(" ");
                if (got !== want && !now.truncated[1] && !now.truncated[2]) {
                  problems.push(
                    `silent loss: ${JSON.stringify(input)} ratio ${ratio}`,
                  );
                }
                if (got !== want && fitWarnings(now).length === 0) {
                  problems.push(
                    `no warning: ${JSON.stringify(input)} ratio ${ratio}`,
                  );
                }
                if (
                  now.truncated.some(Boolean) &&
                  !before.truncated.some(Boolean)
                ) {
                  problems.push(`a new truncation: ${JSON.stringify(input)}`);
                }
              }
            }
          }
        }
      }
    }
    expect(compared).toBe(5760);
    // Some names do flow on to the third line now; the comparison is not vacuous.
    expect(flowed).toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });
});
