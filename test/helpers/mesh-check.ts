/**
 * Checks on a triangle mesh, written for the tests and not shared with the
 * geometry module they check. A mesh here is flat arrays: positions (x, y, z
 * per vertex) and indices (three vertex numbers per triangle).
 */

export type FlatMesh = {
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
};

export type Point = [number, number, number];

export function vertex(mesh: FlatMesh, i: number): Point {
  return [
    mesh.positions[3 * i],
    mesh.positions[3 * i + 1],
    mesh.positions[3 * i + 2],
  ];
}

export function triangle(mesh: FlatMesh, t: number): [Point, Point, Point] {
  return [
    vertex(mesh, mesh.indices[3 * t]),
    vertex(mesh, mesh.indices[3 * t + 1]),
    vertex(mesh, mesh.indices[3 * t + 2]),
  ];
}

const sub = (a: Point, b: Point): Point => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const len = (a: Point) => Math.hypot(a[0], a[1], a[2]);

/** Signed volume of a closed mesh by the divergence theorem. */
export function signedVolume(mesh: FlatMesh): number {
  let v = 0;
  const n = mesh.indices.length / 3;
  for (let t = 0; t < n; t++) {
    const [a, b, c] = triangle(mesh, t);
    v += dot(a, cross(b, c)) / 6;
  }
  return v;
}

/** The part of the signed volume on one side of the plane x = 0 (the cut face adds nothing). */
export function halfVolume(mesh: FlatMesh, side: -1 | 1): number {
  let v = 0;
  const n = mesh.indices.length / 3;
  for (let t = 0; t < n; t++) {
    let poly: Point[] = [...triangle(mesh, t)];
    // Clip against side * x >= 0.
    const out: Point[] = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const dp = side * p[0];
      const dq = side * q[0];
      if (dp >= 0) out.push(p);
      if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) {
        const s = dp / (dp - dq);
        out.push([
          p[0] + s * (q[0] - p[0]),
          p[1] + s * (q[1] - p[1]),
          p[2] + s * (q[2] - p[2]),
        ]);
      }
    }
    poly = out;
    for (let i = 1; i + 1 < poly.length; i++) {
      v += dot(poly[0], cross(poly[i], poly[i + 1])) / 6;
    }
  }
  return v;
}

export type MeshReport = {
  triangles: number;
  vertices: number;
  /** Directed edges used other than once, or whose reverse is not used exactly once. */
  badEdges: number;
  zeroAreaTriangles: number;
  degenerateIndexTriangles: number;
  /** Pairs of vertices closer than 1e-6 mm. */
  repeatedPoints: number;
  unusedVertices: number;
  signedVolume: number;
};

/**
 * Closedness and orientation: every edge is used by exactly two triangles,
 * once in each direction; no triangle of zero area; no repeated point;
 * positive signed volume.
 */
export function checkMesh(mesh: FlatMesh): MeshReport {
  const triangles = mesh.indices.length / 3;
  const vertices = mesh.positions.length / 3;
  const used = new Uint8Array(vertices);
  const directed = new Map<number, number>();
  let degenerateIndexTriangles = 0;
  let zeroAreaTriangles = 0;
  for (let t = 0; t < triangles; t++) {
    const ids = [
      mesh.indices[3 * t],
      mesh.indices[3 * t + 1],
      mesh.indices[3 * t + 2],
    ];
    if (ids[0] === ids[1] || ids[1] === ids[2] || ids[0] === ids[2]) {
      degenerateIndexTriangles++;
    }
    for (let k = 0; k < 3; k++) {
      used[ids[k]] = 1;
      const key = ids[k] * vertices + ids[(k + 1) % 3];
      directed.set(key, (directed.get(key) ?? 0) + 1);
    }
    const [a, b, c] = triangle(mesh, t);
    if (len(cross(sub(b, a), sub(c, a))) <= 1e-9) zeroAreaTriangles++;
  }
  let badEdges = 0;
  for (const [key, count] of directed) {
    const from = Math.floor(key / vertices);
    const to = key % vertices;
    if (count !== 1 || directed.get(to * vertices + from) !== 1) badEdges++;
  }

  // Repeated points: a hash on a 1e-6 grid, looking in the neighbouring cells.
  const grid = new Map<string, number[]>();
  let repeatedPoints = 0;
  for (let i = 0; i < vertices; i++) {
    const p = vertex(mesh, i);
    const cell = p.map((x) => Math.floor(x / 1e-6));
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (const j of grid.get(
            `${cell[0] + dx},${cell[1] + dy},${cell[2] + dz}`,
          ) ?? []) {
            if (len(sub(p, vertex(mesh, j))) < 1e-6) repeatedPoints++;
          }
        }
      }
    }
    const key = cell.join(",");
    const list = grid.get(key);
    if (list) list.push(i);
    else grid.set(key, [i]);
  }

  return {
    triangles,
    vertices,
    badEdges,
    zeroAreaTriangles,
    degenerateIndexTriangles,
    repeatedPoints,
    unusedVertices: used.reduce((n, u) => n + (u ? 0 : 1), 0),
    signedVolume: signedVolume(mesh),
  };
}

/** True when the report says the mesh is one closed, outward-facing surface. */
export function isClean(r: MeshReport): boolean {
  return (
    r.badEdges === 0 &&
    r.zeroAreaTriangles === 0 &&
    r.degenerateIndexTriangles === 0 &&
    r.repeatedPoints === 0 &&
    r.unusedVertices === 0 &&
    r.signedVolume > 0
  );
}

