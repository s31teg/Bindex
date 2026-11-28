// @ts-check
/**
 * The scoop insert as a closed triangle mesh.
 *
 * The solid is swept along X. For any x its cross-section is one simple
 * polygon in the Y-Z plane, always with the same number of points in the same
 * order (see `crossSection`). Where a feature is absent at that x (no pocket,
 * no chamfer) its points coincide; they never disappear. Neighbouring
 * sections are joined with two triangles per point, the two ends are closed
 * with a triangulated polygon, triangles of zero area are dropped and points
 * that coincide are welded, so the result is one closed, consistently
 * oriented surface with outward normals.
 *
 * Axes (millimetres): X side to side, centred on 0. Y from the bin's front
 * wall (0) towards the back. Z up from the bin's floor (0).
 *
 * No imports but params.js: this runs in the page and in Node.
 */

import { checkValues, deriveValues, insideDistance } from "./params.js";

/** Points on the bottom, from the front face to where the chamfer ends. */
const BOTTOM_POINTS = 12;
/** Points on the scoop arc, from the back end of the bottom to the shelf. */
const ARC_POINTS = 64;
/** Points on the rounding of the shelf's back edge. */
const FILLET_POINTS = 9;
/** Steps through each rounded zone (front corner, chamfer end, pocket corner). */
const CORNER_STEPS = 24;
const CHAMFER_STEPS = 24;
const POCKET_STEPS = 16;

/**
 * Points in every cross-section: the bottom (12), the scoop arc (64), the
 * rounding of the shelf's back edge (9), the pocket's four corners (4) and the
 * top of the front face (1).
 */
export const SECTION_POINT_COUNT =
  BOTTOM_POINTS + ARC_POINTS + FILLET_POINTS + 4 + 1;

/** Two points closer than this (millimetres) are one point. */
const WELD = 1e-6;
/** Two sections closer than this in x are one section. */
const SAME_X = 1e-9;

/**
 * @typedef {import("./params.js").InsertValues} InsertValues
 * @typedef {import("./params.js").CleanValues} CleanValues
 */

/**
 * The mesh: flat typed arrays.
 * @typedef {Object} Mesh
 * @property {Float64Array} positions  x, y, z of each vertex, millimetres.
 * @property {Uint32Array} indices     Three vertex numbers per triangle, anticlockwise seen from outside.
 * @property {number} vertexCount
 * @property {number} triangleCount
 * @property {CleanValues} values      The checked values the mesh was made from.
 */

/**
 * @typedef {Object} Shape  Constants worked out once per set of values.
 * @property {number} halfW
 * @property {number} r
 * @property {number} cx
 * @property {number} c
 * @property {number} R
 * @property {number} yc
 * @property {number} depth
 * @property {number} shelfD
 * @property {number} h
 * @property {number} f
 * @property {number} margin
 * @property {number} yMax
 * @property {number} px
 * @property {number} pr
 * @property {number} recess
 */

/**
 * @param {InsertValues | CleanValues} v
 * @returns {Shape}
 */
function makeShape(v) {
  const d = deriveValues(v);
  const pw = v.label_w + 2 * v.label_clear;
  return {
    halfW: d.ins_w / 2,
    r: v.corner_r,
    cx: d.ins_w / 2 - v.corner_r,
    c: v.base_chamfer,
    R: v.scoop_r,
    yc: d.shelf_d + v.scoop_r,
    depth: d.shelf_d + v.scoop_r,
    shelfD: d.shelf_d,
    h: d.ins_h,
    f: v.top_fillet,
    margin: v.label_margin,
    yMax: d.shelf_d - v.label_margin,
    px: pw / 2,
    pr: v.label_corner_r,
    recess: v.label_recess,
  };
}

/**
 * Is the pocket open at this x? At the pocket's side walls the shape jumps,
 * so `side` says which limit is meant: -1 from the left, +1 from the right.
 * With 0 the wall itself counts as pocket.
 * @param {Shape} s
 * @param {number} x
 * @param {number} side
 */
