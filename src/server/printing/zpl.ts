import "server-only";
import { createHash } from "node:crypto";
import {
  asciiFold,
  buildLabelUrl,
  charBudget,
  checkQrPayload,
  type Dpmm,
  type FittedLabel,
  getTemplate,
  LARGE_TEMPLATES,
  LAYOUT_VERSION,
  type LabelTemplate,
  layoutFor,
  markBitmap,
  maxMagnification,
  PART_TEMPLATE,
  qrModules,
  type ResolvedField,
  resolveFields,
  SUPPORTED_DPMM,
  TEMPLATE_KINDS,
  type TemplateKind,
  type TierLetter,
  truncateText,
  upperCase,
} from "@/lib/labels";
import { ValidationError } from "@/server/errors";

/**
 * ZPL II for the 35 x 15 mm label and the 50 x 40 mm label, in three forms:
 *
 * - an inline job: the whole label in one ^XA...^XZ;
 * - a stored format (^DF to the printer's flash, drive E:) installed once;
 * - a recall job (^XF) that sends only the field data: FN1 is the QR payload,
 *   FN2..FN4 are the text lines.
 *
 * Nothing here talks to a printer. No ^FB anywhere: ZPL does not shrink text
 * and the fitting happens in software (src/lib/labels/fit.ts).
 *
 * A 50 x 40 mm job takes only the printer's resolution (and, in the fitting,
 * its glyph ratio and ASCII fold). Its ^PW and ^LL come from the layout, it
 * sends ^LH0,0 and ignores the offsets, the QR nudge and the module size,
 * which were tuned on the 35 x 15 mm roll (`profileForTemplate`). Nothing of
 * it has been printed on a real printer.
 *
 * Unverified on hardware (see the research notes): whether ^CI28 and ^FH
 * belong in the stored format, the recall or both (both carry them), whether
 * the ^BY height shifts the QR vertically (an explicit height of 1 dot and the
 * printer's qr_y_nudge cover it), and glyph coverage (text is ASCII-folded by
 * default).
 */

/** What the generators need from a printer row (src/server/db/schema.ts, printers). */
export interface PrinterProfile {
  name: string;
  /** Dots per millimetre: 8 (203 dpi) or 12 (300 dpi). */
  dpmm: number;
  /** Millimetres; numeric columns arrive from the driver as strings. */
  labelWidthMm: number | string;
  labelHeightMm: number | string;
  mediaTracking: "gap" | "mark" | "continuous";
  /** 0 to 30, or null for the printer's own setting. */
  darkness?: number | null;
  /** ^PR speed code (1 to 14), or null for the printer's own setting. */
  speed?: number | null;
  /** ^LH home offset in dots (0 or more). */
  offsetX: number;
  offsetY: number;
  /** Added to the QR's y, in dots (negative moves it up). */
  qrYNudge: number;
  /** Module size override; null or undefined uses the template's. */
  qrMagnification?: number | null;
}

/** Per-label job data: the fitted text and the QR payload (see fitLabel). */
export type LabelData = Pick<FittedLabel, "qrPayload" | "lines">;

/** The most one ^FD may hold. The printer allows 3072; labels never need more. */
export const MAX_FIELD_BYTES = 200;
/** The most copies one job asks for. */
export const MAX_COPIES = 999;
/** The drive stored formats live on: internal flash, so they survive power off. */
export const FORMAT_DRIVE = "E:";

const encoder = new TextEncoder();
const hex2 = (byte: number) => byte.toString(16).toUpperCase().padStart(2, "0");

/**
 * Escapes text for a ^FD that follows ^FH (indicator "_"): "_" becomes _5F,
 * "^" _5E, "~" _7E, control characters and every non-ASCII character their
 * UTF-8 bytes as _XX each (valid under ^CI28). Throws when the text is more
 * than 200 bytes of UTF-8.
 */
