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
 * unit by unit. The level faces of the shelf and the floor are not bands:
 * each is a flat outline, with the pocket as a hole in the shelf's top, cut
 * into triangles.
 */
import {
  BASE_HEIGHT,
  CLEARANCE,
  deriveValues,
  FLOOR_Z,
  GROOVE_GAP,
  LIP_HEIGHT,
  LIP_REACH,
  OUTER_RADIUS,
  PITCH,
  RIB_STEPS,
  RIB_TIP,
  RIB_WIDTH,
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
 * @typedef {Object} Part  A piece of a loop's straight side.
 * @property {P3[]} points
 * @property {number} axis   The coordinate that grows along it (0: X, 1: Y).
 * @property {number} sign   -1 when it runs backwards along that axis.
 * @property {boolean} [rib] A groove's rib: out from the wall, along and back. Two loops' ribs pair point with point.
 *
 * @typedef {Object} Loop  A rounded rectangle at one height, anticlockwise seen from above.
 * @property {P3[][]} arcs   Four corners (front-left, front-right, back-right, back-left), each ARC_STEPS + 1 points.
 * @property {P3[][]} sides  The extra points on the four straight sides (front, right, back, left), in the loop's direction.
 * @property {Part[][]} [parts] An inside loop's four straight sides, each as the parts it is stitched by, when the walls carry grooves.
 * @property {P3[][]} [label] An inside loop's front side, where the label's shelf is, as five rows of points from the front-left corner to the front-right: along the wall to the shelf, out along the shelf's left end, along its free edge, back along its right end, and along the wall again. A row is a single point repeated where the shelf has no such part.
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
 * Two rows of points, stitched in step along a measure that grows along both.
 * @param {ReturnType<typeof makeBuilder>} m @param {P3[]} rowA @param {P3[]} rowB
 * @param {(p: P3) => number} at
 */
function stitch(m, rowA, rowB, at) {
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

/**
 * The band between two loops: from `a` to `b` along the bin's section, with
 * the outside on the right of that direction when the loops run anticlockwise.
 * Corners pair point with point; a straight side may carry different extra
 * points in each loop, so the two rows are stitched in step. Two loops that
 * both describe the label's shelf are stitched part by part.
 * @param {ReturnType<typeof makeBuilder>} m @param {Loop} a @param {Loop} b
 */
function band(m, a, b) {
  for (let k = 0; k < 4; k++) {
    for (let j = 0; j < ARC_STEPS; j++) {
      m.tri(a.arcs[k][j], a.arcs[k][j + 1], b.arcs[k][j]);
      m.tri(a.arcs[k][j + 1], b.arcs[k][j + 1], b.arcs[k][j]);
    }
    const pa = sideParts(a, k);
    const pb = sideParts(b, k);
    if (pa.length === pb.length) {
      for (let c = 0; c < pa.length; c++) {
        const ra = pa[c].points;
        const rb = pb[c].points;
        if (pa[c].rib && pb[c].rib) {
          for (let j = 0; j + 1 < ra.length; j++) {
            m.tri(ra[j], ra[j + 1], rb[j]);
            m.tri(ra[j + 1], rb[j + 1], rb[j]);
          }
        } else {
          const { axis, sign } = pa[c];
          stitch(m, ra, rb, (p) => sign * p[axis]);
        }
      }
      continue;
    }
    // Sides 0 and 2 run along X, sides 1 and 3 along Y; 2 and 3 run backwards.
    const axis = k % 2;
    const sign = k < 2 ? 1 : -1;
    stitch(
      m,
      pa.flatMap((part) => part.points),
      pb.flatMap((part) => part.points),
      (p) => sign * p[axis],
    );
  }
}

/**
 * One straight side of a loop as the parts it is stitched by, from the end
 * of one corner to the start of the next.
 * @param {Loop} loop @param {number} k @returns {Part[]}
 */
function sideParts(loop, k) {
  if (loop.parts) return loop.parts[k];
  if (k === 0 && loop.label) {
    // The shelf's ends run along Y, the right one backwards.
    return loop.label.map((points, c) => ({
      points,
      axis: c % 2,
      sign: c === 3 ? -1 : 1,
    }));
  }
  return [
    {
      points: [
        loop.arcs[k][ARC_STEPS],
        ...loop.sides[k],
        loop.arcs[(k + 1) % 4][0],
      ],
      axis: k % 2,
      sign: k < 2 ? 1 : -1,
    },
  ];
}

/** Every point of a loop in order, the shelf's parts included. @param {Loop} loop @returns {P3[]} */
function ring(loop) {
  /** @type {P3[]} */
  const out = [];
  for (let k = 0; k < 4; k++) {
    out.push(...loop.arcs[k]);
    for (const part of sideParts(loop, k)) out.push(...part.points);
  }
  return out;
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
 * A level face as triangles: an outline that runs anticlockwise seen from
 * above, with at most one hole in it (also given anticlockwise). Every point
 * of both becomes a corner of a triangle, so the faces next to this one meet
 * it vertex for vertex. The face looks up, or down when `down` is set.
 * @param {ReturnType<typeof makeBuilder>} m @param {P3[]} outline
 * @param {P3[] | null} [hole] @param {boolean} [down]
 */
function face(m, outline, hole = null, down = false) {
  const clean = (/** @type {P3[]} */ points) =>
    points.filter(
      (p, i) => !same(p, points[(i + points.length - 1) % points.length]),
    );
  const outer = clean(outline);
  let loop = outer;
  if (hole) {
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
      for (const points of [outer, inner]) {
        for (let i = 0; i < points.length; i++) {
          const c = points[i];
          const e = points[(i + 1) % points.length];
          if (same(c, a) || same(e, a) || same(c, b) || same(e, b)) continue;
          if (touches(a, b, c, e)) return false;
        }
      }
      return true;
    };
    const cut = cuts.find(({ o, h }) => clear(outer[o], inner[h]));
    if (!cut) {
      throw new Error("The pocket cannot be joined to the shelf's outline.");
    }
    loop = [
      ...outer.slice(0, cut.o + 1),
      ...inner.slice(cut.h),
      ...inner.slice(0, cut.h + 1),
      ...outer.slice(cut.o),
    ];
  }
  const emit = (
    /** @type {P3} */ a,
    /** @type {P3} */ b,
    /** @type {P3} */ c,
  ) => (down ? m.tri(a, c, b) : m.tri(a, b, c));
  // Cut ears off until a triangle is left.
  loop = [...loop];
  while (loop.length > 3) {
    let found = false;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[(i + loop.length - 1) % loop.length];
      const b = loop[i];
      const c = loop[(i + 1) % loop.length];
      if (turn(a, b, c) <= FLAT) continue;
      let blocked = false;
      for (const p of loop) {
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
      emit(a, b, c);
      loop.splice(i, 1);
      found = true;
      break;
    }
    if (!found) throw new Error("A flat face cannot be cut into triangles.");
  }
  emit(loop[0], loop[1], loop[2]);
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
  // The bin is made with the label's edge at the front and turned at the
  // end, so "left" and "right" are as that edge is faced from outside.
  const across = v.label_edge === "front" || v.label_edge === "back";
  const hw = (across ? d.out_w : d.out_d) / 2;
  const hd = (across ? d.out_d : d.out_w) / 2;
  const t = v.wall;
  const lip = v.lip === "yes";
  const half = (PITCH - CLEARANCE) / 2;
  const straight = half - OUTER_RADIUS;
  const radius = (/** @type {number} */ inset) =>
    Math.max(OUTER_RADIUS - inset, 0.5);

  /** The centres of the units along one axis. @param {number} n */
  const centres = (n) =>
    Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * PITCH);
  const xs = centres(across ? v.grid_x : v.grid_y);
  const ys = centres(across ? v.grid_y : v.grid_x);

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

  // --- The inside, with the label's shelf at the front.
  const rIn = d.r_in;
  const x0 = -hw + t;
  const x1 = hw - t;
  const y0 = -hd + t;
  const y1 = hd - t;
  const flushL = d.flush_l;
  const flushR = d.flush_r;
  const tabL = x0 + d.tab_from;
  const tabR = x0 + d.tab_to;
  const repeated = (/** @type {P3} */ p) =>
    Array.from({ length: ARC_STEPS + 1 }, () => p);

  // --- The grooves: a pair of ribs on each wall a grid line ends at.
  const ribOut = d.rib_out;
  const slotHalf = d.groove_half - RIB_WIDTH;
  /** Where the grooves are along each side (front, right, back, left). */
  const grooveAt = [
    d.grooves_away.map((e) => x0 + e),
    d.grooves_along.map((a) => y0 + a),
    d.grooves_away.map((e) => x0 + e),
    d.grooves_along.map((a) => y0 + a),
  ];
  const grooved = grooveAt.some((list) => list.length > 0);
  /**
   * A point of side k: at `c` along it, `off` in from the wall.
   * @param {number} k @param {number} c @param {number} off @param {number} z
   * @returns {P3}
   */
  const onWall = (k, c, off, z) =>
    k === 0
      ? [c, y0 + off, z]
      : k === 1
        ? [x1 - off, c, z]
        : k === 2
          ? [c, y1 - off, z]
          : [x0 + off, c, z];
  /**
   * A stretch of bare wall cut into parts by the grooves that fall in it.
   * A rib is rounded into the wall when its rounding stays between `min`
   * and `max` along the side.
   * @param {Part} part @param {number} k @param {number} z @param {boolean} flat
   * @param {number} min @param {number} max
   * @returns {Part[]}
   */
  const ribbed = (part, k, z, flat, min, max) => {
    const { points, axis, sign } = part;
    const first = sign * points[0][axis];
    const last = sign * points[points.length - 1][axis];
    const here = grooveAt[k]
      .filter((c) => sign * c > first && sign * c < last)
      .sort((p, q) => sign * (p - q));
    /** @type {Part[]} */
    const parts = [];
    let row = [points[0]];
    let i = 1;
    const off = flat ? 0 : ribOut;
    /**
     * One rib, from the wall at its outer end to the wall at the slot:
     * rounded into the wall where there is room, else square.
     * @param {number} c @param {number} side  -1: before the slot, 1: after it.
     * @returns {P3[]}
     */
    const rib = (c, side) => {
      const dir = side * sign;
      const slot = c + dir * slotHalf;
      const end = slot + dir * (RIB_TIP + ribOut);
      const round = end >= min - WELD && end <= max + WELD;
      // A square rib is narrower where the label's shelf is close.
      const square =
        slot + dir * Math.min(RIB_WIDTH, dir > 0 ? max - slot : slot - min);
      // The loop the ribs end at has only their two ends, on the wall.
      if (flat) {
        return [onWall(k, round ? end : square, 0, z), onWall(k, slot, 0, z)];
      }
      if (!round) {
        return [
          onWall(k, square, 0, z),
          onWall(k, square, off, z),
          onWall(k, slot, off, z),
          onWall(k, slot, 0, z),
        ];
      }
      /** @type {P3[]} */
      const out = [];
      for (let j = 0; j <= RIB_STEPS; j++) {
        const a = (j / RIB_STEPS) * (Math.PI / 2);
        out.push(
          onWall(
            k,
            end - dir * ribOut * Math.sin(a),
            j === RIB_STEPS ? off : off * (1 - Math.cos(a)),
            z,
          ),
        );
      }
      out.push(onWall(k, slot, off, z), onWall(k, slot, 0, z));
      return out;
    };
    for (const c of here) {
      const before = rib(c, -1);
      const after = rib(c, 1).reverse();
      while (
        i < points.length &&
        sign * points[i][axis] < sign * before[0][axis] - WELD
      )
        row.push(points[i++]);
      parts.push(
        { points: [...row, before[0]], axis, sign },
        { points: before, axis, sign, rib: true },
        { points: [before[before.length - 1], after[0]], axis, sign },
        { points: after, axis, sign, rib: true },
      );
      row = [after[after.length - 1]];
    }
    parts.push({ points: [...row, ...points.slice(i)], axis, sign });
    return parts;
  };
  /**
   * An inside loop at a height, with the shelf standing `out` from the front
   * wall (0: the bare wall). Where the shelf runs up to a side wall it fills
   * the bin's corner, and the loop turns there in one point. `mark` adds, on
   * a bare wall's loop, the point on each such side wall where a shelf that
   * stands out by `mark` leaves it, so that the two loops share it.
   * With grooves, every side carries their ribs; `flat` leaves the ribs
   * out and keeps their points on the wall, for the loop the ribs end at.
   * @param {number} z @param {number} out @param {number} [mark]
   * @param {boolean} [flat]
   * @returns {Loop}
   */
  const shelfLoop = (z, out, mark, flat = false) => {
    const loop = makeLoop(z, x0, x1, y0, y1, rIn, [
      [],
      mark !== undefined && flushR ? [y0 + mark] : [],
      [],
      mark !== undefined && flushL ? [y0 + mark] : [],
    ]);
    const raised = out > WELD;
    const y = y0 + out;
    if (raised && flushL) loop.arcs[0] = repeated([x0, y, z]);
    if (raised && flushR) loop.arcs[1] = repeated([x1, y, z]);
    const from = loop.arcs[0][ARC_STEPS];
    const to = loop.arcs[1][0];
    /** @type {P3} */
    const a0 = flushL ? from : [tabL, y0, z];
    /** @type {P3} */
    const a1 = flushL ? from : [tabL, y, z];
    /** @type {P3} */
    const b0 = flushR ? to : [tabR, y0, z];
    /** @type {P3} */
    const b1 = flushR ? to : [tabR, y, z];
    loop.label = [
      [from, a0],
      [a0, a1],
      [a1, b1],
      [b1, b0],
      [b0, to],
    ];
    if (grooved) {
      const label = sideParts(loop, 0);
      loop.parts = [
        [
          ...ribbed(label[0], 0, z, flat, x0 + rIn, tabL - GROOVE_GAP),
          label[1],
          label[2],
          label[3],
          ...ribbed(label[4], 0, z, flat, tabR + GROOVE_GAP, x1 - rIn),
        ],
        ...[1, 2, 3].map((k) =>
          ribbed(
            sideParts(loop, k)[0],
            k,
            z,
            flat,
            k === 2 ? x0 + rIn : y0 + d.shelf_reach + GROOVE_GAP,
            k === 2 ? x1 - rIn : y1 - rIn,
          ),
        ),
      ];
    }
    return loop;
  };
  /**
   * The shelf's outline at one height, anticlockwise: between a bare wall's
   * loop and the loop with the shelf standing out.
   * @param {Loop} wall @param {Loop} out @returns {P3[]}
   */
  const shelfOutline = (wall, out) => {
    const edge = /** @type {P3[][]} */ (out.label);
    return [
      ...(flushL ? [edge[2][0], ...wall.arcs[0]] : [edge[1][1], edge[1][0]]),
      ...(flushR ? [...wall.arcs[1], edge[2][1]] : [edge[3][1], edge[3][0]]),
    ];
  };

  const shelf = d.shelf_d;
  const shelfZ = d.shelf_z;
  const underZ = shelfZ - v.shelf_thick;
  // The inside wall's top is at the shelf's height: where the lip's
  // underside ends, or the rim when there is no lip.
  const wallTop = shelfLoop(shelfZ, 0, shelf, true);
  const shelfEdge = shelfLoop(shelfZ, shelf);
  section.push(wallTop);
  for (let i = 0; i + 1 < section.length; i++)
    band(m, section[i], section[i + 1]);

  // --- The shelf's top, flat or with the label's pocket.
  if (v.label_pocket === "yes") {
    const px0 = x0 + d.label_c - d.pocket_w / 2;
    const px1 = x0 + d.label_c + d.pocket_w / 2;
    const py0 = y0 + d.pocket_near;
    const py1 = y0 + d.pocket_far;
    const bedZ = shelfZ - v.pocket_depth;
    const rim = makeLoop(shelfZ, px0, px1, py0, py1, v.pocket_r);
    const bed = makeLoop(bedZ, px0, px1, py0, py1, v.pocket_r);
    face(m, shelfOutline(wallTop, shelfEdge), flatten(rim));
    band(m, rim, bed);
    face(m, flatten(bed));
  } else {
    face(m, shelfOutline(wallTop, shelfEdge));
  }
  // The ribs' level tops, at the height the wall ends.
  for (const side of shelfEdge.parts ?? []) {
    for (const part of side) {
      if (!part.rib) continue;
      const top = part.points;
      let area = 0;
      for (let i = 0; i < top.length; i++) {
        const q = top[(i + 1) % top.length];
        area += top[i][0] * q[1] - q[0] * top[i][1];
      }
      face(m, area > 0 ? top : [...top].reverse());
    }
  }

  // --- Under the shelf, down to the floor.
  section.length = 0;
  section.push(shelfEdge);
  if (v.label_style === "scoop") {
    // Straight down from the shelf's edge, then a quarter circle into the floor.
    const r = v.scoop_r;
    if (r > WELD) {
      section.push(shelfLoop(FLOOR_Z + r, shelf));
      for (let i = 1; i < SCOOP_STEPS; i++) {
        const a = (i / SCOOP_STEPS) * (Math.PI / 2);
        section.push(
          shelfLoop(
            FLOOR_Z + r * (1 - Math.sin(a)),
            shelf + r * (1 - Math.cos(a)),
          ),
        );
      }
    }
    section.push(shelfLoop(FLOOR_Z, shelf + r));
  } else if (v.label_style === "overhang") {
    const under = shelfLoop(underZ, shelf);
    const wallUnder = shelfLoop(underZ, 0, shelf);
    band(m, shelfEdge, under);
    face(m, shelfOutline(wallUnder, under), null, true);
    section.length = 0;
    section.push(wallUnder, shelfLoop(FLOOR_Z, 0));
  } else {
    section.push(shelfLoop(underZ, shelf));
    // A 45 degree slope from the shelf's edge to the wall. In a low bin it
    // meets the floor first, and the floor is then that much shorter; where
    // it would end within the corners' rounding of the wall, it is made a
    // little steeper and ends at the wall.
    const wallZ = underZ - shelf;
    const short = FLOOR_Z - wallZ;
    if (short > rIn + 0.5) {
      section.push(shelfLoop(FLOOR_Z, short));
    } else if (wallZ > FLOOR_Z + WELD) {
      section.push(shelfLoop(wallZ, 0), shelfLoop(FLOOR_Z, 0));
    } else {
      section.push(shelfLoop(FLOOR_Z, 0));
    }
  }
  for (let i = 0; i + 1 < section.length; i++)
    band(m, section[i], section[i + 1]);

  // --- The floor.
  face(m, ring(section[section.length - 1]));

  turnToEdge(m.positions, v.label_edge);

  return {
    positions: new Float64Array(m.positions),
    indices: new Uint32Array(m.indices),
    vertexCount: m.positions.length / 3,
    triangleCount: m.indices.length / 3,
    values,
  };
}

/**
 * Turn points made with the label's edge at the front so that the front is
 * the edge the label is on.
 * @param {number[]} positions @param {BinValues["label_edge"]} edge
 */
function turnToEdge(positions, edge) {
  const turns = ["front", "right", "back", "left"].indexOf(edge);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    if (turns === 1) {
      positions[i] = -y;
      positions[i + 1] = x;
    } else if (turns === 2) {
      positions[i] = -x;
      positions[i + 1] = -y;
    } else if (turns === 3) {
      positions[i] = y;
      positions[i + 1] = -x;
    }
  }
}