function pocketOpen(s, x, side) {
  const ax = Math.abs(x);
  if (ax < s.px - SAME_X) return true;
  if (ax > s.px + SAME_X) return false;
  return side === 0 || side * (x > 0 ? 1 : -1) < 0;
}

/**
 * Fill `out` with the section at x: SECTION_POINT_COUNT points as y, z pairs.
 * @param {Shape} s
 * @param {number} x
 * @param {boolean} pocket
 * @param {Float64Array} out
 */
function sectionInto(s, x, pocket, out) {
  const { halfW, r, cx, c, R, yc, shelfD, h, f, margin, yMax, px, pr } = s;
  const ax = Math.abs(x);
  const sideDist = halfW - ax;
  const u = Math.min(Math.max(ax - cx, 0), r);
  const inCorner = r > 0 && ax > cx;

  // Front of the footprint (the rounded corner pulls it back) and where the
  // bottom stops descending (the chamfer's end).
  const y0 = inCorner ? r - Math.sqrt(Math.max(0, r * r - u * u)) : 0;
  let yk;
  if (inCorner) {
    yk = u < r - c ? r - Math.sqrt(Math.max(0, (r - c) * (r - c) - u * u)) : r;
  } else {
    yk = Math.min(c, sideDist);
  }
  const flat = Math.max(0, c - sideDist);

  let k = 0;
  // 1. The bottom, front to back: the chamfer, then flat.
  for (let i = 0; i < BOTTOM_POINTS; i++) {
    const t = i / (BOTTOM_POINTS - 1);
    const y = y0 + (yk - y0) * t;
    let z;
    if (i === 0) z = c;
    else if (i === BOTTOM_POINTS - 1) z = flat;
    else z = Math.max(0, c - insideDistance(halfW, r, ax, y));
    out[k++] = y;
    out[k++] = z;
  }
  // 2. The scoop arc, from where it meets the bottom up to the shelf.
  const cosEnd = Math.min(1, Math.max(-1, (R - flat) / R));
  const thetaEnd = Math.acos(cosEnd);
  for (let i = 0; i < ARC_POINTS; i++) {
    const t = i / (ARC_POINTS - 1);
    const theta = thetaEnd + (Math.PI / 2 - thetaEnd) * t;
    if (i === 0) {
      out[k++] = yc - R * Math.sin(thetaEnd);
      out[k++] = flat;
    } else if (i === ARC_POINTS - 1) {
      out[k++] = shelfD;
      out[k++] = R;
    } else {
      out[k++] = yc - R * Math.sin(theta);
      out[k++] = R - R * Math.cos(theta);
    }
  }
  // 3 and 4. The straight drop is the step from the arc's last point to the
  // rounding's first; the rounding of the shelf's back edge follows.
  for (let i = 0; i < FILLET_POINTS; i++) {
    const beta = ((Math.PI / 2) * i) / (FILLET_POINTS - 1);
    if (i === 0) {
      out[k++] = shelfD;
      out[k++] = h - f;
    } else if (i === FILLET_POINTS - 1) {
      out[k++] = shelfD - f;
      out[k++] = h;
    } else {
      out[k++] = shelfD - f + f * Math.cos(beta);
      out[k++] = h - f + f * Math.sin(beta);
    }
  }
  // 5. The shelf with the pocket's four corners, back to front.
  const pcx = px - s.pr;
  const t = Math.min(Math.max(ax - pcx, 0), pr);
  const dy = pr > 0 ? pr - Math.sqrt(Math.max(0, pr * pr - t * t)) : 0;
  let ya = margin + dy;
  let yb = yMax - dy;
  if (!pocket) {
    // Beyond the pocket its four points sit on the flat shelf, kept in order
    // and behind the front face (a rounded corner can pull the face past
    // where the pocket's front was).
    ya = Math.min(Math.max(ya, y0), shelfD - f);
    yb = Math.min(Math.max(yb, ya), shelfD - f);
  }
  const floor = pocket ? h - s.recess : h;
  out[k++] = yb;
  out[k++] = h;
  out[k++] = yb;
  out[k++] = floor;
  out[k++] = ya;
  out[k++] = floor;
  out[k++] = ya;
  out[k++] = h;
  // 6. The front face, down from the shelf: its top point, and the polygon
  // closes on the bottom's first point.
  out[k++] = y0;
  out[k++] = h;
}