export function escapeFieldData(text: string): string {
  const bytes = encoder.encode(text);
  if (bytes.length > MAX_FIELD_BYTES) {
    throw new ValidationError(
      `Label field is ${bytes.length} bytes; the limit is ${MAX_FIELD_BYTES}`,
      { details: { bytes: bytes.length, limit: MAX_FIELD_BYTES } },
    );
  }
  let out = "";
  for (const byte of bytes) {
    const plain =
      byte >= 0x20 &&
      byte < 0x7f &&
      byte !== 0x5f &&
      byte !== 0x5e &&
      byte !== 0x7e;
    out += plain ? String.fromCharCode(byte) : `_${hex2(byte)}`;
  }
  return out;
}

export interface MarkGraphic {
  /** Width and height in dots. */
  width: number;
  height: number;
  bytesPerRow: number;
  totalBytes: number;
  /** Uppercase hex, rows top to bottom, 1 bits black, no compression. */
  hex: string;
  /** The ^GFA command: ^GFA,total,total,bytesPerRow,hex. */
  command: string;
}

/** The mark as a ^GFA graphic, built from its 8 x 8 construction at 3, 4 or 6 dots per unit. */
export function markGraphic(dotsPerUnit: number): MarkGraphic {
  if (dotsPerUnit !== 3 && dotsPerUnit !== 4 && dotsPerUnit !== 6) {
    throw new ValidationError(
      `The mark is drawn at 3, 4 or 6 dots per unit, not ${dotsPerUnit}`,
    );
  }
  const rows = markBitmap(dotsPerUnit);
  const width = rows[0]?.length ?? 0;
  const bytesPerRow = Math.ceil(width / 8);
  let hex = "";
  for (const row of rows) {
    for (let b = 0; b < bytesPerRow; b += 1) {
      let value = 0;
      for (let bit = 0; bit < 8; bit += 1) {
        value = (value << 1) | (row[b * 8 + bit] ? 1 : 0);
      }
      hex += hex2(value);
    }
  }
  const totalBytes = bytesPerRow * rows.length;
  return {
    width,
    height: rows.length,
    bytesPerRow,
    totalBytes,
    hex,
    command: `^GFA,${totalBytes},${totalBytes},${bytesPerRow},${hex}`,
  };
}

function checkPrinter(printer: PrinterProfile): {
  dpmm: Dpmm;
  widthDots: number;
  heightDots: number;
} {
  const dpmm = SUPPORTED_DPMM.find((d) => d === printer.dpmm);
  if (dpmm === undefined) {
    throw new ValidationError(
      `Unsupported resolution ${printer.dpmm} dots/mm; supported: ${SUPPORTED_DPMM.join(", ")}`,
    );
  }
  const width = Number(printer.labelWidthMm);
  const height = Number(printer.labelHeightMm);
  if (!(width > 0) || !(height > 0)) {
    throw new ValidationError("The label size must be greater than zero");
  }
  for (const [label, value] of [
    ["offset x", printer.offsetX],
    ["offset y", printer.offsetY],
  ] as const) {
    if (!Number.isInteger(value) || value < 0) {
      throw new ValidationError(
        `The printer's ${label} must be a whole number of dots, 0 or more`,
      );
    }
  }
  if (!Number.isInteger(printer.qrYNudge)) {
    throw new ValidationError("The QR y nudge must be a whole number of dots");
  }
  return {
    dpmm,
    widthDots: Math.round(width * dpmm),
    heightDots: Math.round(height * dpmm),
  };
}

function checkCopies(copies: number): number {
  if (!Number.isInteger(copies) || copies < 1 || copies > MAX_COPIES) {
    throw new ValidationError(
      `Copies must be a whole number from 1 to ${MAX_COPIES}`,
    );
  }
  return copies;
}

function checkData(
  fields: readonly ResolvedField[],
  data: LabelData,
): readonly string[] {
  if (data.lines.length !== fields.length) {
    throw new ValidationError(
      `Expected ${fields.length} text lines, got ${data.lines.length}`,
    );
  }
  return data.lines;
}

interface Layout {
  layout: LabelTemplate;
  fields: ResolvedField[];
}

/**
 * The printer as a 50 x 40 mm job sees it: its resolution, from the layout its
 * own ^PW/^LL, and none of the 35 x 15 mm tuning (offsets, QR nudge, module
 * size). Identity for a 35 x 15 mm template.
 */