/**
 * A divider for a groove: a flat plate, lying down to print. Its length is
 * along X, its height along Y (the bin's floor at the smaller Y) and its
 * thickness is up. Where it crosses the dividers of the other direction it
 * has a slot half its height deep: from the top in a divider along the
 * label's edge, from the bottom in one away from it, so that the second
 * drops over the first.
 * @param {BinValues} values @param {"along" | "away"} which  Along the label's edge, or away from it.
 * @returns {Mesh}
 */
export function buildDivider(values, which) {
  const d = deriveValues(values);
  const m = makeBuilder();
  const along = which === "along";
  const hl = (along ? d.divider_along : d.divider_away) / 2;
  const hh = d.divider_h / 2;
  const middle = (along ? d.edge_in : d.reach_in) / 2;
  const crossings = (along ? d.grooves_away : d.grooves_along).map(
    (c) => c - middle,
  );
  // With no divider of its own direction there is nothing to cross.
  const slots =
    (along ? d.grooves_along : d.grooves_away).length > 0 ? crossings : [];
  const half = d.slot_w / 2;
  /** @type {[number, number][]} */
  const outline = [[-hl, -hh]];
  if (!along) {
    for (const c of slots) {
      outline.push(
        [c - half, -hh],
        [c - half, -hh + d.slot_d],
        [c + half, -hh + d.slot_d],
        [c + half, -hh],
      );
    }
  }
  outline.push([hl, -hh], [hl, hh]);
  if (along) {
    for (const c of [...slots].reverse()) {
      outline.push(
        [c + half, hh],
        [c + half, hh - d.slot_d],
        [c - half, hh - d.slot_d],
        [c - half, hh],
      );
    }
  }
  outline.push([-hl, hh]);
  const loops = [0, values.divider_thick].map((z) =>
    outline.map(([x, y]) => /** @type {P3} */ ([x, y, z])),
  );
  face(m, loops[0], null, true);
  face(m, loops[1]);
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    m.tri(loops[0][i], loops[0][j], loops[1][i]);
    m.tri(loops[0][j], loops[1][j], loops[1][i]);
  }
  return {
    positions: new Float64Array(m.positions),
    indices: new Uint32Array(m.indices),
    vertexCount: m.positions.length / 3,
    triangleCount: m.indices.length / 3,
    values,
  };
}

