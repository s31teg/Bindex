import { extractCode } from "@/lib/codes";
import {
  centreOf,
  outlineSize,
  type Point,
  pointInRect,
  type Rect,
} from "./geometry";

/**
 * What one reading of the camera shows. The rules, in order:
 *
 *  1. Only a code whose centre is inside the square counts.
 *  2. A Bindex label in the square comes before any other kind of code; a
 *     product barcode is a candidate only when no label is in the square.
 *
 * Which candidate is taken, and when, is decided over several readings (see
 * decide.ts): one reading alone never takes anything.
 */

/** The identity of a code: a Bindex label by its short code, anything else by its text. */
export function codeKey(value: string): string {
  return extractCode(value) ?? value.trim();
}

/** A code as read, with its outline already in view pixels. */
export type ReadCode = {
  value: string;
  /** The four corners, in view pixels. */
  points: Point[];
};

export type Placed<T extends ReadCode = ReadCode> = T & {
  key: string;
  /** The short code of a Bindex label, else null. */
  label: string | null;
  centre: Point;
  /** The edge of the square with the outline's area, in view pixels. */
  size: number;
  inSquare: boolean;
};

export type Sighting<T extends ReadCode = ReadCode> = {
  /** Every distinct code, in the order read. */
  placed: Placed<T>[];
  /** The codes in the square that could be taken: labels first, else other codes. */
  candidates: Placed<T>[];
};

/** Labels first: a barcode is a candidate only when no label is among them. */
export function pickCandidates<T extends { label: string | null }>(
  inSquare: readonly T[],
): T[] {
  const labels = inSquare.filter((code) => code.label !== null);
  return labels.length > 0 ? labels : [...inSquare];
}

/**
 * Sorts the codes of one reading. The same code twice (two stickers of one
 * label) is one code, taken from the copy that is inside the square. A square
 * without size (a box that is not measured yet) holds nothing.
 */
export function classify<T extends ReadCode>(
  codes: readonly T[],
  square: Rect,
): Sighting<T> {
  const usable = square.width > 0 && square.height > 0;
  const byKey = new Map<string, Placed<T>>();
  for (const code of codes) {
    if (!code.value.trim()) continue;
    const centre = centreOf(code.points);
    const placed: Placed<T> = {
      ...code,
      key: codeKey(code.value),
      label: extractCode(code.value),
      centre,
      size: outlineSize(code.points),
      inSquare: usable && pointInRect(centre, square),
    };
    const before = byKey.get(placed.key);
    if (!before || (!before.inSquare && placed.inSquare)) {
      byKey.set(placed.key, placed);
    }
  }
  const placed = [...byKey.values()];
  return {
    placed,
    candidates: pickCandidates(placed.filter((code) => code.inSquare)),
  };
}