export function profileForTemplate(
  template: LabelTemplate,
  printer: PrinterProfile,
): PrinterProfile {
  if (!template.large) return printer;
  return {
    ...printer,
    labelWidthMm: template.width / template.dpmm,
    labelHeightMm: template.height / template.dpmm,
    offsetX: 0,
    offsetY: 0,
    qrYNudge: 0,
    qrMagnification: null,
  };
}

/** Version 2: the symbol every label is designed around. */
const V2_MODULES = qrModules(2);

/**
 * Refuses a printer override that puts the QR where it cannot be printed: a
 * module size above what leaves a four-module quiet zone before the text
 * column, or a vertical nudge that moves the symbol off the label (a negative
 * ^FO is invalid). `modules` and `magnification` describe the symbol that will
 * actually be drawn.
 */
function checkQrPlacement(
  layout: LabelTemplate,
  printer: PrinterProfile,
  heightDots: number,
  symbol: { modules: number; magnification: number },
): void {
  const limit = maxMagnification(layout, symbol.modules);
  if (
    printer.qrMagnification !== null &&
    printer.qrMagnification !== undefined &&
    printer.qrMagnification > limit
  ) {
    throw new ValidationError(
      `QR module size ${printer.qrMagnification} is too large for the ${layout.kind} label at ${layout.dpmm} dots/mm: the most that leaves a quiet zone before the text is ${limit}`,
      { details: { qrMagnification: printer.qrMagnification, max: limit } },
    );
  }
  const top = layout.qr.y + printer.qrYNudge;
  const size = symbol.modules * symbol.magnification;
  if (top < 0 || top + size > heightDots) {
    throw new ValidationError(
      `A QR y nudge of ${printer.qrYNudge} puts the code at ${top} to ${top + size} dots; the label is ${heightDots} dots high`,
      { details: { qrYNudge: printer.qrYNudge, top, size, heightDots } },
    );
  }
}

/**
 * Checks a printer's QR overrides against the geometry of every label
 * template; throws ValidationError when one cannot be printed. The printer
 * service calls this when settings are saved, and the generators call it for
 * every job, so rows saved before the check existed are caught too.
 */
export function assertQrOverrides(printer: PrinterProfile): void {
  const { dpmm, heightDots } = checkPrinter(printer);
  for (const kind of TEMPLATE_KINDS) {
    const layout = layoutFor(getTemplate(kind), {
      dpmm,
      qrMagnification: printer.qrMagnification,
    });
    checkQrPlacement(layout, printer, heightDots, {
      modules: V2_MODULES,
      magnification: layout.qr.magnification,
    });
  }
}

function layoutOf(
  template: LabelTemplate,
  tier: TierLetter,
  printer: PrinterProfile,
): Layout {
  const { dpmm, heightDots } = checkPrinter(printer);
  const layout = layoutFor(template, {
    dpmm,
    qrMagnification: printer.qrMagnification,
  });
  checkQrPlacement(layout, printer, heightDots, {
    modules: V2_MODULES,
    magnification: layout.qr.magnification,
  });
  let fields: ResolvedField[];
  try {
    fields = resolveFields(layout, tier);
  } catch (error) {
    throw new ValidationError((error as Error).message);
  }
  return { layout, fields };
}

const fo = (x: number, y: number) => `^FO${x},${y}`;
const font = (f: Pick<ResolvedField, "h" | "w">) => `^A0N,${f.h},${f.w}`;
const home = (printer: PrinterProfile) =>
  `^LH${printer.offsetX},${printer.offsetY}`;

/** ^BY with an explicit height. QR codes ignore it, but one printer may shift the QR by it. */
const BARCODE_DEFAULTS = "^BY2,3,1";

function markField(layout: LabelTemplate): string {
  return `${fo(layout.mark.x, layout.mark.y)}${markGraphic(layout.mark.dotsPerUnit).command}^FS`;
}

/** The QR's origin, with the printer's vertical nudge. */
function qrOrigin(layout: LabelTemplate, printer: PrinterProfile): string {
  return fo(layout.qr.x, layout.qr.y + printer.qrYNudge);
}