/**
 * Several meshes as one, each moved by its own rule.
 * @param {BinValues} values
 * @param {{ mesh: Mesh; move?: (p: P3) => P3; mirrored?: boolean }[]} pieces  `mirrored` when the move turns the piece inside out.
 * @returns {Mesh}
 */
function join(values, pieces) {
  /** @type {number[]} */
  const positions = [];
  /** @type {number[]} */
  const indices = [];
  for (const { mesh, move, mirrored } of pieces) {
    const base = positions.length / 3;
    for (let i = 0; i < mesh.vertexCount; i++) {
      /** @type {P3} */
      const p = [
        mesh.positions[3 * i],
        mesh.positions[3 * i + 1],
        mesh.positions[3 * i + 2],
      ];
      positions.push(...(move ? move(p) : p));
    }
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const [a, b, c] = [
        mesh.indices[i],
        mesh.indices[i + 1],
        mesh.indices[i + 2],
      ];
      if (mirrored) indices.push(base + a, base + c, base + b);
      else indices.push(base + a, base + b, base + c);
    }
  }
  return {
    positions: new Float64Array(positions),
    indices: new Uint32Array(indices),
    vertexCount: positions.length / 3,
    triangleCount: indices.length / 3,
    values,
  };
}

/** The gap between the pieces laid out to print. */
const PLATE_GAP = 5;

