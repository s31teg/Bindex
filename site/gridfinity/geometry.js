// @ts-check
/**
 * The Gridfinity bin as one closed triangle mesh, made without a solid
 * modeller: every surface is a band between two closed loops (rounded
 * rectangles at a height), so neighbouring surfaces share their vertices and
 * the mesh has no gaps.
 *
 * Going round the bin's section: up the outside wall, over the stacking lip,
 * down the inside past the label shelf to the floor. Under the body, each
 * grid unit has a foot, and the flat underside between the feet is filled
 * unit by unit.
 */
import {
  BASE_HEIGHT,
  CLEARANCE,
  deriveValues,
  FLOOR_Z,
  LIP_HEIGHT,
  LIP_REACH,
  OUTER_RADIUS,
  PITCH,
} from "./params.js";

/** Straight pieces in a quarter-circle corner. */
const ARC_STEPS = 8;
/** Points closer than this are one vertex. */
const WELD = 1e-6;
/** A triangle with less area than this (mm², doubled) is left out. */
const FLAT = 1e-9;

/** The stacking lip's section, from the top down: [down from the top, in from the outside]. */
const LIP_STEPS = [
  [1.9, 1.9],
  [3.7, 1.9],
  [LIP_HEIGHT, LIP_REACH],
];
/** A foot's section, from the bottom up: [height, in from the foot's top outline]. */
const FOOT_STEPS = [
  [0, 2.95],
  [0.8, 2.15],
  [2.6, 2.15],
  [BASE_HEIGHT, 0],
];

/**
 * @typedef {import("./params.js").BinValues} BinValues
 * @typedef {[number, number, number]} P3
 *
 * @typedef {Object} Mesh
 * @property {Float64Array} positions  x, y, z of each vertex, millimetres.
 * @property {Uint32Array} indices     Three vertex numbers per triangle, anticlockwise seen from outside.
 * @property {number} vertexCount
 * @property {number} triangleCount
 * @property {BinValues} values
 *
 * @typedef {Object} Loop  A rounded rectangle at one height, anticlockwise seen from above.
 * @property {P3[][]} arcs   Four corners (front-left, front-right, back-right, back-left), each ARC_STEPS + 1 points.
 * @property {P3[][]} sides  The extra points on the four straight sides (front, right, back, left), in the loop's direction.
 */

/**
 * @param {number} z
 * @param {number} x0 @param {number} x1 @param {number} y0 @param {number} y1
 * @param {number} r
 * @param {number[][]} [extras]  For each side, coordinates of extra points (x for front and back, y for right and left), in the loop's direction.
 * @returns {Loop}
 */
function makeLoop(z, x0, x1, y0, y1, r, extras = [[], [], [], []]) {
  const centres = [
    [x0 + r, y0 + r],
    [x1 - r, y0 + r],
    [x1 - r, y1 - r],
    [x0 + r, y1 - r],
  ];
  /** @type {P3[][]} */
  const arcs = centres.map(([cx, cy], k) => {
    /** @type {P3[]} */
    const points = [];
    for (let j = 0; j <= ARC_STEPS; j++) {
      const a = Math.PI + (k + j / ARC_STEPS) * (Math.PI / 2);
      // The ends are exact, so that a straight side is straight.
      const c =
        j === 0 || j === ARC_STEPS ? Math.round(Math.cos(a)) : Math.cos(a);
      const s =
        j === 0 || j === ARC_STEPS ? Math.round(Math.sin(a)) : Math.sin(a);
      points.push([cx + r * c, cy + r * s, z]);
    }
    return points;
  });
  /** @type {P3[][]} */
  const sides = [
    extras[0].map((x) => /** @type {P3} */ ([x, y0, z])),
    extras[1].map((y) => /** @type {P3} */ ([x1, y, z])),
    extras[2].map((x) => /** @type {P3} */ ([x, y1, z])),
    extras[3].map((y) => /** @type {P3} */ ([x0, y, z])),
  ];
  return { arcs, sides };
}

/** Every point of a loop, in order. @param {Loop} loop @returns {P3[]} */
function flatten(loop) {
  /** @type {P3[]} */
  const out = [];
  for (let k = 0; k < 4; k++) {
    // An arc's last point is the next side's start; the next arc's first
    // point ends that side.
    out.push(...loop.arcs[k], ...loop.sides[k]);
  }
  return out;
}