const join = (lines: string[]) => `${lines.join("\n")}\n`;

/**
 * One complete job: the whole label, no stored format. ^CI28, ^PW and ^LL from
 * the label size, ^LH from the printer's offsets, the QR as ^BQN,2,<mag> with
 * the payload in manual alphanumeric mode at level M, each text line as
 * ^FO + ^A0N + ^FH^FD, the mark, ^PQ. Empty lines are left out. A payload that
 * needs a version 3 symbol prints at the smaller module size that fits.
 */
export function buildInlineJob(input: {
  template: LabelTemplate;
  tier: TierLetter;
  data: LabelData;
  printer: PrinterProfile;
  copies: number;
  /** Draw the mark (default true). */
  showMark?: boolean;
}): string {
  const { template, tier, data } = input;
  const printer = profileForTemplate(template, input.printer);
  const copies = checkCopies(input.copies);
  const { widthDots, heightDots } = checkPrinter(printer);
  const { layout, fields } = layoutOf(template, tier, printer);
  const lines = checkData(fields, data);
  const fit = checkQrPayload(data.qrPayload, layout);
  if (!fit.ok) {
    throw new ValidationError(
      fit.fit === "too-long"
        ? `The QR payload is ${fit.length} characters; the limit is ${fit.max}`
        : `The QR payload has characters QR alphanumeric mode cannot carry: ${fit.invalid.join(" ")}`,
    );
  }

  if (fit.version === 3) {
    // The larger symbol is drawn smaller; it must still sit on the label.
    checkQrPlacement(layout, printer, heightDots, {
      modules: qrModules(3),
      magnification: fit.magnification,
    });
  }

  const out = [
    "^XA",
    "^CI28",
    `^PW${widthDots}`,
    `^LL${heightDots}`,
    home(printer),
    BARCODE_DEFAULTS,
    `${qrOrigin(layout, printer)}^BQN,2,${fit.magnification}^FH^FDMM,A${escapeFieldData(data.qrPayload)}^FS`,
  ];
  fields.forEach((field, index) => {
    const text = lines[index] ?? "";
    if (text === "") return;
    out.push(
      `${fo(field.x, field.y)}${font(field)}^FH^FD${escapeFieldData(text)}^FS`,
    );
  });
  if (input.showMark ?? true) out.push(markField(layout));
  out.push(`^PQ${copies}`, "^XZ");
  return join(out);
}

/** The stored format's name: "BX", P/L/T, the layout version digit, the tier letter (BXP1A). */
export function formatName(template: LabelTemplate, tier: TierLetter): string {
  if (template.large)
    return `${template.large.formatStem}${template.large.layoutVersion}${tier}`;
  return `BX${template.code}${LAYOUT_VERSION}${tier}`;
}

/** Where a stored format lives: E:BXP1A.ZPL. */
export function formatPath(name: string): string {
  return `${FORMAT_DRIVE}${name}.ZPL`;
}

/** A short hash of a format's text; a changed hash means the printer's copy is stale. */
export function formatHash(zpl: string): string {
  return createHash("sha256").update(zpl).digest("hex").slice(0, 8);
}

/**
 * The format to install: ^DFE:<name>.ZPL^FS, then the layout with ^FN1 where
 * the QR payload goes and ^FN2..^FN4 where the text lines go. ^CI28 and ^FH are
 * here as well as in the recall, since it is unverified which one the printer
 * needs. Printer-specific (offsets, QR nudge, module size), so each printer
 * has its own copy.
 */
export function buildStoredFormat(input: {
  template: LabelTemplate;
  tier: TierLetter;
  printer: PrinterProfile;
  /** Draw the mark (default true). */
  showMark?: boolean;
}): string {
  const { template, tier } = input;
  const printer = profileForTemplate(template, input.printer);
  const { layout, fields } = layoutOf(template, tier, printer);
  const out = [
    "^XA",
    `^DF${formatPath(formatName(template, tier))}^FS`,
    "^CI28",
    home(printer),
    BARCODE_DEFAULTS,
    `${qrOrigin(layout, printer)}^BQN,2,${layout.qr.magnification}^FH^FN1^FS`,
  ];
  for (const field of fields) {
    out.push(`${fo(field.x, field.y)}${font(field)}^FH^FN${field.fn}^FS`);
  }
  if (input.showMark ?? true) out.push(markField(layout));
  out.push("^XZ");
  return join(out);
}