/**
 * What the files hold: the bin, and beside it a divider for every groove,
 * lying flat. The dividers along the label's edge lie behind the bin, the
 * others to its right. Without grooves it is the bin alone.
 * @param {BinValues} values
 * @returns {Mesh}
 */
export function buildPlate(values) {
  const d = deriveValues(values);
  const pieces = [{ mesh: buildMesh(values) }];
  /** @type {{ mesh: Mesh; move?: (p: P3) => P3; mirrored?: boolean }[]} */
  const flat = [];
  const step = d.divider_h + PLATE_GAP;
  if (d.grooves_along.length > 0) {
    const mesh = buildDivider(values, "along");
    d.grooves_along.forEach((_, i) => {
      const y = d.out_d / 2 + PLATE_GAP + d.divider_h / 2 + i * step;
      flat.push({ mesh, move: (p) => [p[0], p[1] + y, p[2]] });
    });
  }
  if (d.grooves_away.length > 0) {
    const mesh = buildDivider(values, "away");
    d.grooves_away.forEach((_, i) => {
      const x = d.out_w / 2 + PLATE_GAP + d.divider_h / 2 + i * step;
      // A quarter turn, so that the divider's length runs front to back.
      flat.push({ mesh, move: (p) => [x - p[1], p[0], p[2]] });
    });
  }
  return join(values, [...pieces, ...flat]);
}