/**
 * The cross-section of the insert at x, as SECTION_POINT_COUNT points (a
 * Float64Array of y, z pairs) always in the same order and anticlockwise in
 * the Y-Z plane (y to the right, z up):
 *  - 12 points of the bottom, front to back (the chamfer, then flat);
 *  - 64 points of the scoop arc, from the bottom's back end up to the shelf;
 *  - 9 points of the rounding of the shelf's back edge (the straight drop is
 *    the step from the arc's last point to the rounding's first);
 *  - the pocket's four corners (back top, back floor, front floor, front top);
 *  - the top of the front face (the polygon closes down to the first point).
 * A feature that is absent at this x has its points coincide.
 *
 * The pocket's side walls are jumps: at exactly |x| = the pocket's half width
 * `side` says which limit to give (-1 from the left, +1 from the right, 0 the
 * pocket side).
 *
 * @param {InsertValues | CleanValues} values  A set the checker accepts.
 * @param {number} x
 * @param {number} [side]
 * @returns {Float64Array}
 */
export function crossSection(values, x, side = 0) {
  const s = makeShape(values);
  const out = new Float64Array(SECTION_POINT_COUNT * 2);
  sectionInto(s, x, pocketOpen(s, x, side), out);
  return out;
}

/**
 * Every x where a section is taken, in order, with `side` -1 / +1 for the
 * pair of sections at a jump (the limit from the left, then from the right)
 * and 0 elsewhere.
 * @param {InsertValues | CleanValues} values
 * @returns {{ x: number; side: -1 | 0 | 1 }[]}
 */
export function sectionStations(values) {
  return stationsFor(makeShape(values));
}

/** @param {Shape} s */
function stationsFor(s) {
  const { halfW, r, cx, c, R, px, pr } = s;
  /** @type {number[]} */
  const xs = [halfW];
  // The front corners: uniform in angle, so the arc is followed evenly.
  if (r > 0) {
    xs.push(cx);
    for (let j = 1; j < CORNER_STEPS; j++) {
      xs.push(cx + r * Math.sin(((Math.PI / 2) * j) / CORNER_STEPS));
    }
  }
  // The chamfer's ends: where the plane meets the scoop the line sweeps
  // quickly, so step evenly in the scoop's angle.
  if (c > 0) {
    const thetaMax = Math.acos(Math.min(1, Math.max(-1, (R - c) / R)));
    for (let j = 0; j < CHAMFER_STEPS; j++) {
      const theta = (thetaMax * j) / CHAMFER_STEPS;
      xs.push(halfW - c + R * (1 - Math.cos(theta)));
    }
  }
  // The pocket's rounded corners.
  if (pr > 0) {
    for (let j = 0; j < POCKET_STEPS; j++) {
      xs.push(px - pr + pr * Math.sin(((Math.PI / 2) * j) / POCKET_STEPS));
    }
  }
  xs.sort((a, b) => a - b);
  /** @type {number[]} */
  const positive = [];
  let hasCentre = false;
  for (const x of xs) {
    if (x < -SAME_X) continue;
    if (x <= SAME_X) {
      hasCentre = true;
      continue;
    }
    const last = positive[positive.length - 1];
    if (last !== undefined && x - last <= SAME_X) continue;
    if (Math.abs(x - px) <= SAME_X) continue; // the jump is added below
    positive.push(x);
  }
  // The jump at the pocket's side walls.
  const wall = positive.findIndex((x) => x > px);
  positive.splice(wall < 0 ? positive.length : wall, 0, px);
  const jumpIndex = positive.indexOf(px);

  /** @type {{ x: number; side: -1 | 0 | 1 }[]} */
  const out = [];
  for (let i = positive.length - 1; i >= 0; i--) {
    const x = positive[i];
    if (i === jumpIndex) {
      out.push({ x: -x, side: -1 }, { x: -x, side: 1 });
    } else {
      out.push({ x: -x, side: 0 });
    }
  }
  if (hasCentre) out.push({ x: 0, side: 0 });
  for (let i = 0; i < positive.length; i++) {
    const x = positive[i];
    if (i === jumpIndex) {
      out.push({ x, side: -1 }, { x, side: 1 });
    } else {
      out.push({ x, side: 0 });
    }
  }
  return out;
}

