import "server-only";

/**
 * Surfaces and their triangles. A part is a list of parametric patches
 * f(u, v) -> [x, y, z] (u runs round, v along or across); `tessellate` turns
 * them into flat arrays of triangles with a normal at each corner (smooth
 * patches) or one flat normal (faceted ones) and an id that says which
 * surface a triangle belongs to, which the renderer uses to find edges.
 */

export type Vec3 = [number, number, number];

export const TAU = Math.PI * 2;

export type Patch = {
  /** Surface id. Ids 10 to 29 are inside a socket, 30 to 39 inside a bore: they are shaded darker. */
  id: number;
  /** When set, the id increases by one for each of this many equal steps of u (the six faces of a hexagon). */
  faceIds?: number;
  /** True: normals are taken from the surface. False: each triangle is flat. */
  smooth: boolean;
  /** Steps of u and of v. */
  nu: number;
  nv: number;
  f: (u: number, v: number) => Vec3;
};

/** Triangles as flat arrays: nine numbers per triangle in `positions` and `normals`, one id per triangle. */
export type Mesh = {
  positions: Float32Array;
  normals: Float32Array;
  ids: Int16Array;
  count: number;
};

/** Radius of a regular hexagon (across flats `af`) in the direction `th`. */
export function hexRadius(af: number, th: number): number {
  const sixth = Math.PI / 3;
  const a = (((th % sixth) + sixth) % sixth) - Math.PI / 6;
  return af / 2 / Math.cos(a);
}

/** The cylinder point for angle `th` at radius `r` and height `z`. */
export function polar(r: number, th: number, z: number): Vec3 {
  return [r * Math.cos(th), r * Math.sin(th), z];
}

const E = 1e-4;

export function tessellate(patches: readonly Patch[]): Mesh {
  let total = 0;
  for (const p of patches) total += p.nu * p.nv * 2;
  const positions = new Float32Array(total * 9);
  const normals = new Float32Array(total * 9);
  const ids = new Int16Array(total);
  let count = 0;

  for (const p of patches) {
    const { nu, nv, f } = p;
    const stride = nv + 1;
    const pts = new Float64Array((nu + 1) * stride * 3);
    const nrm = p.smooth ? new Float64Array((nu + 1) * stride * 3) : undefined;
    for (let i = 0; i <= nu; i++) {
      for (let j = 0; j <= nv; j++) {
        const u = i / nu;
        const v = j / nv;
        const at = (i * stride + j) * 3;
        const point = f(u, v);
        pts[at] = point[0];
        pts[at + 1] = point[1];
        pts[at + 2] = point[2];
        if (nrm) {
          const a = f(u + E, v);
          const b = f(u - E, v);
          const c = f(u, Math.min(1, v + E));
          const d = f(u, Math.max(0, v - E));
          const du: Vec3 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
          const dv: Vec3 = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
          const nx = du[1] * dv[2] - du[2] * dv[1];
          const ny = du[2] * dv[0] - du[0] * dv[2];
          const nz = du[0] * dv[1] - du[1] * dv[0];
          const len = Math.hypot(nx, ny, nz) || 1;
          nrm[at] = nx / len;
          nrm[at + 1] = ny / len;
          nrm[at + 2] = nz / len;
        }
      }
    }
    const corner = (i: number, j: number) => (i * stride + j) * 3;
    const emit = (q: number, r: number, s: number, id: number) => {
      const ux = pts[r] - pts[q];
      const uy = pts[r + 1] - pts[q + 1];
      const uz = pts[r + 2] - pts[q + 2];
      const vx = pts[s] - pts[q];
      const vy = pts[s + 1] - pts[q + 1];
      const vz = pts[s + 2] - pts[q + 2];
      const gx = uy * vz - uz * vy;
      const gy = uz * vx - ux * vz;
      const gz = ux * vy - uy * vx;
      const glen = Math.hypot(gx, gy, gz);
      if (glen < 1e-12) return;
      const o = count * 9;
      const corners = [q, r, s];
      for (let c = 0; c < 3; c++) {
        const src = corners[c] as number;
        positions[o + c * 3] = pts[src] as number;
        positions[o + c * 3 + 1] = pts[src + 1] as number;
        positions[o + c * 3 + 2] = pts[src + 2] as number;
        if (nrm) {
          normals[o + c * 3] = nrm[src] as number;
          normals[o + c * 3 + 1] = nrm[src + 1] as number;
          normals[o + c * 3 + 2] = nrm[src + 2] as number;
        } else {
          normals[o + c * 3] = gx / glen;
          normals[o + c * 3 + 1] = gy / glen;
          normals[o + c * 3 + 2] = gz / glen;
        }
      }
      ids[count] = id;
      count++;
    };
    for (let i = 0; i < nu; i++) {
      const id = p.faceIds ? p.id + Math.floor((i / nu) * p.faceIds) : p.id;
      for (let j = 0; j < nv; j++) {
        const a = corner(i, j);
        const b = corner(i + 1, j);
        const c = corner(i + 1, j + 1);
        const d = corner(i, j + 1);
        emit(a, b, c, id);
        emit(a, c, d, id);
      }
    }
  }
  return { positions, normals, ids, count };
}
