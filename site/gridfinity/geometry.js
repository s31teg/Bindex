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
 * unit by unit. The shelf's top is the one face that is not a band when it
 * has a pocket: it is a flat outline with a hole, cut into triangles.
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
/** Straight pieces in the scoop's curve. */
const SCOOP_STEPS = 16;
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

/** @param {P3} a @param {P3} b @param {P3} c */
function turn(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/** Whether two points are one vertex. @param {P3} a @param {P3} b */
function same(a, b) {
  return Math.abs(a[0] - b[0]) < WELD && Math.abs(a[1] - b[1]) < WELD;
}

/** Whether the segments a-b and c-d touch or cross (seen from above). @param {P3} a @param {P3} b @param {P3} c @param {P3} d */
function touches(a, b, c, d) {
  const d1 = turn(a, b, c);
  const d2 = turn(a, b, d);
  const d3 = turn(c, d, a);
  const d4 = turn(c, d, b);
  const e = 1e-9;
  if (
    ((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) &&
    ((d3 > e && d4 < -e) || (d3 < -e && d4 > e))
  )
    return true;
  const on = (
    /** @type {P3} */ p,
    /** @type {P3} */ q,
    /** @type {P3} */ r,
    /** @type {number} */ t,
  ) =>
    Math.abs(t) <= e &&
    Math.min(p[0], q[0]) - e <= r[0] &&
    r[0] <= Math.max(p[0], q[0]) + e &&
    Math.min(p[1], q[1]) - e <= r[1] &&
    r[1] <= Math.max(p[1], q[1]) + e;
  return (
    on(a, b, c, d1) || on(a, b, d, d2) || on(c, d, a, d3) || on(c, d, b, d4)
  );
}

/**
 * A level face, facing up, as triangles: an outline that runs anticlockwise
 * seen from above, with one hole in it (also given anticlockwise). Every
 * point of both becomes a corner of a triangle, so the faces next to this one
 * meet it vertex for vertex.
 * @param {ReturnType<typeof makeBuilder>} m @param {P3[]} outline @param {P3[]} hole
 */
function faceWithHole(m, outline, hole) {
  const clean = (/** @type {P3[]} */ ring) =>
    ring.filter((p, i) => !same(p, ring[(i + ring.length - 1) % ring.length]));
  const outer = clean(outline);
  const inner = clean(hole).reverse();
  // Join the hole to the outline by the shortest cut that touches nothing.
  /** @type {{ o: number; h: number; d: number }[]} */
  const cuts = [];
  for (let o = 0; o < outer.length; o++) {
    for (let h = 0; h < inner.length; h++) {
      cuts.push({
        o,
        h,
        d: Math.hypot(outer[o][0] - inner[h][0], outer[o][1] - inner[h][1]),
      });
    }
  }
  cuts.sort((p, q) => p.d - q.d);
  const clear = (/** @type {P3} */ a, /** @type {P3} */ b) => {
    for (const ring of [outer, inner]) {
      for (let i = 0; i < ring.length; i++) {
        const c = ring[i];
        const d = ring[(i + 1) % ring.length];
        if (same(c, a) || same(d, a) || same(c, b) || same(d, b)) continue;
        if (touches(a, b, c, d)) return false;
      }
    }
    return true;
  };
  const cut = cuts.find(({ o, h }) => clear(outer[o], inner[h]));
  if (!cut)
    throw new Error("The pocket cannot be joined to the shelf's outline.");
  /** @type {P3[]} */
  const ring = [
    ...outer.slice(0, cut.o + 1),
    ...inner.slice(cut.h),
    ...inner.slice(0, cut.h + 1),
    ...outer.slice(cut.o),
  ];
  // Cut ears off until a triangle is left.
  while (ring.length > 3) {
    let found = false;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[(i + ring.length - 1) % ring.length];
      const b = ring[i];
      const c = ring[(i + 1) % ring.length];
      if (turn(a, b, c) <= FLAT) continue;
      let blocked = false;
      for (const p of ring) {
        if (same(p, a) || same(p, b) || same(p, c)) continue;
        if (
          turn(a, b, p) >= -1e-9 &&
          turn(b, c, p) >= -1e-9 &&
          turn(c, a, p) >= -1e-9
        ) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      m.tri(a, b, c);
      ring.splice(i, 1);
      found = true;
      break;
    }
    if (!found)
      throw new Error("The shelf's top cannot be cut into triangles.");
  }
  m.tri(ring[0], ring[1], ring[2]);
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
  // The inside wall's top is at the shelf's height: where the lip's
  // underside ends, or the rim when there is no lip.
  const wallTop = inside(shelfZ, 0, shelf);
  const shelfEdge = inside(shelfZ, shelf);
  section.push(wallTop);
  for (let i = 0; i + 1 < section.length; i++)
    band(m, section[i], section[i + 1]);

  // --- The shelf's top, flat or with the label's pocket.
  if (v.label_pocket === "yes") {
    // The label's side of the two loops, as one outline: along the wall, and
    // back along the shelf's free edge.
    const side = ["front", "right", "back", "left"].indexOf(v.label_edge);
    const before = (side + 3) % 4;
    const after = (side + 1) % 4;
    const outlineOf = [
      ...wallTop.sides[before],
      ...wallTop.arcs[side],
      ...wallTop.sides[side],
      ...wallTop.arcs[after],
      ...wallTop.sides[after],
      ...[
        ...shelfEdge.arcs[side],
        ...shelfEdge.sides[side],
        ...shelfEdge.arcs[after],
      ]
        .reverse()
        .slice(1, -1),
    ];
    // The pocket, in the bin's own axes.
    const reach = d.pocket_w / 2;
    const across = v.label_edge === "front" || v.label_edge === "back";
    const sign = v.label_edge === "front" || v.label_edge === "left" ? 1 : -1;
    const wallAt = across ? sign * -(hd - t) : sign * -(hw - t);
    const near = wallAt + sign * d.pocket_near;
    const far = wallAt + sign * d.pocket_far;
    const lo = Math.min(near, far);
    const hi = Math.max(near, far);
    const rect = across
      ? { x0: -reach, x1: reach, y0: lo, y1: hi }
      : { x0: lo, x1: hi, y0: -reach, y1: reach };
    const rim = makeLoop(
      shelfZ,
      rect.x0,
      rect.x1,
      rect.y0,
      rect.y1,
      v.pocket_r,
    );
    const bed = makeLoop(
      shelfZ - v.pocket_depth,
      rect.x0,
      rect.x1,
      rect.y0,
      rect.y1,
      v.pocket_r,
    );
    faceWithHole(m, outlineOf, flatten(rim));
    band(m, rim, bed);
    const points = flatten(bed);
    /** @type {P3} */
    const centre = [
      (rect.x0 + rect.x1) / 2,
      (rect.y0 + rect.y1) / 2,
      shelfZ - v.pocket_depth,
    ];
    for (let i = 0; i < points.length; i++) {
      m.tri(points[i], points[(i + 1) % points.length], centre);
    }
  } else {
    band(m, wallTop, shelfEdge);
  }

  // --- Under the shelf, down to the floor.
  section.length = 0;
  section.push(shelfEdge);
  if (v.label_style === "scoop") {
    // Straight down from the shelf's edge, then a quarter circle into the floor.
    const r = v.scoop_r;
    if (r > WELD) {
      section.push(inside(FLOOR_Z + r, shelf));
      for (let i = 1; i < SCOOP_STEPS; i++) {
        const a = (i / SCOOP_STEPS) * (Math.PI / 2);
        section.push(
          inside(
            FLOOR_Z + r * (1 - Math.sin(a)),
            shelf + r * (1 - Math.cos(a)),
          ),
        );
      }
    }
    section.push(inside(FLOOR_Z, shelf + r));
  } else if (v.label_style === "overhang") {
    section.push(
      inside(underZ, shelf),
      inside(underZ, 0, shelf),
      inside(FLOOR_Z, 0),
    );
  } else {
    section.push(inside(underZ, shelf));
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
