import "server-only";
import type { Mesh, Vec3 } from "./geometry";
import type { Look } from "./materials";

/**
 * A small software renderer: a depth buffer, a key, a fill and a rim light
 * with a studio-like reflection, edges drawn where the surface changes, a soft
 * shadow on the ground when asked, and a box-filter down to the final size.
 * It works on supersampled buffers (`ss` samples a side) and returns straight
 * (not premultiplied) RGBA.
 */

export type RasteriseOptions = {
  /** The final size in pixels. */
  width: number;
  height: number;
  /** Samples per pixel along each side. */
  ss: number;
  pose: "lying" | "standing";
  /** Turn of the part about the vertical and tilt of the camera, in degrees. */
  yaw: number;
  pitch: number;
  look: Look;
  /** The look of the surfaces with ids 40 to 49 (the nylon ring of a lock nut); `look` when absent. */
  nylon?: Look;
  /** Edge line width in output pixels and how opaque it is (0 to 1). */
  line: number;
  edgeAlpha: number;
  /** Depth step, in mm, that counts as an edge between two surfaces of one patch. */
  depthJump: number;
  shadow: boolean;
  shadowAlpha: number;
  /** Space left round the part, as a fraction of the size. */
  pad: number;
};

const norm3 = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export function rasterise(mesh: Mesh, opt: RasteriseOptions): Buffer {
  const { width, height, ss } = opt;
  const W = width * ss;
  const H = height * ss;
  const size = Math.max(width, height);
  const yaw = (opt.yaw * Math.PI) / 180;
  const pit = (opt.pitch * Math.PI) / 180;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pit);
  const sp = Math.sin(pit);
  const stand = opt.pose === "standing";

  // model axis +z -> world +x (lying) or down (standing), then yaw about the vertical
  const world = (x: number, y: number, z: number, out: Vec3) => {
    const X = stand ? x : z;
    const Y = stand ? -z : y;
    const Z = stand ? y : -x;
    out[0] = X * cy + Z * sy;
    out[1] = Y;
    out[2] = -X * sy + Z * cy;
  };
  const view = (x: number, y: number, z: number, out: Vec3) => {
    out[0] = x;
    out[1] = y * cp - z * sp;
    out[2] = y * sp + z * cp;
  };

  const Lw = norm3([-0.45, 0.85, 0.45]);
  const tmp: Vec3 = [0, 0, 0];
  const tmp2: Vec3 = [0, 0, 0];
  view(...Lw, tmp);
  const Lk = norm3([tmp[0], tmp[1], tmp[2]]);
  const Lf = norm3([0.7, 0.15, 0.55]);
  const Lr = norm3([0.35, 0.5, -0.8]);

  const n = mesh.count;
  const pv = new Float64Array(n * 9);
  const nv = new Float64Array(n * 9);
  const pw = new Float64Array(n * 9);
  let yGround = Infinity;
  for (let t = 0; t < n; t++) {
    for (let c = 0; c < 3; c++) {
      const o = t * 9 + c * 3;
      world(
        mesh.positions[o] as number,
        mesh.positions[o + 1] as number,
        mesh.positions[o + 2] as number,
        tmp,
      );
      pw[o] = tmp[0];
      pw[o + 1] = tmp[1];
      pw[o + 2] = tmp[2];
      if (tmp[1] < yGround) yGround = tmp[1];
      view(tmp[0], tmp[1], tmp[2], tmp2);
      pv[o] = tmp2[0];
      pv[o + 1] = tmp2[1];
      pv[o + 2] = tmp2[2];
      world(
        mesh.normals[o] as number,
        mesh.normals[o + 1] as number,
        mesh.normals[o + 2] as number,
        tmp,
      );
      view(tmp[0], tmp[1], tmp[2], tmp2);
      nv[o] = tmp2[0];
      nv[o + 1] = tmp2[1];
      nv[o + 2] = tmp2[2];
    }
  }
  // the shadow: every point pushed along the light onto the ground
  let sv: Float64Array | undefined;
  if (opt.shadow) {
    sv = new Float64Array(n * 9);
    for (let i = 0; i < n * 3; i++) {
      const o = i * 3;
      const k = ((pw[o + 1] as number) - yGround) / (Lw[1] as number);
      view(
        (pw[o] as number) - (Lw[0] as number) * k,
        yGround,
        (pw[o + 2] as number) - (Lw[2] as number) * k,
        tmp,
      );
      sv[o] = tmp[0];
      sv[o + 1] = tmp[1];
      sv[o + 2] = tmp[2];
    }
  }

  // frame the part (and its shadow)
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  const grow = (arr: Float64Array) => {
    for (let i = 0; i < n * 3; i++) {
      const x = arr[i * 3] as number;
      const y = arr[i * 3 + 1] as number;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  };
  grow(pv);
  if (sv) grow(sv);
  const pad = opt.pad * W;
  const sc = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0));
  const ox = W / 2 - (sc * (x0 + x1)) / 2;
  const oy = H / 2 + (sc * (y0 + y1)) / 2;

  const zb = new Float32Array(W * H).fill(-Infinity);
  const idb = new Int16Array(W * H);
  const nb = new Float32Array(W * H * 3);

  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const ax = ox + sc * (pv[o] as number);
    const ay = oy - sc * (pv[o + 1] as number);
    const az = pv[o + 2] as number;
    const bx = ox + sc * (pv[o + 3] as number);
    const by = oy - sc * (pv[o + 4] as number);
    const bz = pv[o + 5] as number;
    const cx = ox + sc * (pv[o + 6] as number);
    const cyy = oy - sc * (pv[o + 7] as number);
    const cz = pv[o + 8] as number;
    const area = (bx - ax) * (cyy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-9) continue;
    const minx = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
    const maxx = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
    const miny = Math.max(0, Math.floor(Math.min(ay, by, cyy)));
    const maxy = Math.min(H - 1, Math.ceil(Math.max(ay, by, cyy)));
    const id = mesh.ids[t] as number;
    for (let y = miny; y <= maxy; y++) {
      const py = y + 0.5;
      for (let x = minx; x <= maxx; x++) {
        const px = x + 0.5;
        const w0 = ((bx - px) * (cyy - py) - (by - py) * (cx - px)) / area;
        const w1 = ((cx - px) * (ay - py) - (cyy - py) * (ax - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const i = y * W + x;
        const z = w0 * az + w1 * bz + w2 * cz;
        if (z <= (zb[i] as number)) continue;
        zb[i] = z;
        idb[i] = id;
        nb[i * 3] =
          w0 * (nv[o] as number) +
          w1 * (nv[o + 3] as number) +
          w2 * (nv[o + 6] as number);
        nb[i * 3 + 1] =
          w0 * (nv[o + 1] as number) +
          w1 * (nv[o + 4] as number) +
          w2 * (nv[o + 7] as number);
        nb[i * 3 + 2] =
          w0 * (nv[o + 2] as number) +
          w1 * (nv[o + 5] as number) +
          w2 * (nv[o + 8] as number);
      }
    }
  }

  // the shadow mask
  const sh = new Float32Array(opt.shadow ? W * H : 0);
  if (sv) {
    for (let t = 0; t < n; t++) {
      const o = t * 9;
      const ax = ox + sc * (sv[o] as number);
      const ay = oy - sc * (sv[o + 1] as number);
      const bx = ox + sc * (sv[o + 3] as number);
      const by = oy - sc * (sv[o + 4] as number);
      const cx = ox + sc * (sv[o + 6] as number);
      const cyy = oy - sc * (sv[o + 7] as number);
      const area = (bx - ax) * (cyy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-9) continue;
      const minx = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
      const maxx = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
      const miny = Math.max(0, Math.floor(Math.min(ay, by, cyy)));
      const maxy = Math.min(H - 1, Math.ceil(Math.max(ay, by, cyy)));
      for (let y = miny; y <= maxy; y++) {
        const py = y + 0.5;
        for (let x = minx; x <= maxx; x++) {
          const px = x + 0.5;
          const w0 = ((bx - px) * (cyy - py) - (by - py) * (cx - px)) / area;
          const w1 = ((cx - px) * (ay - py) - (cyy - py) * (ax - px)) / area;
          if (w0 < 0 || w1 < 0 || 1 - w0 - w1 < 0) continue;
          sh[y * W + x] = 1;
        }
      }
    }
  }

  // shading
  const look = opt.look;
  const col = new Float32Array(W * H * 3);
  const covered = new Uint8Array(W * H);
  const Hk = norm3([Lk[0], Lk[1], Lk[2] + 1]);
  for (let i = 0; i < W * H; i++) {
    if (zb[i] === -Infinity) continue;
    covered[i] = 1;
    let nx = nb[i * 3] as number;
    let ny = nb[i * 3 + 1] as number;
    let nz = nb[i * 3 + 2] as number;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    if (nz < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const dk = Math.max(0, nx * Lk[0] + ny * Lk[1] + nz * Lk[2]);
    const df = Math.max(0, nx * Lf[0] + ny * Lf[1] + nz * Lf[2]);
    const dr = Math.max(0, nx * Lr[0] + ny * Lr[1] + nz * Lr[2]);
    // a studio reflection: bright above, a dark band at the horizon, a little bounce from below
    const ry = 2 * ny * nz;
    const env =
      ry > 0.25
        ? 0.55 + 0.45 * Math.min(1, (ry - 0.25) / 0.5)
        : ry > -0.1
          ? 0.18 + (0.37 * (ry + 0.1)) / 0.35
          : 0.3;
    const id = idb[i] as number;
    const m = id >= 40 && id < 50 && opt.nylon ? opt.nylon : look;
    const spec =
      (nx * Hk[0] + ny * Hk[1] + nz * Hk[2] > 0
        ? (nx * Hk[0] + ny * Hk[1] + nz * Hk[2]) ** m.gloss
        : 0) * m.spec;
    // inside a socket or a bore it is darker
    const deep = id >= 10 && id < 30 ? 0.5 : id >= 30 && id < 40 ? 0.6 : 1;
    for (let c = 0; c < 3; c++) {
      const base = m.base[c] as number;
      const diffuse = base * (0.22 + 0.85 * dk + 0.22 * df + m.rim * dr);
      col[i * 3 + c] = Math.min(
        1,
        ((1 - m.env * 0.45) * diffuse +
          m.env * 0.45 * base * 1.9 * env +
          spec) *
          deep,
      );
    }
  }

  // edges: where the surface id changes or the depth jumps
  const edge = new Uint8Array(W * H);
  const jump = opt.depthJump;
  const mark = (i: number, j: number) => {
    const a = zb[i] !== -Infinity;
    const b = zb[j] !== -Infinity;
    let isEdge = a !== b;
    if (!isEdge && a && b) {
      const dz = Math.abs((zb[i] as number) - (zb[j] as number));
      const ia = idb[i] as number;
      const ib = idb[j] as number;
      isEdge = ia !== ib ? ia < 100 || ib < 100 || dz > jump : dz > jump * 3;
    }
    if (isEdge) {
      edge[i] = 1;
      edge[j] = 1;
    }
  };
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      mark(i, i + 1);
      mark(i, i + W);
    }
  }
  const lw = Math.max(1, Math.round((opt.line * ss) / 2));
  const ed = new Uint8Array(W * H);
  const lw2 = lw * lw + 1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!edge[y * W + x]) continue;
      for (let dy = -lw; dy <= lw; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -lw; dx <= lw; dx++) {
          if (dx * dx + dy * dy > lw2) continue;
          const xx = x + dx;
          if (xx < 0 || xx >= W) continue;
          ed[yy * W + xx] = 1;
        }
      }
    }
  }

  // blur the shadow (three box passes)
  if (opt.shadow) {
    const r = Math.round(ss * size * 0.012) + 1;
    const buf = new Float32Array(W * H);
    for (let pass = 0; pass < 3; pass++) {
      for (let y = 0; y < H; y++) {
        let acc = 0;
        for (let x = -r; x < W; x++) {
          if (x + r < W) acc += sh[y * W + x + r] as number;
          if (x - r - 1 >= 0) acc -= sh[y * W + x - r - 1] as number;
          if (x >= 0) buf[y * W + x] = acc / (2 * r + 1);
        }
      }
      for (let x = 0; x < W; x++) {
        let acc = 0;
        for (let y = -r; y < H; y++) {
          if (y + r < H) acc += buf[(y + r) * W + x] as number;
          if (y - r - 1 >= 0) acc -= buf[(y - r - 1) * W + x] as number;
          if (y >= 0) sh[y * W + x] = acc / (2 * r + 1);
        }
      }
    }
  }

  // composite, and filter down to the final size
  const out = Buffer.alloc(width * height * 4);
  const [er, eg, eb] = look.edgeColor;
  const ea = opt.edgeAlpha * look.edgeStrength;
  const sa = opt.shadowAlpha;
  const samples = ss * ss;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let dy = 0; dy < ss; dy++) {
        for (let dx = 0; dx < ss; dx++) {
          const i = (y * ss + dy) * W + x * ss + dx;
          let pr = 0;
          let pg = 0;
          let pb = 0;
          let pa = 0;
          if (opt.shadow && (sh[i] as number) > 0) pa = (sh[i] as number) * sa;
          const solid = covered[i] === 1;
          if (solid) {
            pr = col[i * 3] as number;
            pg = col[i * 3 + 1] as number;
            pb = col[i * 3 + 2] as number;
            pa = 1;
          }
          if (ed[i]) {
            const keep = pa ? 1 - ea : 0;
            pr = pr * keep + er * ea;
            pg = pg * keep + eg * ea;
            pb = pb * keep + eb * ea;
            pa = Math.max(pa, ea);
          }
          r += pr * pa;
          g += pg * pa;
          b += pb * pa;
          a += pa;
        }
      }
      const o = (y * width + x) * 4;
      if (a > 0) {
        out[o] = Math.round((255 * r) / a);
        out[o + 1] = Math.round((255 * g) / a);
        out[o + 2] = Math.round((255 * b) / a);
      }
      out[o + 3] = Math.round((255 * a) / samples);
    }
  }
  return out;
}
