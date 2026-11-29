/**
 * Label templates: where everything goes on a 35 x 15 mm label, in printer dots.
 *
 * The constants below are the layouts in design/label-spec.json at 8 dots/mm
 * (203 dpi); a test keeps the two in step (design/ is not shipped in the image,
 * so the layouts live here). `scaleTemplate` produces the 12 dots/mm (300 dpi)
 * variant. Browser-safe and pure.
 */

export const TEMPLATE_KINDS = ["part", "place", "tool"] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

export const TIER_LETTERS = ["A", "B", "C"] as const;
export type TierLetter = (typeof TIER_LETTERS)[number];

/** Dots per millimetre of the printers Bindex supports (203 and 300 dpi). */
export const SUPPORTED_DPMM = [8, 12] as const;
export type Dpmm = (typeof SUPPORTED_DPMM)[number];

/**
 * Bumped when a layout changes in a way that must reach the printers. It is
 * part of every stored-format name, so an old format is never recalled by
 * mistake.
 */
export const LAYOUT_VERSION = 1;

/**
 * The glyph advance (as a fraction of the ^A0N width) the templates' character
 * budgets (`maxChars`, design/label-spec.json) are written at. It is the
 * reference the budgets are scaled from, not a printer setting: a printer's
 * own ratio scales them by this / ratio (see `charBudget`).
 */
export const DEFAULT_GLYPH_WIDTH_RATIO = 0.6;

/**
 * The ratio a printer starts with, and the one used for a preview when no
 * printer is set up yet, so the preview matches what a new printer prints. It
 * is the printers.glyph_width_ratio column default (0.560); a test keeps the
 * two equal. Slightly below the budget reference on purpose: the printer's
 * bold condensed font measured narrower than the templates assume, so a new
 * printer fits about 7 % more characters per line.
 */
export const DEFAULT_PRINTER_GLYPH_WIDTH_RATIO = 0.56;

/** One size of a text line: ^A0N,h,w at this y, and how many characters fit. */
export interface TextSize {
  tier: TierLetter;
  y: number;
  h: number;
  w: number;
  maxChars: number;
}

export interface TemplateField {
  id: string;
  /** Field number: FN1 is the QR payload, so text fields start at 2. */
  fn: number;
  x: number;
  /** Example text, for the settings screen and docs. */
  example: string;
  /**
   * The sizes this line can take, largest first. A fixed line has exactly one.
   * Only the first field of a template has more than one.
   */
  sizes: readonly TextSize[];
}

export interface QrSpec {
  x: number;
  y: number;
  /** Version the layout is designed for. */
  version: 2;
  modules: number;
  magnification: number;
  sizeDots: number;
  quietZoneModules: number;
}

export interface MarkSpec {
  x: number;
  y: number;
  sizeDots: number;
  dotsPerUnit: number;
}

/** What makes a template the 50 x 40 mm layout (absent on the 35 x 15 mm ones). */
export interface LargeSpec {
  /** Stored-format names: stem + layoutVersion + tier, e.g. BXW1A. */
  formatStem: "BXW";
  layoutVersion: number;
  /** The 12 dots/mm QR magnification and mark, which do not follow from x 1.5. */
  at12: { magnification: number; markDots: number; markUnit: number };
}

export interface LabelTemplate {
  /** Set only on the 50 x 40 mm layouts. */
  large?: LargeSpec;
  kind: TemplateKind;
  /** The kind letter in stored-format names: P(art), L(ocation), T(ool). */
  code: "P" | "L" | "T";
  dpmm: Dpmm;
  width: number;
  height: number;
  safeMargin: number;
  qr: QrSpec;
  mark: MarkSpec;
  textColumn: { x: number; right: number; width: number };
  /** Text fields in FN order (FN2, FN3, FN4). */
  fields: readonly TemplateField[];
  /** The tier letters the first field offers; a template with one size offers "A". */
  tiers: readonly TierLetter[];
}

