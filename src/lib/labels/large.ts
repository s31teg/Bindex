/**
 * The 50 x 40 mm label.
 *
 * One geometry for every kind, in printer dots at 8 dots/mm (400 x 320): a
 * full-width band at the top (the hero line and line 2), the QR bottom-left,
 * three column lines to its right, the short code at the bottom of the column,
 * the mark bottom-right. The hero is always the thing's name.
 */
import { charBudget, type FittedLabel, fitWithTail } from "./fit";
import {
  DEFAULT_GLYPH_WIDTH_RATIO,
  type LabelTemplate,
  type LargeSpec,
  type TemplateKind,
  type TextSize,
  type TierLetter,
} from "./templates";
import {
  charLength,
  foldLabelLine,
  tidy,
  truncateText,
  upperCase,
  wrapLines,
  wrapTwoLines,
} from "./text";

export const LARGE_LAYOUT_VERSION = 1;

export const LARGE_SPEC: LargeSpec = {
  formatStem: "BXW",
  layoutVersion: LARGE_LAYOUT_VERSION,
  at12: { magnification: 9, markDots: 48, markUnit: 6 },
};

const one = (y: number, h: number, w: number, maxChars: number) =>
  [{ tier: "A" as TierLetter, y, h, w, maxChars }] as readonly TextSize[];

const HERO: readonly TextSize[] = [
  { tier: "A", y: 12, h: 72, w: 56, maxChars: 10 },
  { tier: "B", y: 12, h: 72, w: 40, maxChars: 15 },
  { tier: "C", y: 20, h: 56, w: 30, maxChars: 20 },
];

function largeTemplateFor(kind: TemplateKind): LabelTemplate {
  return {
    large: LARGE_SPEC,
    kind,
    code: kind === "part" ? "P" : kind === "place" ? "L" : "T",
    dpmm: 8,
    width: 400,
    height: 320,
    safeMargin: 16,
    qr: {
      x: 24,
      y: 146,
      version: 2,
      modules: 25,
      magnification: 6,
      sizeDots: 150,
      quietZoneModules: 4,
    },
    mark: { x: 352, y: 272, sizeDots: 32, dotsPerUnit: 4 },
    textColumn: { x: 198, right: 384, width: 186 },
    tiers: ["A", "B", "C"],
    fields: [
      { id: "hero", fn: 2, x: 16, example: "HEAT-SET INSERT", sizes: HERO },
      {
        id: "line2",
        fn: 3,
        x: 16,
        example: "M3×5×4",
        sizes: one(88, 32, 22, 27),
      },
      {
        id: "line3",
        fn: 4,
        x: 198,
        example: "BRASS",
        sizes: one(130, 32, 22, 14),
      },
      { id: "line4", fn: 5, x: 198, example: "", sizes: one(170, 32, 22, 14) },
      { id: "line5", fn: 6, x: 198, example: "", sizes: one(210, 32, 22, 14) },
      {
        id: "code",
        fn: 7,
        x: 198,
        example: "7K2Q9X",
        sizes: one(268, 28, 20, 12),
      },
    ],
  };
}

export const LARGE_TEMPLATES: Readonly<Record<TemplateKind, LabelTemplate>> = {
  part: largeTemplateFor("part"),
  place: largeTemplateFor("place"),
  tool: largeTemplateFor("tool"),
};

/** One fact after the hero. Each piece starts on a new line. */
export interface Piece {
  text: string;
  maxLines: number;
  /** A required piece is promised one line; an optional one only takes a line left over. */
  required: boolean;
  /** The end that must stay whole (a bag's quantity). */
  keepTail?: string;
  /** A place's ancestors, farthest first, for the path rule. */
  path?: readonly string[];
}

export interface LargeContent {
  kind: TemplateKind;
  /** Always the name. */
  hero: string;
  pieces: readonly Piece[];
  code: string;
}

const clean = (t: string | null | undefined) => upperCase(tidy(t ?? ""));