/**
 * The per-label job that recalls a stored format: ^CI28, ^XFE:<name>.ZPL, then
 * each field's data (^FN1 with the "MM,A" prefix in front of the payload, as
 * the Zebra forum reports the prefix is needed in the recall), ^PQ. ^PW and
 * ^LL come first, as in an inline job: they are not part of the format (and so
 * not of its hash) and the printer forgets them at power-off unless media
 * set-up was saved with ^JUS. The
 * stored format fixes the module size, so a payload that needs version 3 is
 * refused: print that label inline.
 */
export function buildRecallJob(input: {
  template: LabelTemplate;
  tier: TierLetter;
  data: LabelData;
  printer: PrinterProfile;
  copies: number;
}): string {
  const { template, tier, data } = input;
  const printer = profileForTemplate(template, input.printer);
  const copies = checkCopies(input.copies);
  const { widthDots, heightDots } = checkPrinter(printer);
  const { layout, fields } = layoutOf(template, tier, printer);
  const lines = checkData(fields, data);
  const fit = checkQrPayload(data.qrPayload, layout);
  if (!fit.ok || fit.fit !== "v2") {
    throw new ValidationError(
      "The QR payload does not fit the stored format's version 2 symbol; print this label inline",
      { details: { fit: fit.fit } },
    );
  }
  const out = [
    "^XA",
    "^CI28",
    // The stored format leaves the print width and label length out, and the
    // printer keeps them only after ^JUS, so every recall states them.
    `^PW${widthDots}`,
    `^LL${heightDots}`,
    `^XF${formatPath(formatName(template, tier))}^FS`,
    `^FN1^FH^FDMM,A${escapeFieldData(data.qrPayload)}^FS`,
  ];
  fields.forEach((field, index) => {
    // An empty ^FD may not blank the field on every firmware; a space does.
    const text = lines[index] ?? "";
    out.push(
      `^FN${field.fn}^FH^FD${escapeFieldData(text === "" ? " " : text)}^FS`,
    );
  });
  out.push(`^PQ${copies}`, "^XZ");
  return join(out);
}

export interface PrinterFormat {
  name: string;
  zpl: string;
  hash: string;
  kind: TemplateKind;
  tier: TierLetter;
}

/** Every stored format a printer should have, for its resolution: part and place A-C, tool A. */
export function listFormats(
  printer: PrinterProfile,
  options: { showMark?: boolean } = {},
): PrinterFormat[] {
  const formats: PrinterFormat[] = [];
  for (const kind of TEMPLATE_KINDS) {
    const template = getTemplate(kind);
    for (const tier of template.tiers) {
      const zpl = buildStoredFormat({
        template,
        tier,
        printer,
        showMark: options.showMark,
      });
      formats.push({
        name: formatName(template, tier),
        zpl,
        hash: formatHash(zpl),
        kind,
        tier,
      });
    }
  }
  return formats;
}

/**
 * The three stored formats of the 50 x 40 mm label (BXW1A to BXW1C), for a
 * printer's resolution. One set serves every kind, and it is the same for any
 * printer at a resolution: the large layout takes none of the printer's
 * tuning. `kind` is "part" for all three and tells nothing.
 */
export function listLargeFormats(
  printer: PrinterProfile,
  options: { showMark?: boolean } = {},
): PrinterFormat[] {
  const template = LARGE_TEMPLATES.part;
  return template.tiers.map((tier) => {
    const zpl = buildStoredFormat({
      template,
      tier,
      printer,
      showMark: options.showMark,
    });
    return {
      name: formatName(template, tier),
      zpl,
      hash: formatHash(zpl),
      kind: template.kind,
      tier,
    };
  });
}

const MEDIA_NAV = { gap: "Y", mark: "M", continuous: "N" } as const;

