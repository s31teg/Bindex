import { type LabelText, partLabel } from "./data";
import {
  DEFAULT_GLYPH_WIDTH_RATIO,
  DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
  type LabelTemplate,
  PART_TEMPLATE,
  resolveFields,
  type TextSize,
  type TierLetter,
} from "./templates";
import {
  charLength,
  ELLIPSIS,
  foldLabelLine,
  truncateText,
  wrapLines,
} from "./text";

export interface FitOptions {
  /**
   * Fold text to ASCII before fitting (default true). The printer font's
   * glyph coverage is unverified; turn it off only after a glyph test label
   * printed cleanly.
   */
  asciiFold?: boolean;
  /**
   * Average glyph advance over ^A0N width. The template's character budgets
   * assume 0.60 and are scaled for a better calibrated printer.
   */
  glyphWidthRatio?: number;
}

/** A label ready to render or print: one tier, fitted lines and the QR payload. */
export interface FittedLabel {
  tier: TierLetter;
  /** One line per text field (FN2, FN3, FN4), folded and truncated. May be "". */
  lines: readonly string[];
  /** True for each line that was cut with "..". */
  truncated: readonly boolean[];
  /**
   * True for each line that had text but printed as nothing: every character
   * was dropped by the ASCII fold (a name in Arabic, Chinese, ...).
   */
  unprintable?: readonly boolean[];
  qrPayload: string;
}

/** Characters that fit a size, given the glyph ratio (the spec's budget at 0.60). */
export function charBudget(
  size: Pick<TextSize, "maxChars">,
  glyphWidthRatio: number = DEFAULT_GLYPH_WIDTH_RATIO,
): number {
  if (glyphWidthRatio <= 0) {
    throw new RangeError(`Invalid glyph width ratio ${glyphWidthRatio}`);
  }
  return Math.max(
    1,
    Math.floor(
      (size.maxChars * DEFAULT_GLYPH_WIDTH_RATIO) / glyphWidthRatio + 1e-9,
    ),
  );
}

/**
 * How many characters the part label's name line holds (the second line of
 * the part template) on a printer with this glyph ratio; a new printer's by
 * default. A name that is to print whole on one line must not be longer.
 */
export function partNameBudget(
  glyphWidthRatio: number = DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
): number {
  const field = PART_TEMPLATE.fields[1];
  const size = field?.sizes[0];
  if (!size) throw new RangeError("The part template has no name line");
  return charBudget(size, glyphWidthRatio);
}

/**
 * Whether a part's name prints whole on the label, on a printer with this
 * glyph ratio (a new printer's by default): asked of the label code itself,
 * so the answer is what a printed label would show.
 *
 * With a size, the name has the second line, and the third as well when that
 * line has nothing else to say (no material). Without a size the name is the
 * first line and holds only what that line holds. A material takes the third
 * line, so the name then has the second alone. A bag's quantity is not
 * known when a name is made and is left out.
 */
export function partNameFits(
  name: string,
  known: { hasSpec: boolean; hasMaterial: boolean },
  glyphWidthRatio: number = DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
): boolean {
  if (name.trim() === "") return false;
  const label = fitLabel({
    template: PART_TEMPLATE,
    // Stand-ins for the size and the material: only the name is under test.
    text: partLabel({
      name,
      spec: known.hasSpec ? "M3" : null,
      material: known.hasMaterial ? "Brass" : null,
    }),
    qrPayload: "",
    options: { glyphWidthRatio },
  });
  return (
    !label.truncated.some(Boolean) && !(label.unprintable ?? []).some(Boolean)
  );
}

/**
 * The first (largest) tier whose budget holds the text; the smallest tier when
 * none does (the text is then truncated to it).
 */
export function selectTier(
  sizes: readonly TextSize[],
  length: number,
  glyphWidthRatio: number = DEFAULT_GLYPH_WIDTH_RATIO,
): TextSize {
  const last = sizes[sizes.length - 1];
  if (!last) throw new RangeError("A field needs at least one size");
  return (
    sizes.find((size) => length <= charBudget(size, glyphWidthRatio)) ?? last
  );
}

/** The fewest characters of a shortened lead worth printing before its "..". */
const MIN_LEAD_CHARS = 2;

/**
 * Fits a line whose tail must stay whole ("BRASS  20 PCS": the quantity is
 * what a bag label is for). The lead gives way in steps: the double space
 * closes up, then the lead is cut with "..", then it is left out. The tail is
 * cut only when it does not fit on its own.
 */
