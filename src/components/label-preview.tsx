import { cx } from "@/components/ui/cx";
import type { FittedLabel } from "@/lib/labels/fit";
import { type LabelSize, sizeWords } from "@/lib/labels/sizes";
import { renderLabelSvg } from "@/lib/labels/svg";
import type { Dpmm, LabelTemplate } from "@/lib/labels/templates";

export type LabelPreviewProps = {
  /** The template the label was fitted to (PART_TEMPLATE, PLACE_TEMPLATE, TOOL_TEMPLATE). */
  template: LabelTemplate;
  /** The label, already fitted: lines, tier and QR payload. Nothing is fetched here. */
  data: FittedLabel;
  /** Dots per millimetre of the printer; the template's own when left out. */
  dpmm?: Dpmm;
  /**
   * The glyph advance ratio the label was fitted with: the printer's
   * `glyphWidthRatio`, or DEFAULT_PRINTER_GLYPH_WIDTH_RATIO when no printer is
   * set up. It must be the ratio passed to fitLabel, or a line fitted for a
   * narrower font is drawn wider than it prints. Left out, the budget
   * reference (0.6) is used, which matches a label fitted without options.
   */
  glyphWidthRatio?: number;
  /** Draw the Bindex mark (default true). */
  showMark?: boolean;
  /**
   * For two previews side by side: the frame shrinks with its figure instead
   * of overflowing it by its border, so both fit one row at one scale.
   */
  fit?: boolean;
  /**
   * The label's size, for the caption: "50 × 40 mm". Left out, the caption is
   * worked out from the template and `dpmm`.
   */
  size?: LabelSize;
  /** Copies to print, for the caption. */
  copies?: number;
  /** Replaces the caption, for "Sending to ZD420d…". */
  caption?: string;
  className?: string;
};

/** The true size of the label in millimetres, for the caption. */
export function labelSizeMm(template: LabelTemplate, dpmm: number) {
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    width: round(template.width / dpmm),
    height: round(template.height / dpmm),
  };
}

/**
 * The label drawn by renderLabelSvg at 280 × 120 CSS px (one px per printer
 * dot at 8 dots/mm), pure black on label-paper (always white, a token) in both themes, framed by a 1 px
 * line border with radius 10 and captioned with its true size. The drawing
 * is an <img> of the SVG, so its alt text names the printed lines.
 */
export function LabelPreview({
  template,
  data,
  dpmm,
  glyphWidthRatio,
  showMark,
  fit = false,
  size: labelSize,
  copies,
  caption,
  className,
}: LabelPreviewProps) {
  const dots = dpmm ?? template.dpmm;
  const svg = renderLabelSvg(template, data, {
    dpmm: dots,
    glyphWidthRatio,
    showMark,
  });
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const size = labelSizeMm(template, dots);
  const text =
    caption ??
    `${labelSize ? sizeWords(labelSize) : `${size.width} × ${size.height} mm`}${
      copies === undefined
        ? ""
        : ` · ${copies} ${copies === 1 ? "copy" : "copies"}`
    }`;
  const alt = `Label: ${data.lines.filter(Boolean).join(", ")}`;
  return (
    <figure className={cx("m-0 flex flex-col items-start gap-2", className)}>
      <span
        className={`${fit ? "box-border" : "box-content"} block max-w-full flex-none overflow-hidden rounded-lg border border-line bg-label-paper`}
      >
        {/* biome-ignore lint/performance/noImgElement: an inline SVG data URI; next/image adds nothing */}
        <img
          src={src}
          alt={alt}
          width={template.width}
          height={template.height}
          className="block h-auto max-w-full"
        />
      </span>
      <figcaption className="type-caption text-muted">{text}</figcaption>
    </figure>
  );
}