/**
 * Media set-up: ^PW and ^LL from the label size, ^MN for the tracking, ^MTD
 * (direct thermal), ^MMT (tear-off), ^PR when the printer has a speed, and
 * ~SD when it has a darkness. ^JUS saves the settings across a power cycle and
 * is sent only when persist is true.
 */
export function buildMediaSetup(
  printer: PrinterProfile,
  options: { persist: boolean },
): string {
  const { widthDots, heightDots } = checkPrinter(printer);
  const out: string[] = [];
  const { darkness, speed } = printer;
  if (darkness !== null && darkness !== undefined) {
    if (!Number.isInteger(darkness) || darkness < 0 || darkness > 30) {
      throw new ValidationError("Darkness must be a whole number from 0 to 30");
    }
    out.push(`~SD${String(darkness).padStart(2, "0")}`);
  }
  out.push(
    "^XA",
    `^PW${widthDots}`,
    `^LL${heightDots}`,
    `^MN${MEDIA_NAV[printer.mediaTracking]}`,
    "^MTD",
    "^MMT",
  );
  if (speed !== null && speed !== undefined) {
    if (!Number.isInteger(speed) || speed < 1 || speed > 14) {
      throw new ValidationError("Speed must be a whole number from 1 to 14");
    }
    out.push(`^PR${speed}`);
  }
  if (options.persist) out.push("^JUS");
  out.push("^XZ");
  return join(out);
}

/** The code the test label's QR carries. */
export const TEST_CODE = "TEST00";

/**
 * A calibration label: a 1-dot border at the label's edges, a tick every 5 mm
 * (longer at each 10 mm) along all four edges, the real QR for the configured
 * base URL, a three-size ladder of the same text for calibrating glyph width,
 * and the printer's name. Offsets (^LH) apply, so the border shows them.
 */
export function buildTestLabel(input: {
  printer: PrinterProfile;
  baseUrl: string;
  copies?: number;
}): string {
  const { printer } = input;
  const copies = checkCopies(input.copies ?? 1);
  const { dpmm, widthDots, heightDots } = checkPrinter(printer);
  const layout = layoutFor(PART_TEMPLATE, {
    dpmm,
    qrMagnification: printer.qrMagnification,
  });
  const payload = buildLabelUrl(input.baseUrl, TEST_CODE);
  const fit = checkQrPayload(payload, layout);
  if (!fit.ok) {
    throw new ValidationError(
      `The base URL cannot be encoded in a label QR code (${fit.fit})`,
    );
  }
  const scale = dpmm / 8;
  const s = (n: number) => Math.round(n * scale);

  if (fit.version === 3) {
    // The larger symbol is drawn smaller; it must still sit on the label.
    checkQrPlacement(layout, printer, heightDots, {
      modules: qrModules(3),
      magnification: fit.magnification,
    });
  }

  const out = [
    "^XA",
    "^CI28",
    `^PW${widthDots}`,
    `^LL${heightDots}`,
    home(printer),
    BARCODE_DEFAULTS,
    `^FO0,0^GB${widthDots},${heightDots},1^FS`,
  ];
  const widthMm = widthDots / dpmm;
  const heightMm = heightDots / dpmm;
  for (let mm = 5; mm < widthMm; mm += 5) {
    const len = Math.round((mm % 10 === 0 ? 1.25 : 0.75) * dpmm);
    const x = mm * dpmm;
    out.push(`^FO${x},0^GB1,${len},1^FS`);
    out.push(`^FO${x},${heightDots - len}^GB1,${len},1^FS`);
  }
  for (let mm = 5; mm < heightMm; mm += 5) {
    const len = Math.round((mm % 10 === 0 ? 1.25 : 0.75) * dpmm);
    const y = mm * dpmm;
    out.push(`^FO0,${y}^GB${len},1,1^FS`);
    out.push(`^FO${widthDots - len},${y}^GB${len},1,1^FS`);
  }
  out.push(
    `${qrOrigin(layout, printer)}^BQN,2,${fit.magnification}^FH^FDMM,A${escapeFieldData(payload)}^FS`,
  );
  const x = layout.textColumn.x;
  const ladder: Array<[y: number, w: number]> = [
    [s(6), s(12)],
    [s(32), s(16)],
    [s(58), s(20)],
  ];
  for (const [y, w] of ladder) {
    out.push(
      `${fo(x, y)}^A0N,${s(22)},${w}^FH^FD${escapeFieldData("ABCDEFGHIJ")}^FS`,
    );
  }
  const name = truncateText(upperCase(asciiFold(printer.name)), 22).text;
  out.push(
    `${fo(x, s(88))}^A0N,${s(18)},${s(12)}^FH^FD${escapeFieldData(name)}^FS`,
    `^PQ${copies}`,
    "^XZ",
  );
  return join(out);
}