export function largePart(input: {
  spec?: string | null;
  name: string;
  material?: string | null;
  labelQty?: number | null;
  code: string;
}): LargeContent {
  const qty =
    input.labelQty && input.labelQty > 0
      ? `${Math.floor(input.labelQty)} PCS`
      : "";
  const material = clean(input.material);
  const third = material && qty ? `${material}  ${qty}` : material || qty;
  const pieces: Piece[] = [];
  if (clean(input.spec))
    pieces.push({ text: clean(input.spec), maxLines: 2, required: true });
  if (third)
    pieces.push({
      text: third,
      maxLines: 1,
      required: true,
      ...(qty ? { keepTail: qty } : {}),
    });
  return { kind: "part", hero: clean(input.name), pieces, code: input.code };
}

export function largePlace(input: {
  name: string;
  /** The place's notes; only the first line is used. */
  notes?: string | null;
  ancestors?: readonly string[];
  kindText?: string | null;
  code: string;
}): LargeContent {
  const name = clean(input.name);
  const description = clean((input.notes ?? "").split(/\r?\n/)[0]);
  const kind = clean(input.kindText);
  const ancestors = (input.ancestors ?? []).map(clean).filter(Boolean);
  const pieces: Piece[] = [];
  if (description)
    pieces.push({ text: description, maxLines: 3, required: true });
  if (ancestors.length > 0)
    pieces.push({
      text: ancestors.join(" / "),
      path: ancestors,
      maxLines: 3,
      required: true,
    });
  if (kind && name !== kind && !name.startsWith(`${kind} `))
    pieces.push({ text: kind, maxLines: 1, required: false });
  return { kind: "place", hero: name, pieces, code: input.code };
}

export function largeTool(input: {
  name: string;
  spec?: string | null;
  brand?: string | null;
  category?: string | null;
  code: string;
}): LargeContent {
  const seen = new Set<string>();
  const pieces: Piece[] = [];
  for (const [value, required, maxLines] of [
    [input.spec, true, 2],
    [input.brand, false, 1],
    [input.category, false, 1],
  ] as const) {
    const c = clean(value);
    if (!c || seen.has(c)) continue;
    seen.add(c);
    pieces.push({ text: c, maxLines, required });
  }
  return { kind: "tool", hero: clean(input.name), pieces, code: input.code };
}

/**
 * Lays a path over lines whole: breaks between places (after " /"), and
 * inside a place only at a space when that place is longer than a line.
 * Returns null when it does not fit the lines whole.
 */
export function layPath(
  segments: readonly string[],
  budgets: readonly number[],
): string[] | null {
  const lines: string[] = [];
  let current = "";
  const room = () => budgets[lines.length] ?? 0;
  for (const [i, seg] of segments.entries()) {
    const piece = i === segments.length - 1 ? seg : `${seg} /`;
    const joined = current ? `${current} ${piece}` : piece;
    if (charLength(joined) <= room()) {
      current = joined;
      continue;
    }
    if (current) {
      lines.push(current);
      current = "";
    }
    if (charLength(piece) <= room()) {
      current = piece;
      continue;
    }
    // A place longer than a line: its own words over the next lines.
    for (const word of piece.split(" ")) {
      const next = current ? `${current} ${word}` : word;
      if (charLength(next) <= room()) {
        current = next;
        continue;
      }
      if (!current) return null; // a word longer than a line
      lines.push(current);
      current = word;
      if (charLength(current) > room()) return null;
    }
  }
  if (current) lines.push(current);
  return lines.length <= budgets.length ? lines : null;
}

/** How many lines a piece needs to print whole over these budgets (at most budgets.length + 1). */
function linesNeeded(piece: Piece, budgets: readonly number[]): number {
  for (let n = 1; n <= budgets.length; n += 1) {
    const b = budgets.slice(0, n);
    if (piece.path) {
      if (layPath(piece.path, b)) return n;
      continue;
    }
    const lines = n === 1 ? [piece.text] : wrapLines(piece.text, b);
    if (lines.every((l, i) => charLength(l) <= (b[i] ?? 0))) return n;
  }
  return budgets.length + 1;
}