/**
 * Build the mesh for a set of values. The values are checked first with
 * `checkValues`; a set it refuses throws a RangeError whose message is its
 * first problem.
 *
 * @param {Record<string, unknown>} values
 * @returns {Mesh}
 */
export function buildMesh(values) {
  const checked = checkValues(values);
  if (!checked.ok) {
    throw new RangeError(checked.problems[0].message);
  }
  const clean = checked.values;
  const s = makeShape(clean);
  const stations = stationsFor(s);
  const N = SECTION_POINT_COUNT;

  // Welded vertices: a grid hash, looking in the neighbouring cells too.
  /** @type {number[]} */
  const coords = [];
  /** @type {Map<string, number[]>} */
  const cells = new Map();
  /** @param {number} x @param {number} y @param {number} z */
  const vertex = (x, y, z) => {
    const ix = Math.floor(x / WELD);
    const iy = Math.floor(y / WELD);
    const iz = Math.floor(z / WELD);
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        for (let d = -1; d <= 1; d++) {
          const list = cells.get(`${ix + a},${iy + b},${iz + d}`);
          if (!list) continue;
          for (const id of list) {
            if (
              Math.abs(coords[id * 3] - x) < WELD &&
              Math.abs(coords[id * 3 + 1] - y) < WELD &&
              Math.abs(coords[id * 3 + 2] - z) < WELD
            ) {
              return id;
            }
          }
        }
      }
    }
    const id = coords.length / 3;
    coords.push(x, y, z);
    const key = `${ix},${iy},${iz}`;
    const list = cells.get(key);
    if (list) list.push(id);
    else cells.set(key, [id]);
    return id;
  };

  const section = new Float64Array(N * 2);
  /** @type {Uint32Array[]} */
  const rings = [];
  for (const st of stations) {
    sectionInto(s, st.x, pocketOpen(s, st.x, st.side), section);
    const ring = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      ring[i] = vertex(st.x, section[2 * i], section[2 * i + 1]);
    }
    rings.push(ring);
  }

  /** @type {number[]} */
  const tris = [];
  /** @param {number} a @param {number} b @param {number} c */
  const addTriangle = (a, b, c) => {
    if (a === b || b === c || a === c) return;
    if (triangleAreaTimes2(coords, a, b, c) <= 1e-12) return;
    tris.push(a, b, c);
  };

  // The sides: two triangles per point, outward for an anticlockwise
  // polygon. The diagonal of each quad runs the other way on the left half, so
  // the mesh is the exact mirror image of itself.
  for (let k = 0; k + 1 < rings.length; k++) {
    const p = rings[k];
    const q = rings[k + 1];
    const left = stations[k].x + stations[k + 1].x < 0;
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      if (left) {
        addTriangle(p[i], p[j], q[i]);
        addTriangle(p[j], q[j], q[i]);
      } else {
        addTriangle(p[i], p[j], q[j]);
        addTriangle(p[i], q[j], q[i]);
      }
    }
  }

  // The two ends. The last section faces +x with the polygon as it is; the
  // first faces -x, so its polygon runs the other way.
  const last = rings[rings.length - 1];
  const first = Array.from(rings[0]).reverse();
  for (const [ring, flip] of /** @type {[ArrayLike<number>, boolean][]} */ ([
    [last, false],
    [first, true],
  ])) {
    const polygon = dropRepeats(Array.from(ring));
    for (const [a, b, c] of earClip(polygon, coords, flip))
      addTriangle(a, b, c);
  }

  // Make the surface outward whatever the sweep's direction.
  const positions = Float64Array.from(coords);
  const indices = Uint32Array.from(tris);
  if (signedVolume(positions, indices) < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      const t = indices[i + 1];
      indices[i + 1] = indices[i + 2];
      indices[i + 2] = t;
    }
  }
  return {
    positions,
    indices,
    vertexCount: positions.length / 3,
    triangleCount: indices.length / 3,
    values: clean,
  };
}