/**
 * A glyph test label: × ° Ø µ · é ⌀ as UTF-8 under ^CI28, with the folded text
 * underneath for comparison. If the first line prints cleanly the "ASCII fold"
 * setting can be turned off.
 */
export function buildGlyphTestLabel(input: {
  printer: PrinterProfile;
  copies?: number;
}): string {
  const { printer } = input;
  const copies = checkCopies(input.copies ?? 1);
  const { dpmm, widthDots, heightDots } = checkPrinter(printer);
  const s = (n: number) => Math.round((n * dpmm) / 8);
  const glyphs = "× ° Ø µ · é ⌀";
  return join([
    "^XA",
    "^CI28",
    `^PW${widthDots}`,
    `^LL${heightDots}`,
    home(printer),
    `${fo(s(12), s(10))}^A0N,${s(32)},${s(24)}^FH^FD${escapeFieldData(glyphs)}^FS`,
    `${fo(s(12), s(56))}^A0N,${s(22)},${s(16)}^FH^FD${escapeFieldData(upperCase(asciiFold(glyphs)))}^FS`,
    `^PQ${copies}`,
    "^XZ",
  ]);
}

/** What the 50 x 40 mm test label's rulers are made of: as long as the longest line may be. */
const TEST_RULER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".repeat(2);

/** The size words on the 50 x 40 mm test label (seven characters: they fit at every glyph ratio). */
const LARGE_TEST_SIZE_WORDS = "50 X 40";

/**
 * The border and the ticks of the 50 x 40 mm test label: a 1-dot border at the
 * label's edges and a tick every 5 mm (longer at each 10 mm) along all four
 * edges, as the 35 x 15 mm test label draws them, except that a tick whose
 * rectangle enters the QR's quiet zone is left out: the test must say whether
 * that code scans, not whether it scans with ticks inside its margin. The
 * border is kept whole.
 */
function largeTestFrame(
  layout: LabelTemplate,
  zone: { x0: number; y0: number; x1: number; y1: number },
): string[] {
  const { width, height, dpmm } = layout;
  const hits = (x0: number, y0: number, x1: number, y1: number) =>
    x0 < zone.x1 && zone.x0 < x1 && y0 < zone.y1 && zone.y0 < y1;
  const out = [`^FO0,0^GB${width},${height},1^FS`];
  for (let mm = 5; mm < width / dpmm; mm += 5) {
    const len = Math.round((mm % 10 === 0 ? 1.25 : 0.75) * dpmm);
    const x = mm * dpmm;
    if (!hits(x, 0, x + 1, len)) out.push(`^FO${x},0^GB1,${len},1^FS`);
    if (!hits(x, height - len, x + 1, height)) {
      out.push(`^FO${x},${height - len}^GB1,${len},1^FS`);
    }
  }
  for (let mm = 5; mm < height / dpmm; mm += 5) {
    const len = Math.round((mm % 10 === 0 ? 1.25 : 0.75) * dpmm);
    const y = mm * dpmm;
    if (!hits(0, y, len, y + 1)) out.push(`^FO0,${y}^GB${len},1,1^FS`);
    if (!hits(width - len, y, width, y + 1)) {
      out.push(`^FO${width - len},${y}^GB${len},1,1^FS`);
    }
  }
  return out;
}

