import { LabelPreview } from "@/components/label-preview";
import type { PrinterView } from "@/components/printing/types";
import { Card } from "@/components/ui";
import {
  buildLabelUrl,
  fitLabel,
  PART_TEMPLATE,
  partLabel,
} from "@/lib/labels";

/** The code of the part label drawn on the settings page: an example, it opens nothing. */
const SAMPLE_CODE = "7K2Q9X";

/**
 * The part label as this printer would print it, so a change to the size, the
 * text width or the symbols can be judged before a test label is spent. It is
 * drawn from the sample part, with the printer's own resolution and fitting
 * settings. Shown from 1024 px, where the page has room beside nothing else.
 */
export function PreviewCard({
  printer,
  baseUrl,
}: {
  printer: PrinterView;
  baseUrl: string | null;
}) {
  const text = partLabel({
    spec: "M3×5×4",
    name: "Heat-set insert",
    material: "Brass",
  });
  const data = fitLabel({
    template: PART_TEMPLATE,
    text,
    qrPayload: buildLabelUrl(
      baseUrl ?? "https://bindex.example.com",
      SAMPLE_CODE,
    ),
    options: {
      asciiFold: printer.asciiFold,
      glyphWidthRatio: printer.glyphWidthRatio,
    },
  });
  return (
    <Card eyebrow="Label preview" className="hidden lg:flex">
      <LabelPreview
        template={PART_TEMPLATE}
        data={data}
        dpmm={printer.dpmm}
        glyphWidthRatio={printer.glyphWidthRatio}
        caption={`Part label · ${printer.labelWidthMm}×${printer.labelHeightMm} mm`}
      />
    </Card>
  );
}