/** Collects welded vertices and triangles. */
function makeBuilder() {
  /** @type {number[]} */
  const positions = [];
  /** @type {number[]} */
  const indices = [];
  /** @type {Map<string, number>} */
  const seen = new Map();
  const q = (/** @type {number} */ n) => Math.round(n / WELD);

  /** @param {P3} p */
  function vertex(p) {
    const key = `${q(p[0])},${q(p[1])},${q(p[2])}`;
    let id = seen.get(key);
    if (id === undefined) {
      id = positions.length / 3;
      positions.push(p[0], p[1], p[2]);
      seen.set(key, id);
    }
    return id;
  }

  /** @param {P3} a @param {P3} b @param {P3} c */
  function tri(a, b, c) {
    const ia = vertex(a);
    const ib = vertex(b);
    const ic = vertex(c);
    if (ia === ib || ib === ic || ia === ic) return;
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const area2 = Math.hypot(
      uy * vz - uz * vy,
      uz * vx - ux * vz,
      ux * vy - uy * vx,
    );
    if (area2 < FLAT) return;
    indices.push(ia, ib, ic);
  }

  /** A triangle in a level plane, turned to face down. @param {P3} a @param {P3} b @param {P3} c */
  function triDown(a, b, c) {
    const up = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (up > 0) tri(a, c, b);
    else tri(a, b, c);
  }

  return { positions, indices, tri, triDown };
}

/**
 * The band between two loops: from `a` to `b` along the bin's section, with
 * the outside on the right of that direction when the loops run anticlockwise.
 * Corners pair point with point; a straight side may carry different extra
 * points in each loop, so the two rows are stitched in step.
 * @param {ReturnType<typeof makeBuilder>} m @param {Loop} a @param {Loop} b
 */
function band(m, a, b) {
  for (let k = 0; k < 4; k++) {
    const next = (k + 1) % 4;
    for (let j = 0; j < ARC_STEPS; j++) {
      m.tri(a.arcs[k][j], a.arcs[k][j + 1], b.arcs[k][j]);
      m.tri(a.arcs[k][j + 1], b.arcs[k][j + 1], b.arcs[k][j]);
    }
    const rowA = [a.arcs[k][ARC_STEPS], ...a.sides[k], a.arcs[next][0]];
    const rowB = [b.arcs[k][ARC_STEPS], ...b.sides[k], b.arcs[next][0]];
    // Sides 0 and 2 run along X, sides 1 and 3 along Y; 2 and 3 run backwards.
    const axis = k % 2;
    const sign = k < 2 ? 1 : -1;
    const at = (/** @type {P3} */ p) => sign * p[axis];
    let i = 0;
    let j = 0;
    while (i < rowA.length - 1 || j < rowB.length - 1) {
      const stepA =
        j === rowB.length - 1 ||
        (i < rowA.length - 1 && at(rowA[i + 1]) <= at(rowB[j + 1]));
      if (stepA) {
        m.tri(rowA[i], rowA[i + 1], rowB[j]);
        i++;
      } else {
        m.tri(rowA[i], rowB[j + 1], rowB[j]);
        j++;
      }
    }
  }
}

/**
 * The bin for a set of checked values.
 * @param {BinValues} values
 * @returns {Mesh}
 */
