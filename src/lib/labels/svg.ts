import type { FittedLabel } from "./fit";
import { markPath } from "./mark";
import { checkQrPayload, qrMatrix, qrVersionFor } from "./qr";
import {
  DEFAULT_GLYPH_WIDTH_RATIO,
  type LabelTemplate,
  layoutFor,
  markDotsPerUnit,
  resolveFields,
} from "./templates";

export interface RenderOptions {
  /** Dots per millimetre of the printer the preview stands for. */
  dpmm: number;
  /** Draw the Bindex mark (default true). */
  showMark?: boolean;
  /** Average glyph advance over ^A0N width, used for each line's width (default 0.60). */
  glyphWidthRatio?: number;
  /** A printer's QR module size override; the template's own when omitted. */
  qrMagnification?: number | null;
}

/**
 * Where the text baseline sits below a line's ^FO y, as a fraction of its
 * height h. ^FO gives the top of the glyph cell; SVG positions the baseline.
 * The value approximates the printer font and is not calibrated.
 */
export const TEXT_BASELINE_RATIO = 0.78;

/** The font stack: a bold condensed sans, like the printer's resident font. */
export const FONT_STACK =
  "'Barlow Condensed','Roboto Condensed','Arial Narrow','Helvetica Neue',Arial,sans-serif";

/** The SVG baseline y for a line whose ^FO y and height are given. */
export const textBaselineY = (y: number, h: number): number =>
  y + Math.round(h * TEXT_BASELINE_RATIO);

const escapeXml = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

/** Dark modules as one path, merging horizontal runs. */
function qrPath(
  modules: boolean[][],
  x: number,
  y: number,
  magnification: number,
): string {
  const parts: string[] = [];
  modules.forEach((row, r) => {
    let c = 0;
    while (c < row.length) {
      if (!row[c]) {
        c += 1;
        continue;
      }
      let end = c;
      while (end < row.length && row[end]) end += 1;
      const w = (end - c) * magnification;
      parts.push(
        `M${x + c * magnification} ${y + r * magnification}h${w}v${magnification}h${-w}z`,
      );
      c = end;
    }
  });
  return parts.join("");
}

/**
 * Draws a label as an SVG string. The viewBox is in printer dots; the caller
 * sets the physical size (35mm x 15mm). Elements sit where the ZPL puts them:
 * the QR modules as one path at the QR's origin, each text line at its
 * template position (x, and a baseline derived from the ^FO y) with
 * textLength so its width matches the dot budget, and the mark drawn from its
 * 8 x 8 construction.
 */
export function renderLabelSvg(
  template: LabelTemplate,
  data: FittedLabel,
  options: RenderOptions,
): string {
  const layout = layoutFor(template, {
    dpmm: options.dpmm,
    qrMagnification: options.qrMagnification,
  });
  const ratio = options.glyphWidthRatio ?? DEFAULT_GLYPH_WIDTH_RATIO;
  const fit = checkQrPayload(data.qrPayload, layout);
  if (!fit.ok) {
    throw new RangeError(`The QR payload cannot be printed: ${fit.fit}`);
  }
  const version = qrVersionFor(fit.length) ?? 3;
  const matrix = qrMatrix(data.qrPayload, version);
  const fields = resolveFields(layout, data.tier);

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width} ${layout.height}" role="img" aria-label="${escapeXml(data.lines.filter(Boolean).join(", "))}">`,
  );
  out.push(
    `<rect data-field="paper" x="0" y="0" width="${layout.width}" height="${layout.height}" fill="#fff"/>`,
  );
  out.push(
    `<path data-field="qr" fill="#000" shape-rendering="crispEdges" d="${qrPath(matrix.modules, layout.qr.x, layout.qr.y, fit.magnification)}"/>`,
  );
  fields.forEach((field, index) => {
    const text = data.lines[index] ?? "";
    if (text === "") return;
    const length = Array.from(text).length;
    const textLength = Math.max(1, Math.round(length * ratio * field.w));
    out.push(
      `<text data-field="${field.id}" x="${field.x}" y="${textBaselineY(field.y, field.h)}" xml:space="preserve" font-family="${FONT_STACK}" font-weight="700" font-stretch="condensed" font-size="${field.h}" textLength="${textLength}" lengthAdjust="spacingAndGlyphs" fill="#000">${escapeXml(text)}</text>`,
    );
  });
  if (options.showMark ?? true) {
    out.push(
      `<path data-field="mark" fill="#000" shape-rendering="crispEdges" d="${markPath(layout.mark.x, layout.mark.y, markDotsPerUnit(layout.dpmm))}"/>`,
    );
  }
  out.push("</svg>");
  return out.join("\n");
}
