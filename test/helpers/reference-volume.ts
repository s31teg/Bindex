/**
 * The insert's volume worked out from the written description of the shape
 * (insert-spec: the side profile, the rounded front corners, the rounded back
 * edge of the shelf, the base chamfer, the label pocket), reading the
 * sixteen raw parameter names and nothing from the site's own modules. It
 * shares no code and no constants with the mesh builder, so a value read
 * wrongly there (a pocket depth, a radius) shows up as a different volume.
 *
 * Method: the height of the solid at (x, y) is the top of the side profile
 * (lowered inside the pocket) minus the bottom (the chamfer, a function of
 * the distance to the footprint's outline). The volume is the integral of
 * that over the footprint, summed over columns of x, each column integrated
 * with Simpson's rule in pieces that end where the height jumps.
 */

export type RawValues = Record<string, number>;

type Segment = { ax: number; ay: number; bx: number; by: number };

function distanceToSegment(px: number, py: number, s: Segment): number {
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - s.ax) * dx + (py - s.ay) * dy) / len2;
  t = Math.min(1, Math.max(0, t));
  return Math.hypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

/** Distance to a quarter circle of radius r about (cx, cy) that bulges away from (qx, qy) direction (sx, sy). */
function distanceToQuarterArc(
  px: number,
  py: number,
  cx: number,
  cy: number,
  r: number,
  sx: number,
  sy: number,
): number {
  const ux = (px - cx) * sx;
  const uy = (py - cy) * sy;
  if (ux >= 0 && uy >= 0) return Math.abs(Math.hypot(ux, uy) - r);
  // Outside the arc's quarter the nearest point is one of its two ends.
  return Math.min(
    Math.hypot(px - (cx + sx * r), py - cy),
    Math.hypot(px - cx, py - (cy + sy * r)),
  );
}

export function referenceVolume(v: RawValues, step = 0.1): number {
  const width = v.box_in_w - 2 * v.fit_clear;
  const height = v.box_in_h - v.top_drop;
  const shelf = v.label_h + 2 * v.label_clear + 2 * v.label_margin;
  const half = width / 2;
  const depth = shelf + v.scoop_r;
  const scoopCentreY = shelf + v.scoop_r;
  const r = v.corner_r;
  const c = v.base_chamfer;
  const f = v.top_fillet;
  const R = v.scoop_r;

  // The footprint's outline: the front edge, the two sides, the two corner arcs.
  const pieces: Segment[] = [
    { ax: -(half - r), ay: 0, bx: half - r, by: 0 },
    { ax: half, ay: r, bx: half, by: depth },
    { ax: -half, ay: r, bx: -half, by: depth },
  ];
  const inward = (x: number, y: number): number => {
    let d = Infinity;
    for (const s of pieces) d = Math.min(d, distanceToSegment(x, y, s));
    if (r > 0) {
      d = Math.min(
        d,
        distanceToQuarterArc(x, y, half - r, r, r, 1, -1),
        distanceToQuarterArc(x, y, -(half - r), r, r, -1, -1),
      );
    }
    return d;
  };
  const bottom = (x: number, y: number) => Math.max(0, c - inward(x, y));

  // The pocket: a rounded rectangle, label plus the oversize each side.
  const pocketHalfW = v.label_w / 2 + v.label_clear;
  const pocketFront = v.label_margin;
  const pocketBack = v.label_margin + v.label_h + 2 * v.label_clear;
  const pocketR = v.label_corner_r;
  const inPocket = (x: number, y: number) => {
    if (v.label_recess <= 0) return false;
    const ax = Math.abs(x);
    if (ax > pocketHalfW || y < pocketFront || y > pocketBack) return false;
    const qx = Math.max(0, ax - (pocketHalfW - pocketR));
    const qy = Math.max(
      0,
      pocketFront + pocketR - y,
      y - (pocketBack - pocketR),
    );
    return qx * qx + qy * qy <= pocketR * pocketR;
  };

  const top = (x: number, y: number) => {
    if (y <= shelf - f)
      return inPocket(x, y) ? height - v.label_recess : height;
    if (y <= shelf) {
      const dy = y - (shelf - f);
      return height - f + Math.sqrt(Math.max(0, f * f - dy * dy));
    }
    const dy = y - scoopCentreY;
    return R - Math.sqrt(Math.max(0, R * R - dy * dy));
  };

  const columns = Math.max(8, Math.ceil((2 * half) / step));
  const dx = (2 * half) / columns;
  let volume = 0;
  for (let i = 0; i < columns; i++) {
    const x = -half + (i + 0.5) * dx;
    const ax = Math.abs(x);
    const toCorner = ax - (half - r);
    const front =
      r > 0 && toCorner > 0
        ? r - Math.sqrt(Math.max(0, r * r - toCorner * toCorner))
        : 0;
    const breaks = [front, shelf - f, shelf, depth];
    if (v.label_recess > 0 && ax <= pocketHalfW) {
      const t = Math.max(0, ax - (pocketHalfW - pocketR));
      const bite =
        pocketR > 0
          ? pocketR - Math.sqrt(Math.max(0, pocketR * pocketR - t * t))
          : 0;
      breaks.push(pocketFront + bite, pocketBack - bite);
    }
    breaks.sort((a, b) => a - b);
    let column = 0;
    for (let k = 0; k + 1 < breaks.length; k++) {
      const lo = Math.max(breaks[k], front);
      const hi = breaks[k + 1];
      if (hi - lo < 1e-12) continue;
      const n = 2 * Math.max(2, Math.ceil((hi - lo) / step / 2));
      const h = (hi - lo) / n;
      const e = Math.min(1e-9, h / 4);
      const g = (y: number) => Math.max(0, top(x, y) - bottom(x, y));
      let sum = g(lo + e) + g(hi - e);
      for (let m = 1; m < n; m++) sum += (m % 2 === 1 ? 4 : 2) * g(lo + m * h);
      column += (sum * h) / 3;
    }
    volume += column * dx;
  }
  return volume;
}
