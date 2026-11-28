import { extractCode } from "@/lib/codes";
import { centreOf, type Point, pointInRect, type Rect } from "./geometry";

/**
 * What one reading of the camera shows, and which code (if any) may be taken
 * by itself. The rule, in order:
 *
 *  1. Only a code whose centre is inside the square counts.
 *  2. A Bindex label in the square comes before any other kind of code; a
 *     product barcode is considered only when no label is in the square.
 *  3. Exactly one candidate is the target. Two or more are never guessed.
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
  inSquare: boolean;
};

/** What a code is to the screen. */
export type MarkerRole =
  /** The one that will be taken. */
  | "found"
  /** In the square but not the one: several are there, or a barcode next to a label. */
  | "square"
  /** Outside the square: shown, tapped to take, never taken by itself. */
  | "outside";

export type Sighting<T extends ReadCode = ReadCode> = {
  /** Every distinct code, in the order read. */
  placed: Placed<T>[];
  /** The code to take by itself, or null. */
  target: Placed<T> | null;
  /** How many candidates the square holds (labels first, else other codes). */
  candidates: number;
  roleOf: (code: Placed<T>) => MarkerRole;
};

/**
 * Sorts the codes of one reading. The same code twice (two stickers of one
 * label) is one code, taken from the copy that is inside the square.
 */
export function classify<T extends ReadCode>(
  codes: readonly T[],
  square: Rect,
): Sighting<T> {
  const byKey = new Map<string, Placed<T>>();
  for (const code of codes) {
    if (!code.value.trim()) continue;
    const centre = centreOf(code.points);
    const placed: Placed<T> = {
      ...code,
      key: codeKey(code.value),
      label: extractCode(code.value),
      centre,
      inSquare: pointInRect(centre, square),
    };
    const before = byKey.get(placed.key);
    if (!before || (!before.inSquare && placed.inSquare)) {
      byKey.set(placed.key, placed);
    }
  }
  const all = [...byKey.values()];
  const inside = all.filter((code) => code.inSquare);
  const labels = inside.filter((code) => code.label !== null);
  const candidates = labels.length > 0 ? labels : inside;
  const target = candidates.length === 1 ? (candidates[0] ?? null) : null;
  return {
    placed: all,
    target,
    candidates: candidates.length,
    roleOf: (code) => {
      if (target && code.key === target.key) return "found";
      return code.inSquare ? "square" : "outside";
    },
  };
}

/**
 * The two-readings rule: a code is taken only when two readings in a row agree
 * on it, so a glimpse while the phone moves is not taken. `previous` is the
 * candidate of the reading before (null when it had none).
 */
export function agree(
  previous: string | null,
  target: string | null,
): { candidate: string | null; confirmed: boolean } {
  return {
    candidate: target,
    confirmed: target !== null && target === previous,
  };
}