/** Twice the area of a triangle, from welded coordinates. */
function triangleAreaTimes2(
  /** @type {number[]} */ c,
  /** @type {number} */ a,
  /** @type {number} */ b,
  /** @type {number} */ d,
) {
  const ux = c[b * 3] - c[a * 3];
  const uy = c[b * 3 + 1] - c[a * 3 + 1];
  const uz = c[b * 3 + 2] - c[a * 3 + 2];
  const vx = c[d * 3] - c[a * 3];
  const vy = c[d * 3 + 1] - c[a * 3 + 1];
  const vz = c[d * 3 + 2] - c[a * 3 + 2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
}

/** Remove consecutive repeats (and a repeat across the end) from a ring of vertex numbers. */
function dropRepeats(/** @type {number[]} */ ring) {
  /** @type {number[]} */
  const out = [];
  for (const id of ring) {
    if (out[out.length - 1] !== id) out.push(id);
  }
  while (out.length > 1 && out[0] === out[out.length - 1]) out.pop();
  return out;
}

/**
 * Triangulate a simple polygon lying in a plane x = constant by ear clipping.
 * `ring` lists welded vertex numbers anticlockwise in the Y-Z plane (or, with
 * `flip`, the same polygon listed the other way). The polygon is not convex.
 * Returns triangles that go round the same way as the ring.
 *
 * @param {number[]} ring
 * @param {number[]} coords
 * @param {boolean} flip  The ring runs clockwise in Y-Z (it was reversed).
 * @returns {[number, number, number][]}
 */
function earClip(ring, coords, flip) {
  const sign = flip ? -1 : 1;
  /** @param {number} id */
  const Y = (id) => coords[id * 3 + 1];
  /** @param {number} id */
  const Z = (id) => coords[id * 3 + 2];
  /** Twice the signed area of a, b, c in Y-Z, positive for the ring's own sense. */
  const cross = (
    /** @type {number} */ a,
    /** @type {number} */ b,
    /** @type {number} */ c,
  ) => sign * ((Y(b) - Y(a)) * (Z(c) - Z(a)) - (Z(b) - Z(a)) * (Y(c) - Y(a)));

  const idx = ring.slice();
  /** @type {[number, number, number][]} */
  const out = [];
  const EAR = 1e-12;
  /**
   * Does any other vertex lie in or on the triangle (a, b, c)?
   * @param {number} a @param {number} b @param {number} c
   */
  const blocked = (a, b, c) => {
    for (const p of idx) {
      if (p === a || p === b || p === c) continue;
      if (
        cross(a, b, p) >= -EAR &&
        cross(b, c, p) >= -EAR &&
        cross(c, a, p) >= -EAR
      ) {
        return true;
      }
    }
    return false;
  };

  while (idx.length > 3) {
    const n = idx.length;
    let pick = -1;
    let bestArea = -1;
    for (let i = 0; i < n; i++) {
      const a = idx[(i + n - 1) % n];
      const b = idx[i];
      const c = idx[(i + 1) % n];
      const area = cross(a, b, c);
      if (area <= EAR) continue;
      if (blocked(a, b, c)) continue;
      pick = i;
      break;
    }
    if (pick < 0) {
      // No clean ear (points lying exactly on a diagonal): take the convex
      // corner with the most area.
      for (let i = 0; i < n; i++) {
        const area = cross(idx[(i + n - 1) % n], idx[i], idx[(i + 1) % n]);
        if (area > bestArea) {
          bestArea = area;
          pick = i;
        }
      }
    }
    const a = idx[(pick + n - 1) % n];
    const b = idx[pick];
    const c = idx[(pick + 1) % n];
    out.push([a, b, c]);
    idx.splice(pick, 1);
  }
  if (idx.length === 3) {
    out.push([idx[0], idx[1], idx[2]]);
  }
  return out;
}

/**
 * Signed volume of a closed triangle mesh (positive when the triangles face
 * outward), by the divergence theorem.
 * @param {ArrayLike<number>} positions
 * @param {ArrayLike<number>} indices
 */
function signedVolume(positions, indices) {
  let v = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3;
    const b = indices[t + 1] * 3;
    const c = indices[t + 2] * 3;
    v +=
      (positions[a] *
        (positions[b + 1] * positions[c + 2] -
          positions[b + 2] * positions[c + 1]) -
        positions[a + 1] *
          (positions[b] * positions[c + 2] - positions[b + 2] * positions[c]) +
        positions[a + 2] *
          (positions[b] * positions[c + 1] - positions[b + 1] * positions[c])) /
      6;
  }
  return v;
}