/** Distance from a point to a triangle (the closest point, by Ericson's method). */
export function pointTriangleDistance(
  p: Point,
  a: Point,
  b: Point,
  c: Point,
): number {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  const closest = (q: Point) => len(sub(p, q));
  if (d1 <= 0 && d2 <= 0) return closest(a);
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return closest(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return closest([a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2]]);
  }
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return closest(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return closest([a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2]]);
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return closest([
      b[0] + w * (c[0] - b[0]),
      b[1] + w * (c[1] - b[1]),
      b[2] + w * (c[2] - b[2]),
    ]);
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return closest([
    a[0] + ab[0] * v + ac[0] * w,
    a[1] + ab[1] * v + ac[1] * w,
    a[2] + ab[2] * v + ac[2] * w,
  ]);
}

/** Largest distance from any of the points to the surface of the mesh. */
export function maxDistanceToSurface(points: Point[], mesh: FlatMesh): number {
  const n = mesh.indices.length / 3;
  const tris = Array.from({ length: n }, (_, t) => triangle(mesh, t));
  let worst = 0;
  for (const p of points) {
    let best = Infinity;
    for (const [a, b, c] of tris) {
      const d = pointTriangleDistance(p, a, b, c);
      if (d < best) best = d;
    }
    if (best > worst) worst = best;
  }
  return worst;
}

/** Vertices and the centre of every triangle: the points a surface comparison tries. */
export function samplePoints(mesh: FlatMesh): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < mesh.positions.length / 3; i++)
    points.push(vertex(mesh, i));
  const n = mesh.indices.length / 3;
  for (let t = 0; t < n; t++) {
    const [a, b, c] = triangle(mesh, t);
    points.push([
      (a[0] + b[0] + c[0]) / 3,
      (a[1] + b[1] + c[1]) / 3,
      (a[2] + b[2] + c[2]) / 3,
    ]);
  }
  return points;
}

/**
 * Does the open segment from p to q pass through the inside of the triangle
 * (a, b, c)? "Inside" keeps away from the triangle's edges and from the
 * segment's ends by `margin`, so surfaces that only touch (shared edges and
 * corners, one face resting on another) are not counted, only real crossings.
 */
function segmentPiercesTriangle(
  p: Point,
  q: Point,
  a: Point,
  b: Point,
  c: Point,
  margin: number,
): boolean {
  const dir = sub(q, p);
  const e1 = sub(b, a);
  const e2 = sub(c, a);
  const h = cross(dir, e2);
  const det = dot(e1, h);
  // Parallel or coplanar (judged against the lengths, so that rounding in a
  // long thin triangle is not mistaken for a crossing).
  if (Math.abs(det) <= 1e-9 * len(e1) * len(e2) * len(dir)) return false;
  const f = 1 / det;
  const s = sub(p, a);
  const u = f * dot(s, h);
  if (u <= margin || u >= 1 - margin) return false;
  const qv = cross(s, e1);
  const v = f * dot(dir, qv);
  if (v <= margin || u + v >= 1 - margin) return false;
  const t = f * dot(e2, qv);
  return t > margin && t < 1 - margin;
}

/**
 * Pairs of triangles that cross each other (one's edge passes through the
 * other's inside). A closed mesh whose edges all pair up can still cross
 * itself; this is the check for that. Triangles that share a vertex are
 * compared through their free edges only. Coplanar overlaps are not seen.
 * Returns the number of crossing pairs and the first few as text.
 */
export function findCrossings(
  mesh: FlatMesh,
  limit = 5,
): { count: number; examples: string[] } {
  const n = mesh.indices.length / 3;
  const tris = Array.from({ length: n }, (_, t) => triangle(mesh, t));
  const ids = Array.from({ length: n }, (_, t) => [
    mesh.indices[3 * t],
    mesh.indices[3 * t + 1],
    mesh.indices[3 * t + 2],
  ]);
  const lo = tris.map((tr) =>
    [0, 1, 2].map((k) => Math.min(...tr.map((p) => p[k]))),
  );
  const hi = tris.map((tr) =>
    [0, 1, 2].map((k) => Math.max(...tr.map((p) => p[k]))),
  );
  const order = Array.from({ length: n }, (_, t) => t).sort(
    (i, j) => lo[i][0] - lo[j][0],
  );
  const margin = 1e-6;
  let count = 0;
  const examples: string[] = [];
  let active: number[] = [];
  for (const t of order) {
    active = active.filter((o) => hi[o][0] >= lo[t][0] - 1e-9);
    for (const o of active) {
      if (
        hi[o][1] < lo[t][1] - 1e-9 ||
        lo[o][1] > hi[t][1] + 1e-9 ||
        hi[o][2] < lo[t][2] - 1e-9 ||
        lo[o][2] > hi[t][2] + 1e-9
      ) {
        continue;
      }
      const shared = ids[t].filter((i) => ids[o].includes(i));
      if (shared.length >= 2) continue;
      let crossing = false;
      for (const [x, y] of [
        [t, o],
        [o, t],
      ]) {
        const [a, b, c] = tris[y];
        for (let k = 0; k < 3 && !crossing; k++) {
          // With a shared corner only the edge opposite it can pierce.
          if (shared.length === 1 && ids[x][k] === shared[0]) continue;
          if (shared.length === 1 && ids[x][(k + 1) % 3] === shared[0])
            continue;
          if (
            segmentPiercesTriangle(
              tris[x][k],
              tris[x][(k + 1) % 3],
              a,
              b,
              c,
              margin,
            )
          ) {
            crossing = true;
          }
        }
        if (crossing) break;
      }
      if (crossing) {
        count++;
        if (examples.length < limit) {
          examples.push(
            `${JSON.stringify(tris[t].map((p) => p.map((v) => Math.round(v * 1000) / 1000)))} crosses ${JSON.stringify(tris[o].map((p) => p.map((v) => Math.round(v * 1000) / 1000)))}`,
          );
        }
      }
    }
    active.push(t);
  }
  return { count, examples };
}