export function fitWithTail(
  lead: string,
  tail: string,
  budget: number,
): { text: string; truncated: boolean } {
  if (!lead) return truncateText(tail, budget);
  for (const gap of ["  ", " "]) {
    const whole = `${lead}${gap}${tail}`;
    if (charLength(whole) <= budget) return { text: whole, truncated: false };
  }
  const tailLength = charLength(tail);
  const room = budget - tailLength - 1;
  if (room >= MIN_LEAD_CHARS + ELLIPSIS.length) {
    return {
      text: `${truncateText(lead, room).text} ${tail}`,
      truncated: true,
    };
  }
  if (tailLength <= budget) return { text: tail, truncated: true };
  return truncateText(`${lead} ${tail}`, budget);
}

/**
 * Fits label text to a template: folds to ASCII (unless switched off), picks
 * the hero line's tier, and truncates every line to its budget with "..".
 * The tier is chosen on the folded text, which can be longer ("Ø" becomes "dia").
 * A last line with a tail to keep (a bag quantity) is shortened before the tail.
 */
export function fitLabel(input: {
  template: LabelTemplate;
  text: LabelText;
  qrPayload: string;
  options?: FitOptions;
}): FittedLabel {
  const { template, text, qrPayload } = input;
  const fold = input.options?.asciiFold ?? true;
  const ratio = input.options?.glyphWidthRatio ?? DEFAULT_GLYPH_WIDTH_RATIO;
  if (text.lines.length !== template.fields.length) {
    throw new RangeError(
      `The ${template.kind} template has ${template.fields.length} text fields, got ${text.lines.length}`,
    );
  }
  const prepared = text.lines.map((line) =>
    fold ? foldLabelLine(line) : line,
  );

  const hero = template.fields[0];
  const tier = hero
    ? selectTier(hero.sizes, charLength(prepared[0] ?? ""), ratio).tier
    : "A";

  const fields = resolveFields(template, tier);

  // A part's name that is too long for its line flows on to the third line
  // when that line has nothing else to say (no material, no quantity), as a
  // tool's name does. A name that fits, or a third line in use, is left alone.
  const [nameField, thirdField] = [fields[1], fields[2]];
  const name = prepared[1] ?? "";
  if (
    template.kind === "part" &&
    nameField &&
    thirdField &&
    (prepared[2] ?? "") === "" &&
    charLength(name) > charBudget(nameField, ratio)
  ) {
    const [first = "", rest = ""] = wrapLines(name, [
      charBudget(nameField, ratio),
      charBudget(thirdField, ratio),
    ]);
    prepared[1] = first;
    prepared[2] = rest;
  }
  const tail = text.keepTail
    ? fold
      ? foldLabelLine(text.keepTail)
      : text.keepTail
    : "";
  const lines: string[] = [];
  const truncated: boolean[] = [];
  const unprintable: boolean[] = [];
  fields.forEach((field, index) => {
    const line = prepared[index] ?? "";
    const budget = charBudget(field, ratio);
    const keepsTail =
      tail !== "" && index === fields.length - 1 && line.endsWith(tail);
    const cut = keepsTail
      ? fitWithTail(line.slice(0, -tail.length).trimEnd(), tail, budget)
      : truncateText(line, budget);
    lines.push(cut.text);
    truncated.push(cut.truncated);
    unprintable.push(
      cut.text.trim() === "" && (text.lines[index] ?? "").trim() !== "",
    );
  });
  return { tier, lines, truncated, unprintable, qrPayload };
}

/**
 * What the owner should hear about a fitted label: lines cut short, and lines
 * that would print as nothing because ASCII folding dropped every character.
 */
export function fitWarnings(label: FittedLabel): string[] {
  const warnings: string[] = [];
  label.lines.forEach((line, index) => {
    if (label.truncated[index]) {
      warnings.push(
        `Line ${index + 1} is too long and was shortened to "${line}".`,
      );
    }
    if (label.unprintable?.[index]) {
      warnings.push(
        `Line ${index + 1} has no printable characters with ASCII folding on, so it prints blank. In the printer settings, press “Print character test”; if × ° Ø came out right, turn on “This printer prints × ° Ø correctly”.`,
      );
    }
  });
  return warnings;
}
