import { cx } from "@/components/ui/cx";
import type { LabelSize } from "@/lib/labels/sizes";

/**
 * The browser-print sheet: each label is the SVG from previewFor at exactly
 * 35 mm x 15 mm (or 50 mm x 40 mm, see PRINT_CSS_LARGE), one per page. The CSS is a plain string so a test can check
 * it. On paper only the sheet is drawn: everything on the page that neither
 * contains nor is inside it is hidden, and the ancestors lose their layout
 * (padding, heights, flex), so no blank page follows the last label.
 */
export const PRINT_CSS = `
@page { size: 35mm 15mm; margin: 0; }
.bx-sheet { display: flex; flex-wrap: wrap; gap: 16px; }
.bx-label { box-sizing: content-box; width: 35mm; height: 15mm; overflow: hidden; background: var(--label-paper); border: 1px solid var(--wall); }
.bx-label img { display: block; width: 35mm; height: 15mm; }
@media print {
  html { color-scheme: light; }
  body *:not(:has(.bx-sheet)):not(.bx-sheet):not(.bx-sheet *) { display: none !important; }
  :has(.bx-sheet):not(.bx-sheet) { display: block !important; position: static !important; width: auto !important; height: auto !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; border: 0 !important; overflow: visible !important; transform: none !important; background: transparent !important; }
  .bx-sheet { display: block !important; margin: 0; padding: 0; }
  .bx-label { border: 0 !important; margin: 0; break-after: page; page-break-after: always; }
  .bx-label:last-child { break-after: auto; page-break-after: auto; }
}
`;

/**
 * The same sheet for the 50 × 40 mm label: PRINT_CSS with 35mm and 15mm
 * replaced by 50mm and 40mm everywhere (the page size, the label and its
 * image). Nothing else differs.
 */
export const PRINT_CSS_LARGE = PRINT_CSS.replaceAll("35mm", "50mm").replaceAll(
  "15mm",
  "40mm",
);

/** The print CSS of a label size. */
export function printCssFor(size: LabelSize): string {
  return size === "50x40" ? PRINT_CSS_LARGE : PRINT_CSS;
}

export type SheetLabel = {
  /** A key for the page: unique per printed label. */
  key: string;
  /** renderLabelSvg's output (viewBox only; sized here). */
  svg: string;
  /** The printed lines, for the image's alt text. */
  alt: string;
};

export function PrintSheet({
  labels,
  className,
  size = "35x15",
}: {
  labels: readonly SheetLabel[];
  className?: string;
  /** The size of every label on the sheet. */
  size?: LabelSize;
}) {
  const large = size === "50x40";
  return (
    <>
      <style>{printCssFor(size)}</style>
      <div className={cx("bx-sheet", className)}>
        {labels.map((label) => (
          <div key={label.key} className="bx-label">
            {/* biome-ignore lint/performance/noImgElement: an inline SVG data URI; next/image adds nothing */}
            <img
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(label.svg)}`}
              alt={label.alt}
              width={large ? "50mm" : "35mm"}
              height={large ? "40mm" : "15mm"}
            />
          </div>
        ))}
      </div>
    </>
  );
}