export function buildMesh(values) {
  const v = values;
  const d = deriveValues(v);
  const m = makeBuilder();
  const hw = d.out_w / 2;
  const hd = d.out_d / 2;
  const t = v.wall;
  const lip = v.lip === "yes";
  const half = (PITCH - CLEARANCE) / 2;
  const straight = half - OUTER_RADIUS;
  const radius = (/** @type {number} */ inset) =>
    Math.max(OUTER_RADIUS - inset, 0.5);

  /** The centres of the units along one axis. @param {number} n */
  const centres = (n) =>
    Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * PITCH);
  const xs = centres(v.grid_x);
  const ys = centres(v.grid_y);

  // --- The feet, and the underside of the body between them.
  for (const cx of xs) {
    for (const cy of ys) {
      const loops = FOOT_STEPS.map(([z, inset]) =>
        makeLoop(
          z,
          cx - half + inset,
          cx + half - inset,
          cy - half + inset,
          cy + half - inset,
          OUTER_RADIUS - inset,
        ),
      );
      const bottom = flatten(loops[0]);
      for (let i = 0; i < bottom.length; i++) {
        m.triDown(bottom[i], bottom[(i + 1) % bottom.length], [cx, cy, 0]);
      }
      for (let i = 0; i + 1 < loops.length; i++)
        band(m, loops[i], loops[i + 1]);

      // The unit's square at the top of the feet, cut to the bin's outline;
      // what the foot does not cover is the body's underside.
      const top = loops[loops.length - 1];
      /** @type {(P3 | null)[]} */
      const corners = [];
      for (let k = 0; k < 4; k++) {
        const sx = k === 0 || k === 3 ? -1 : 1;
        const sy = k < 2 ? -1 : 1;
        let x = cx + (sx * PITCH) / 2;
        let y = cy + (sy * PITCH) / 2;
        const edgeX = Math.abs(x) > hw;
        const edgeY = Math.abs(y) > hd;
        if (edgeX) x = sx * hw;
        if (edgeY) y = sy * hd;
        // At a corner of the bin the foot's corner is the bin's corner.
        corners.push(edgeX && edgeY ? null : [x, y, BASE_HEIGHT]);
      }
      for (let k = 0; k < 4; k++) {
        const corner = corners[k];
        if (corner) {
          for (let j = 0; j < ARC_STEPS; j++) {
            m.triDown(corner, top.arcs[k][j], top.arcs[k][j + 1]);
          }
        }
        const next = (k + 1) % 4;
        const from = top.arcs[k][ARC_STEPS];
        const to = top.arcs[next][0];
        const a = corner ?? from;
        const b = corners[next] ?? to;
        m.triDown(a, from, to);
        m.triDown(a, to, b);
      }
    }
  }

  // --- The outside wall. Its lowest loop carries the points where the feet
  // and the gaps between them meet the bin's outline.
  /** @param {number[]} cs */
  const along = (cs) => {
    /** @type {number[]} */
    const out = [];
    cs.forEach((c, i) => {
      if (i > 0) out.push(c - straight);
      if (i < cs.length - 1) out.push(c + straight, c + PITCH / 2);
    });
    return out;
  };
  const alongX = along(xs);
  const alongY = along(ys);
  const outline = makeLoop(BASE_HEIGHT, -hw, hw, -hd, hd, OUTER_RADIUS, [
    alongX,
    alongY,
    [...alongX].reverse(),
    [...alongY].reverse(),
  ]);
  const topZ = d.out_h;
  /** A loop set in from the outside by the same amount all round. */
  const inset = (/** @type {number} */ z, /** @type {number} */ by) =>
    makeLoop(z, -hw + by, hw - by, -hd + by, hd - by, radius(by));

  /** @type {Loop[]} */
  const section = [outline, inset(topZ, 0)];
  if (lip) {
    for (const [down, reach] of LIP_STEPS)
      section.push(inset(topZ - down, reach));
  }

  // --- The inside, with the label shelf.
  const rIn = radius(t);
  const inner = { x0: -hw + t, x1: hw - t, y0: -hd + t, y1: hd - t };
  /** The inside rectangle with the label's edge moved in. @param {number} by */
  const moved = (by) => {
    const r = { ...inner };
    if (v.label_edge === "front") r.y0 += by;
    else if (v.label_edge === "back") r.y1 -= by;
    else if (v.label_edge === "left") r.x0 += by;
    else r.x1 -= by;
    return r;
  };
  /**
   * An inside loop. `mark` adds, on the two walls that meet the label's edge,
   * the point where a loop moved in by `mark` leaves the wall, so that the
   * two share it.
   * @param {number} z @param {number} by @param {number} [mark]
   */
  const inside = (z, by, mark) => {
    const r = moved(by);
    /** @type {number[][]} */
    const extras = [[], [], [], []];
    if (mark !== undefined && mark > by + WELD) {
      const reach = mark + rIn;
      if (v.label_edge === "front") {
        extras[1] = [inner.y0 + reach];
        extras[3] = [inner.y0 + reach];
      } else if (v.label_edge === "back") {
        extras[1] = [inner.y1 - reach];
        extras[3] = [inner.y1 - reach];
      } else if (v.label_edge === "left") {
        extras[0] = [inner.x0 + reach];
        extras[2] = [inner.x0 + reach];
      } else {
        extras[0] = [inner.x1 - reach];
        extras[2] = [inner.x1 - reach];
      }
    }
    return makeLoop(z, r.x0, r.x1, r.y0, r.y1, rIn, extras);
  };

  const shelf = d.shelf_d;
  const shelfZ = d.shelf_z;
  const underZ = shelfZ - v.shelf_thick;
  // With a lip, the inside wall starts where the lip's underside ends, which
  // is the shelf's height; without one the shelf is level with the rim.
  if (lip) section.push(inside(shelfZ, 0, shelf));
  section.push(inside(shelfZ, shelf), inside(underZ, shelf));
  if (v.label_style === "overhang") {
    section.push(inside(underZ, 0, shelf), inside(FLOOR_Z, 0));
  } else {
    // A 45 degree slope from the shelf's edge to the wall. In a low bin it
    // meets the floor first, and the floor is then that much shorter.
    const wallZ = underZ - shelf;
    if (wallZ > FLOOR_Z + WELD) {
      section.push(inside(wallZ, 0), inside(FLOOR_Z, 0));
    } else {
      section.push(inside(FLOOR_Z, FLOOR_Z - wallZ));
    }
  }
  for (let i = 0; i + 1 < section.length; i++)
    band(m, section[i], section[i + 1]);

  // --- The floor.
  const floor = flatten(section[section.length - 1]);
  let fx = 0;
  let fy = 0;
  for (const p of floor) {
    fx += p[0];
    fy += p[1];
  }
  /** @type {P3} */
  const middle = [fx / floor.length, fy / floor.length, FLOOR_Z];
  for (let i = 0; i < floor.length; i++) {
    m.tri(floor[i], floor[(i + 1) % floor.length], middle);
  }

  return {
    positions: new Float64Array(m.positions),
    indices: new Uint32Array(m.indices),
    vertexCount: m.positions.length / 3,
    triangleCount: m.indices.length / 3,
    values,
  };
}