/**
 * The calibration label of the 50 x 40 mm roll: the part label at tier A, made
 * by the same job as a real one (`buildInlineJob`), so it takes from the
 * printer only what a real 50 x 40 mm label takes (its resolution; the offsets
 * and the QR tuning of the 35 x 15 mm roll do not move it), with the real QR
 * for the base URL and a border and ticks drawn after ^BY, as the 35 x 15 mm
 * test label has them. Its text lines are rulers as long as a real line may be
 * at the printer's glyph ratio, "50 X 40", the printer's name and the test
 * code.
 */
export function buildLargeTestLabel(input: {
  printer: PrinterProfile;
  glyphWidthRatio: number;
  baseUrl: string;
  copies?: number;
}): string {
  const template = LARGE_TEMPLATES.part;
  const printer = profileForTemplate(template, input.printer);
  const { dpmm } = checkPrinter(printer);
  const layout = layoutFor(template, { dpmm });
  const payload = buildLabelUrl(input.baseUrl, TEST_CODE);
  const fit = checkQrPayload(payload, layout);
  if (!fit.ok) {
    throw new ValidationError(
      `The base URL cannot be encoded in a label QR code (${fit.fit})`,
    );
  }
  const budget = (index: number) => {
    const size = template.fields[index]?.sizes[0];
    if (!size) throw new RangeError(`The part template has no line ${index}`);
    return charBudget(size, input.glyphWidthRatio);
  };
  const lines = [
    TEST_RULER.slice(0, budget(0)),
    TEST_RULER.slice(0, budget(1)),
    TEST_RULER.slice(0, budget(2)),
    truncateText(LARGE_TEST_SIZE_WORDS, budget(3)).text,
    truncateText(upperCase(asciiFold(input.printer.name)), budget(4)).text,
    truncateText(TEST_CODE, budget(5)).text,
  ];
  const job = buildInlineJob({
    template,
    tier: "A",
    data: { qrPayload: payload, lines },
    printer: input.printer,
    copies: input.copies ?? 1,
  });
  const quiet = layout.qr.quietZoneModules * fit.magnification;
  const size = qrModules(fit.version) * fit.magnification;
  const zone = {
    x0: layout.qr.x - quiet,
    y0: layout.qr.y - quiet,
    x1: layout.qr.x + size + quiet,
    y1: layout.qr.y + size + quiet,
  };
  const all = job.trimEnd().split("\n");
  const at = all.indexOf(BARCODE_DEFAULTS) + 1;
  all.splice(at, 0, ...largeTestFrame(layout, zone));
  return join(all);
}

/**
 * The glyph test of the 50 x 40 mm roll: the same symbols and folded text as
 * `buildGlyphTestLabel`, at the part label's hero (tier C) and second-line
 * sizes, and the size in words underneath. Sent as a 50 x 40 mm job: the
 * layout's own ^PW and ^LL, ^LH0,0.
 */
export function buildLargeGlyphTestLabel(input: {
  printer: PrinterProfile;
  copies?: number;
}): string {
  const template = LARGE_TEMPLATES.part;
  const printer = profileForTemplate(template, input.printer);
  const copies = checkCopies(input.copies ?? 1);
  const { dpmm, widthDots, heightDots } = checkPrinter(printer);
  const layout = layoutFor(template, { dpmm });
  const [hero, line2, line3] = resolveFields(layout, "C");
  if (!hero || !line2 || !line3) {
    throw new RangeError("The part template has fewer than three text lines");
  }
  const glyphs = "× ° Ø µ · é ⌀";
  return join([
    "^XA",
    "^CI28",
    `^PW${widthDots}`,
    `^LL${heightDots}`,
    home(printer),
    `${fo(hero.x, hero.y)}${font(hero)}^FH^FD${escapeFieldData(glyphs)}^FS`,
    `${fo(line2.x, line2.y)}${font(line2)}^FH^FD${escapeFieldData(upperCase(asciiFold(glyphs)))}^FS`,
    `${fo(line2.x, line3.y)}${font(line3)}^FH^FD${escapeFieldData("50 X 40 MM")}^FS`,
    `^PQ${copies}`,
    "^XZ",
  ]);
}