/**
 * What the preview shows: the bin with its dividers standing in their
 * grooves. Without grooves it is the bin alone.
 * @param {BinValues} values
 * @returns {Mesh}
 */
export function buildAssembled(values) {
  const v = values;
  const d = deriveValues(v);
  const across = v.label_edge === "front" || v.label_edge === "back";
  const x0 = -(across ? d.out_w : d.out_d) / 2 + v.wall;
  const y0 = -(across ? d.out_d : d.out_w) / 2 + v.wall;
  const t = v.divider_thick;
  const z = FLOOR_Z + d.divider_h / 2;
  /** @param {(p: P3) => P3} place */
  const turned = (place) => (/** @type {P3} */ p) => {
    const q = [...place(p)];
    turnToEdge(q, v.label_edge);
    return /** @type {P3} */ (q);
  };
  /** @type {{ mesh: Mesh; move?: (p: P3) => P3; mirrored?: boolean }[]} */
  const pieces = [{ mesh: buildMesh(v) }];
  if (d.grooves_along.length > 0) {
    const mesh = buildDivider(v, "along");
    for (const a of d.grooves_along) {
      pieces.push({
        mesh,
        move: turned((p) => [p[0], y0 + a - t / 2 + p[2], z + p[1]]),
        mirrored: true,
      });
    }
  }
  if (d.grooves_away.length > 0) {
    const mesh = buildDivider(v, "away");
    for (const e of d.grooves_away) {
      pieces.push({
        mesh,
        move: turned((p) => [x0 + e - t / 2 + p[2], p[0], z + p[1]]),
      });
    }
  }
  return join(v, pieces);
}
