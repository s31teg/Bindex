/**
 * The description of a storage box or a bag (design-spec amendment 44): the
 * first line of its notes, printed on line 2 of its 35 × 15 mm label. Pure
 * words and numbers for the add sheets and the Edit panel; nothing here touches
 * the database or the DOM.
 */

import { labelLineCut } from "@/lib/bags";
import { charBudget } from "@/lib/labels/fit";
import {
  DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
  PLACE_TEMPLATE,
} from "@/lib/labels/templates";

/**
 * How many characters of a description fit on the 35 × 15 mm label's second
 * line on a printer with this glyph ratio: 17 at 0.60, 18 at 0.56 (a new
 * printer's default).
 */
export function descriptionChars(
  glyphWidthRatio: number = DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
): number {
  const size = PLACE_TEMPLATE.fields[1]?.sizes[0];
  if (!size) throw new RangeError("The place template has no path line");
  return charBudget(size, glyphWidthRatio);
}

/** What the sheets say when the page does not know the printer: a new printer's number. */
export const DEFAULT_DESCRIPTION_CHARS = descriptionChars();

/** Under the Description field of the add sheets. */
export function descriptionHelp(chars: number): string {
  return `Printed on its label under the name. ${chars} characters fit on a 35 × 15 mm label.`;
}

/** Under Notes in Edit, for a storage box or a bag. */
export function notesHelp(kind: "storage_box" | "bag", chars: number): string {
  const example = kind === "storage_box" ? "Cables and cards" : "USB cables";
  const where = kind === "storage_box" ? "its labels" : "its label";
  return `The first line is its description, for example ${example}: it shows beside the name and prints on ${where}. ${chars} characters fit on a 35 × 15 mm label. Later lines are notes for you.`;
}

/** "Its 35 × 15 mm label prints “USB CABLES AND A..”." while the text is cut; null while it fits. */
export function cutHint(text: string, chars: number): string | null {
  const cut = labelLineCut(text, chars);
  return cut === null ? null : `Its 35 × 15 mm label prints “${cut}”.`;
}

/** The first line of a block of notes, which is what a label prints. */
export function firstLineOf(notes: string): string {
  return notes.split("\n")[0] ?? "";
}

export const DESCRIPTION_PLACEHOLDER = {
  storage_box: "Cables and cards",
  bag: "USB cables",
} as const;
