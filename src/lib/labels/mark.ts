/**
 * The Bindex mark: a bin seen from the side with one part in it, built on an
 * 8 x 8 grid of units. It is the one source for the SVG preview and the ZPL
 * graphic, so they cannot drift apart.
 *
 * Construction (units, origin top left): a back wall 2 units wide and the full
 * height; a floor 2 units high and the full width; a front wall 2 units wide
 * starting at row 3; a 2 x 2 module at column 3, row 3.
 */

export const MARK_UNITS = 8;

export interface UnitRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MARK_RECTS: readonly UnitRect[] = [
  { x: 0, y: 0, w: 2, h: 8 }, // back wall
  { x: 0, y: 6, w: 8, h: 2 }, // floor
  { x: 6, y: 3, w: 2, h: 5 }, // front wall, from row 3
  { x: 3, y: 3, w: 2, h: 2 }, // the module
];

/** The mark as a bitmap of dots: rows of booleans, true is black. */
export function markBitmap(dotsPerUnit: number): boolean[][] {
  if (!Number.isInteger(dotsPerUnit) || dotsPerUnit < 1) {
    throw new RangeError(`Invalid dots per unit ${dotsPerUnit}`);
  }
  const size = MARK_UNITS * dotsPerUnit;
  const rows: boolean[][] = [];
  for (let y = 0; y < size; y += 1) {
    const row: boolean[] = [];
    for (let x = 0; x < size; x += 1) {
      const ux = Math.floor(x / dotsPerUnit);
      const uy = Math.floor(y / dotsPerUnit);
      row.push(
        MARK_RECTS.some(
          (r) => ux >= r.x && ux < r.x + r.w && uy >= r.y && uy < r.y + r.h,
        ),
      );
    }
    rows.push(row);
  }
  return rows;
}

/** SVG path data for the mark's rectangles at (x, y) with this many dots per unit. */
export function markPath(x: number, y: number, dotsPerUnit: number): string {
  return MARK_RECTS.map((r) => {
    const rx = x + r.x * dotsPerUnit;
    const ry = y + r.y * dotsPerUnit;
    const w = r.w * dotsPerUnit;
    const h = r.h * dotsPerUnit;
    return `M${rx} ${ry}h${w}v${h}h${-w}z`;
  }).join("");
}