/**
 * Volume, surface area, centre of mass and bounding box, from the triangles.
 * @param {{ positions: ArrayLike<number>; indices: ArrayLike<number> }} mesh
 * @returns {{ volume: number; area: number; centreOfMass: [number, number, number]; bbox: { min: [number, number, number]; max: [number, number, number] } }}
 */
export function measureMesh(mesh) {
  const { positions: p, indices: ix } = mesh;
  let volume = 0;
  let area = 0;
  let mx = 0;
  let my = 0;
  let mz = 0;
  /** @type {[number, number, number]} */
  const min = [Infinity, Infinity, Infinity];
  /** @type {[number, number, number]} */
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (p[i + k] < min[k]) min[k] = p[i + k];
      if (p[i + k] > max[k]) max[k] = p[i + k];
    }
  }
  // Work about the box's centre, which keeps the sums small.
  const ox = (min[0] + max[0]) / 2;
  const oy = (min[1] + max[1]) / 2;
  const oz = (min[2] + max[2]) / 2;
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3;
    const b = ix[t + 1] * 3;
    const c = ix[t + 2] * 3;
    const ax = p[a] - ox;
    const ay = p[a + 1] - oy;
    const az = p[a + 2] - oz;
    const bx = p[b] - ox;
    const by = p[b + 1] - oy;
    const bz = p[b + 2] - oz;
    const cx = p[c] - ox;
    const cy = p[c + 1] - oy;
    const cz = p[c + 2] - oz;
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    area += 0.5 * Math.hypot(nx, ny, nz);
    const v =
      (ax * (by * cz - bz * cy) -
        ay * (bx * cz - bz * cx) +
        az * (bx * cy - by * cx)) /
      6;
    volume += v;
    mx += v * ((ax + bx + cx) / 4);
    my += v * ((ay + by + cy) / 4);
    mz += v * ((az + bz + cz) / 4);
  }
  return {
    volume,
    area,
    centreOfMass:
      volume === 0
        ? [ox, oy, oz]
        : [ox + mx / volume, oy + my / volume, oz + mz / volume],
    bbox: { min, max },
  };
}
