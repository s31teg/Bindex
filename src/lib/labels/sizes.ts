import { LARGE_TEMPLATES } from "./large";
import {
  getTemplate,
  type LabelTemplate,
  type TemplateKind,
} from "./templates";

/** The two label sizes: the 35 x 15 mm label and the 50 x 40 mm label. */
export const LABEL_SIZES = ["35x15", "50x40"] as const;
export type LabelSize = (typeof LABEL_SIZES)[number];

const KINDS: readonly TemplateKind[] = ["part", "place", "tool"];

/** The size as it is written in running text: "35 × 15 mm". */
export function sizeWords(size: LabelSize): string {
  return size === "50x40" ? "50 × 40 mm" : "35 × 15 mm";
}

/**
 * What a printer's status strip says about its label. With two sizes on, it is
 * the roll the owner said is in ("50 × 40 mm roll"): the stored media size is
 * the 35 x 15 mm one and would contradict it. Otherwise (`roll` null) the
 * stored size, as ever.
 */
export function sizeLine(
  widthMm: number,
  heightMm: number,
  roll: LabelSize | null,
): string {
  return roll ? `${sizeWords(roll)} roll` : `${widthMm}×${heightMm} mm`;
}

/** The layout (at 8 dots/mm) of a kind at a size. */
export function templateFor(
  kind: TemplateKind,
  size: LabelSize,
): LabelTemplate {
  return size === "50x40" ? LARGE_TEMPLATES[kind] : getTemplate(kind);
}

/**
 * What a print job records in `label_print_jobs.template`: the kind for a
 * 35 x 15 mm label (`part`), the kind with a size suffix for a 50 x 40 mm one
 * (`part-50x40`).
 */
export function jobTemplate(kind: TemplateKind, size: LabelSize): string {
  return size === "35x15" ? kind : `${kind}-${size}`;
}

/** The kind and size of a recorded job template. Unknown text is no kind at 35 × 15 mm. */
export function parseJobTemplate(text: string): {
  kind: TemplateKind | null;
  size: LabelSize;
} {
  for (const kind of KINDS) {
    if (text === kind) return { kind, size: "35x15" };
    if (text === `${kind}-50x40`) return { kind, size: "50x40" };
  }
  return { kind: null, size: "35x15" };
}
