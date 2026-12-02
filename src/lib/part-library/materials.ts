import type { PartMaterial } from "@/lib/part-picture";
import { normaliseLine } from "./text";

/**
 * The materials a part of the library may name, each with the
 * finish Bindex draws it in. A name outside this list is refused (check 6), so
 * the list and the engine cannot disagree: materials.test.ts asks `partDrawing`
 * for every entry. A material is added here, in Bindex, and the site copies it.
 *
 * "Aluminium" reads as steel and "Neodymium" draws nothing for a screw (it is
 * what makes Bindex draw a magnet from its name), so neither is on the list.
 */
export type MaterialEntry = {
  name: string;
  /** The finish Bindex draws it in, or null when Bindex draws no picture in it. */
  finish: PartMaterial | null;
  /** The note shown beside the name in the form's list. */
  note: string;
};

export const MATERIALS: readonly MaterialEntry[] = [
  { name: "Steel", finish: "steel", note: "Plain or alloy steel, any grade." },
  { name: "Stainless A2", finish: "steel", note: "Stainless steel A2 (304)." },
  { name: "Stainless A4", finish: "steel", note: "Stainless steel A4 (316)." },
  {
    name: "Steel, zinc plated",
    finish: "steel",
    note: "Bright or clear zinc.",
  },
  {
    name: "Nickel plated",
    finish: "steel",
    note: "Nickel-plated steel, or a nickel-plated magnet.",
  },
  {
    name: "Black oxide",
    finish: "black",
    note: "Black oxide, black zinc or black alloy steel.",
  },
  { name: "Brass", finish: "brass", note: "Brass." },
  {
    name: "Nylon",
    finish: null,
    note: "Nylon (polyamide). Bindex draws no picture in nylon.",
  },
];

/** The entry with exactly this name (after NFKC, one-space whitespace and trimming), or undefined. */
export function materialByName(name: string): MaterialEntry | undefined {
  const wanted = normaliseLine(name);
  return MATERIALS.find((entry) => entry.name === wanted);
}