/** The piece over exactly these lines: whole when it fits, else cut with "..". */
function layPiece(
  piece: Piece,
  budgets: readonly number[],
): { text: string; truncated: boolean }[] {
  if (piece.path) {
    // The nearest parents that lay out whole; else the nearest alone, cut.
    for (let from = 0; from < piece.path.length; from += 1) {
      const lines = layPath(piece.path.slice(from), budgets);
      if (lines) return lines.map((text) => ({ text, truncated: false }));
    }
    const nearest = piece.path[piece.path.length - 1] ?? "";
    const lines =
      budgets.length === 1 ? [nearest] : wrapLines(nearest, budgets);
    return lines
      .filter((l) => l !== "")
      .map((l, i) => truncateText(l, budgets[i] ?? 1));
  }
  const lines =
    budgets.length === 1 ? [piece.text] : wrapLines(piece.text, budgets);
  const used = lines.filter((l) => l !== "");
  return used.map((line, i) => {
    const budget = budgets[i] ?? 1;
    const tail = piece.keepTail;
    if (tail && i === used.length - 1 && line.endsWith(tail)) {
      return fitWithTail(line.slice(0, -tail.length).trimEnd(), tail, budget);
    }
    return truncateText(line, budget);
  });
}

/**
 * Fits large-label content.
 *
 * Hero: the largest tier whose budget holds the whole name. Otherwise the
 * name wraps: the hero takes the largest tier whose first line holds at least
 * half the name's characters (and fits that tier), else tier C, and the rest
 * of the name becomes the first piece.
 *
 * Pieces fill line 2 and then the column lines, in order, each on new lines:
 * a piece takes the lines it needs, up to its maximum, leaving one line for
 * every required piece after it; an optional piece takes a line only when one
 * is left over after every later required piece has its line.
 */
export function fitLargeLabel(input: {
  template: LabelTemplate;
  content: LargeContent;
  qrPayload: string;
  options?: { asciiFold?: boolean; glyphWidthRatio?: number };
}): FittedLabel {
  const { template, content } = input;
  const fold = input.options?.asciiFold ?? true;
  const ratio = input.options?.glyphWidthRatio ?? DEFAULT_GLYPH_WIDTH_RATIO;
  const f = (t: string) => (fold ? foldLabelLine(t) : t);
  const [heroField, ...rest] = template.fields;
  const codeField = rest[rest.length - 1];
  const lineFields = rest.slice(0, -1);
  if (!heroField || !codeField) throw new RangeError("not a large template");
  const heroSizes = heroField.sizes;
  const slots = lineFields.map((field) =>
    charBudget(field.sizes[0] as TextSize, ratio),
  );

  const hero = f(content.hero);
  const pieces: Piece[] = content.pieces.map((p) => ({
    ...p,
    text: f(p.text),
    ...(p.keepTail ? { keepTail: f(p.keepTail) } : {}),
    ...(p.path ? { path: p.path.map(f) } : {}),
  }));

  const total = charLength(hero);
  const whole = heroSizes.find((s) => total <= charBudget(s, ratio));
  let size: TextSize;
  let heroLine = hero;
  if (whole) {
    size = whole;
  } else {
    const last = heroSizes[heroSizes.length - 1] as TextSize;
    size =
      heroSizes.find((s) => {
        const [first] = wrapTwoLines(hero, charBudget(s, ratio));
        return (
          charLength(first) <= charBudget(s, ratio) &&
          charLength(first) * 2 >= total
        );
      }) ?? last;
    const [first, more] = wrapTwoLines(hero, charBudget(size, ratio));
    heroLine = first;
    if (more) pieces.unshift({ text: more, maxLines: 3, required: true });
  }
  const heroCut = truncateText(heroLine, charBudget(size, ratio));

  const lines: string[] = [heroCut.text];
  const truncated: boolean[] = [heroCut.truncated];
  let slot = 0;
  pieces.forEach((piece, index) => {
    if (slot >= slots.length) return;
    const laterRequired = pieces
      .slice(index + 1)
      .filter((p) => p.required).length;
    const free = slots.length - slot - laterRequired;
    if (!piece.required && free < 1) return;
    const room = Math.max(1, free);
    const take = Math.min(
      piece.maxLines,
      room,
      linesNeeded(piece, slots.slice(slot)),
    );
    const laid = layPiece(piece, slots.slice(slot, slot + take));
    for (const line of laid) {
      lines.push(line.text);
      truncated.push(line.truncated);
    }
    slot += laid.length;
  });
  while (lines.length < slots.length + 1) {
    lines.push("");
    truncated.push(false);
  }
  const code = truncateText(
    content.code,
    charBudget(codeField.sizes[0] as TextSize, ratio),
  );
  lines.push(code.text);
  truncated.push(code.truncated);
  return { tier: size.tier, lines, truncated, qrPayload: input.qrPayload };
}