/** A text field with one tier chosen. */
export interface ResolvedField {
  id: string;
  fn: number;
  x: number;
  y: number;
  h: number;
  w: number;
  maxChars: number;
}

const BASE_QR: QrSpec = {
  x: 12,
  y: 22,
  version: 2,
  modules: 25,
  magnification: 3,
  sizeDots: 75,
  quietZoneModules: 4,
};

const BASE_MARK: MarkSpec = { x: 248, y: 88, sizeDots: 24, dotsPerUnit: 3 };

const BASE_COLUMN = { x: 100, right: 272, width: 172 };

const HERO_SIZES: readonly TextSize[] = [
  { tier: "A", y: 6, h: 44, w: 40, maxChars: 7 },
  { tier: "B", y: 6, h: 44, w: 28, maxChars: 10 },
  { tier: "C", y: 12, h: 34, w: 22, maxChars: 13 },
];

function fixed(
  y: number,
  h: number,
  w: number,
  maxChars: number,
): readonly TextSize[] {
  return [{ tier: "A", y, h, w, maxChars }];
}

const BASE = {
  dpmm: 8,
  width: 280,
  height: 120,
  safeMargin: 8,
  qr: BASE_QR,
  mark: BASE_MARK,
  textColumn: BASE_COLUMN,
} as const;

/** A consumable part: the spec is the hero line. */
export const PART_TEMPLATE: LabelTemplate = {
  ...BASE,
  kind: "part",
  code: "P",
  tiers: ["A", "B", "C"],
  fields: [
    { id: "spec", fn: 2, x: 100, example: "M3×5×4", sizes: HERO_SIZES },
    {
      id: "name",
      fn: 3,
      x: 100,
      example: "HEAT-SET INSERT",
      sizes: fixed(52, 22, 16, 17),
    },
    {
      id: "meta",
      fn: 4,
      x: 100,
      example: "BRASS",
      sizes: fixed(84, 22, 17, 13),
    },
  ],
};

/** A box, drawer, shelf or cabinet: its name is the hero line. */
export const PLACE_TEMPLATE: LabelTemplate = {
  ...BASE,
  kind: "place",
  code: "L",
  tiers: ["A", "B", "C"],
  fields: [
    { id: "name", fn: 2, x: 100, example: "BOX 03", sizes: HERO_SIZES },
    {
      id: "path",
      fn: 3,
      x: 100,
      example: "OFFICE / SHELF A",
      sizes: fixed(52, 22, 16, 17),
    },
    {
      id: "meta",
      fn: 4,
      x: 100,
      example: "ORGANISER 6×4",
      sizes: fixed(84, 22, 17, 13),
    },
  ],
};

/** An individual tool: the name takes two lines. */
export const TOOL_TEMPLATE: LabelTemplate = {
  ...BASE,
  kind: "tool",
  code: "T",
  tiers: ["A"],
  fields: [
    {
      id: "name1",
      fn: 2,
      x: 100,
      example: "2.5 MM HEX",
      sizes: fixed(8, 32, 24, 11),
    },
    {
      id: "name2",
      fn: 3,
      x: 100,
      example: "DRIVER",
      sizes: fixed(42, 32, 24, 11),
    },
    {
      id: "meta",
      fn: 4,
      x: 100,
      example: "HEX DRIVERS",
      sizes: fixed(84, 22, 17, 13),
    },
  ],
};

export const TEMPLATES: Readonly<Record<TemplateKind, LabelTemplate>> = {
  part: PART_TEMPLATE,
  place: PLACE_TEMPLATE,
  tool: TOOL_TEMPLATE,
};

/** The 8 dots/mm template for a kind. */
export function getTemplate(kind: TemplateKind): LabelTemplate {
  return TEMPLATES[kind];
}

/** Scaled QR magnification and mark size at 12 dots/mm (design/label-spec.json). */
const SCALED = { 12: { magnification: 4, markDots: 32, markUnit: 4 } } as const;

