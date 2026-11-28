import { cx } from "@/components/ui/cx";

/**
 * The browser-print sheet: each label is the SVG from previewFor at exactly
 * 35 mm x 15 mm, one per page. The CSS is a plain string so a test can check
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
}: {
  labels: readonly SheetLabel[];
  className?: string;
}) {
  return (
    <>
      <style>{PRINT_CSS}</style>
      <div className={cx("bx-sheet", className)}>
        {labels.map((label) => (
          <div key={label.key} className="bx-label">
            {/* biome-ignore lint/performance/noImgElement: an inline SVG data URI; next/image adds nothing */}
            <img
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(label.svg)}`}
              alt={label.alt}
              width="35mm"
              height="15mm"
            />
          </div>
        ))}
      </div>
    </>
  );
}