/**
 * The template at another resolution. Every position and size is multiplied
 * by dpmm / template.dpmm (1.5 for 12 dots/mm) and rounded to whole dots; the
 * QR magnification becomes 4 (a 25-module symbol is then 100 dots, which
 * keeps a four-module quiet zone before the text column) and the mark 32 dots (4 dots per unit); the 50 x 40 mm layout
 * brings its own values for these two (`large.at12`). Returns
 * the template itself when the resolution already matches. Character budgets
 * are unchanged: heights and widths scale together.
 */
export function scaleTemplate(
  template: LabelTemplate,
  dpmm: number,
): LabelTemplate {
  if (dpmm === template.dpmm) return template;
  if (template.dpmm !== 8 || dpmm !== 12) {
    throw new RangeError(
      `Cannot scale a ${template.dpmm} dots/mm template to ${dpmm} dots/mm; supported: ${SUPPORTED_DPMM.join(", ")}`,
    );
  }
  const f = dpmm / template.dpmm;
  const s = (n: number) => Math.round(n * f);
  const spec = template.large?.at12 ?? SCALED[12];
  return {
    ...template,
    dpmm: 12,
    width: s(template.width),
    height: s(template.height),
    safeMargin: s(template.safeMargin),
    qr: {
      ...template.qr,
      x: s(template.qr.x),
      y: s(template.qr.y),
      magnification: spec.magnification,
      sizeDots: template.qr.modules * spec.magnification,
    },
    mark: {
      x: s(template.mark.x),
      y: s(template.mark.y),
      sizeDots: spec.markDots,
      dotsPerUnit: spec.markUnit,
    },
    textColumn: {
      x: s(template.textColumn.x),
      right: s(template.textColumn.right),
      width: s(template.textColumn.width),
    },
    fields: template.fields.map((field) => ({
      ...field,
      x: s(field.x),
      sizes: field.sizes.map((size) => ({
        ...size,
        y: s(size.y),
        h: s(size.h),
        w: s(size.w),
      })),
    })),
  };
}

/** The same template with another QR module size (a printer override, or a version 3 payload). */
export function withQrMagnification(
  template: LabelTemplate,
  magnification: number,
): LabelTemplate {
  if (!Number.isInteger(magnification) || magnification < 1) {
    throw new RangeError(`Invalid QR magnification ${magnification}`);
  }
  if (magnification === template.qr.magnification) return template;
  return {
    ...template,
    qr: {
      ...template.qr,
      magnification,
      sizeDots: template.qr.modules * magnification,
    },
  };
}

/** The template for a printer's resolution and optional module size override. */
export function layoutFor(
  template: LabelTemplate,
  options: { dpmm: number; qrMagnification?: number | null },
): LabelTemplate {
  const scaled = scaleTemplate(template, options.dpmm);
  // The 50 x 40 mm layout keeps its own module size: the override is tuned on 35 x 15 mm.
  return options.qrMagnification && !template.large
    ? withQrMagnification(scaled, options.qrMagnification)
    : scaled;
}

/** Whether a template offers this tier letter. */
export function hasTier(template: LabelTemplate, tier: string): boolean {
  return (template.tiers as readonly string[]).includes(tier);
}

/**
 * The fields with one tier chosen: the first field takes that tier's size,
 * fixed fields keep their only size.
 */
export function resolveFields(
  template: LabelTemplate,
  tier: TierLetter,
): ResolvedField[] {
  if (!hasTier(template, tier)) {
    throw new RangeError(
      `The ${template.kind} template has no tier ${tier} (offers ${template.tiers.join(", ")})`,
    );
  }
  return template.fields.map((field) => {
    const size =
      field.sizes.find((candidate) => candidate.tier === tier) ??
      field.sizes[0];
    return {
      id: field.id,
      fn: field.fn,
      x: field.x,
      y: size.y,
      h: size.h,
      w: size.w,
      maxChars: size.maxChars,
    };
  });
}

/** Dots per unit of the mark's 8 x 8 construction at a resolution. */
export function markDotsPerUnit(dpmm: number): number {
  return dpmm === 12 ? SCALED[12].markUnit : BASE_MARK.dotsPerUnit;
}
