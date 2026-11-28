import "server-only";
import {
  BHCS_HEAD,
  FHCS_HEAD,
  INSERT_TYPICAL,
  NUT_BODY,
  type ScrewHead,
  SHCS_HEAD,
  THREAD_DIAMETER,
  THREAD_PITCH,
  type ThreadSize,
  WASHER_BODY,
} from "@/lib/part-picture/dimensions";
import type { PartDrawing } from "@/lib/part-picture/drawing";
import { hexRadius, type Patch, polar, TAU } from "./geometry";

/**
 * The parts, as patches. Each is modelled from the published dimensions in
 * src/lib/part-picture/dimensions.ts, with its axis along +z. A screw has its
 * head at z <= 0 and its thread from z = 0 to its length; a nut, washer or
 * insert stands on z = 0.
 */

export type ModelOptions = {
  /**
   * Makes the thread pitch coarser by this factor (1 is true to the standard).
   * At small sizes a true thread is finer than a pixel and turns into grey
   * mush; a coarser one still reads as a thread.
   */
  pitchScale: number;
  /** 0 to 1: how finely round surfaces are cut. 1 is the full cut used for large pictures. */
  detail: number;
};

export type Model = {
  patches: Patch[];
  /** "lying": the axis points along the picture, like a screw on a bench. "standing": the axis is vertical. */
  pose: "lying" | "standing";
};

/** A step count for a round surface: `n` at full detail, never fewer than 24. */
const steps = (n: number, detail: number) =>
  Math.max(24, Math.round(n * detail));

/** One pitch of the ISO metric profile, 0 to 1 where 1 is the crest. */
function threadProfile(turn: number): number {
  const w = turn - Math.floor(turn);
  const crest = 1 / 16;
  const flank = 0.3542;
  const root = 1 - 2 * crest - 2 * flank;
  if (w < crest) return 1;
  if (w < crest + flank) return 1 - (w - crest) / flank;
  if (w < crest + flank + root) return 0;
  if (w < crest + 2 * flank + root) return (w - crest - flank - root) / flank;
  return 1;
}

type ShankSpec = { d: number; P: number; L: number };

function shankPatches(
  o: ShankSpec,
  zStart: number,
  opt: ModelOptions,
): Patch[] {
  const rM = o.d / 2;
  const depth = 0.6134 * o.P;
  const Pd = o.P * opt.pitchScale;
  const dd = depth * opt.pitchScale * 0.8;
  const chamfer = Pd * 1.1;
  const rEnd = rM - chamfer * 0.75;
  const L = o.L;
  const nu = steps(120, opt.detail);
  const radiusAt = (u: number, z: number) => {
    let r = rM - dd * (1 - threadProfile(z / Pd - u));
    r = Math.min(r, rM - Math.max(0, z - (L - chamfer)) * 0.75);
    // run-out under the head
    if (z < zStart + Pd * 0.6) {
      r = Math.max(r, rM - (dd * (z - zStart)) / (Pd * 0.6));
    }
    return r;
  };
  const turns = (L - zStart) / Pd;
  const nv = Math.min(900, Math.ceil(turns * Math.max(6, 16 * opt.detail)));
  return [
    {
      id: 1,
      smooth: true,
      nu,
      nv,
      f: (u, v) => {
        const z = zStart + v * (L - zStart);
        return polar(radiusAt(u, z), TAU * u, z);
      },
    },
    {
      id: 6,
      smooth: false,
      nu: steps(48, opt.detail),
      nv: 2,
      f: (u, v) => polar(v * rEnd, TAU * u, L),
    },
  ];
}

function socketPatches(
  af: number,
  zRim: number | ((r: number) => number),
  zFloor: number,
  idBase: number,
  detail: number,
): Patch[] {
  const nu = steps(48, Math.max(detail, 0.5));
  return [
    {
      id: idBase,
      faceIds: 6,
      smooth: false,
      nu,
      nv: 3,
      f: (u, v) => {
        const th = TAU * u;
        const r = hexRadius(af, th);
        const z0 = typeof zRim === "function" ? zRim(r) : zRim;
        return polar(r, th, z0 + v * (zFloor - z0));
      },
    },
    {
      id: idBase + 8,
      smooth: false,
      nu,
      nv: 2,
      f: (u, v) => {
        const th = TAU * u;
        return polar(v * hexRadius(af, th), th, zFloor);
      },
    },
  ];
}

type ScrewSpec = ShankSpec & ScrewHead;

/** ISO 4762: a cylinder head with a flat top and a small chamfer. */
function shcs(o: ScrewSpec, opt: ModelOptions): Patch[] {
  const R = o.dk / 2;
  const k = o.k;
  const ch = o.dk * 0.05;
  const rM = o.d / 2;
  const nu = steps(96, opt.detail);
  return [
    {
      id: 2,
      smooth: true,
      nu,
      nv: 4,
      f: (u, v) => polar(R, TAU * u, -k + ch + v * (k - ch)),
    },
    {
      id: 3,
      smooth: true,
      nu,
      nv: 2,
      f: (u, v) => polar(R - ch + v * ch, TAU * u, -k + v * ch),
    },
    {
      id: 4,
      smooth: false,
      nu,
      nv: 4,
      f: (u, v) => {
        const th = TAU * u;
        const r0 = hexRadius(o.s, th);
        return polar(r0 + v * (R - ch - r0), th, -k);
      },
    },
    {
      id: 5,
      smooth: false,
      nu,
      nv: 2,
      f: (u, v) => polar(rM + v * (R - rM), TAU * u, 0),
    },
    ...socketPatches(o.s, -k, -k + o.t, 10, opt.detail),
    ...shankPatches(o, 0, opt),
  ];
}

/** ISO 7380-1: a spherical cap on a short rim. */
function bhcs(o: ScrewSpec, opt: ModelOptions): Patch[] {
  const R = o.dk / 2;
  const k = o.k;
  const rim = k * 0.16;
  const h = k - rim;
  const rho = (R * R + h * h) / (2 * h);
  const rM = o.d / 2;
  const nu = steps(96, opt.detail);
  const zd = (r: number) =>
    -k + rho - Math.sqrt(Math.max(0, rho * rho - r * r));
  return [
    {
      id: 2,
      smooth: true,
      nu,
      nv: Math.max(6, Math.round(14 * Math.max(opt.detail, 0.5))),
      f: (u, v) => {
        const th = TAU * u;
        const r0 = hexRadius(o.s, th);
        const r = r0 + v * (R - r0);
        return polar(r, th, zd(r));
      },
    },
    {
      id: 3,
      smooth: true,
      nu,
      nv: 2,
      f: (u, v) => polar(R, TAU * u, -rim + v * rim),
    },
    {
      id: 5,
      smooth: false,
      nu,
      nv: 2,
      f: (u, v) => polar(rM + v * (R - rM), TAU * u, 0),
    },
    ...socketPatches(o.s, zd, -k + o.t, 10, opt.detail),
    ...shankPatches(o, 0, opt),
  ];
}

/**
 * ISO 10642: a countersunk head, flat on top. The nominal length is measured
 * from the top of the head, so the thread is the length less the head height.
 */
function fhcs(o: ScrewSpec, opt: ModelOptions): Patch[] {
  const R = o.dk / 2;
  const k = o.k;
  const rM = o.d / 2;
  const ch = Math.max(0.05, k * 0.045);
  const nu = steps(96, opt.detail);
  return [
    {
      id: 2,
      smooth: true,
      nu,
      nv: 6,
      f: (u, v) => polar(R + v * (rM - R), TAU * u, -k + ch + v * (k - ch)),
    },
    {
      id: 3,
      smooth: true,
      nu,
      nv: 2,
      f: (u, v) => polar(R, TAU * u, -k + v * ch),
    },
    {
      id: 4,
      smooth: false,
      nu,
      nv: 4,
      f: (u, v) => {
        const th = TAU * u;
        const r0 = hexRadius(o.s, th);
        return polar(r0 + v * (R - r0), th, -k);
      },
    },
    ...socketPatches(o.s, -k, -k + o.t, 10, opt.detail),
    ...shankPatches({ ...o, L: Math.max(o.L - k, 0.5) }, 0, opt),
  ];
}

/** An internal thread seen from the open end. */
function bore(
  d: number,
  P: number,
  z0: number,
  z1: number,
  opt: ModelOptions,
): Patch[] {
  const rM = d / 2;
  const Pd = P * opt.pitchScale;
  const dd = 0.54 * P * opt.pitchScale * 0.8;
  const turns = (z1 - z0) / Pd;
  return [
    {
      id: 30,
      smooth: true,
      nu: steps(96, opt.detail),
      nv: Math.min(600, Math.ceil(turns * Math.max(5, 14 * opt.detail))),
      f: (u, v) => {
        const z = z0 + v * (z1 - z0);
        const r = rM - dd * threadProfile(z / Pd - u);
        return polar(r, TAU * u, z);
      },
    },
  ];
}

/** ISO 4032: a hexagon with chamfered corners and a threaded hole. */
function nut(
  o: { d: number; P: number; s: number; m: number },
  opt: ModelOptions,
): Patch[] {
  const { m, s } = o;
  const rc = (s / 2) * 0.97;
  const rb = o.d / 2 - 0.54 * o.P;
  const tan = Math.tan(Math.PI / 6);
  const zc = (r: number) => Math.max(0, (r - rc) * tan);
  const nu = steps(96, opt.detail);
  return [
    {
      id: 4,
      smooth: false,
      nu,
      nv: 3,
      f: (u, v) => polar(rb + v * (rc - rb), TAU * u, 0),
    },
    {
      id: 3,
      smooth: true,
      nu,
      nv: 5,
      f: (u, v) => {
        const th = TAU * u;
        const r1 = hexRadius(s, th);
        const r = rc + v * (r1 - rc);
        return polar(r, th, zc(r));
      },
    },
    {
      id: 100,
      faceIds: 6,
      smooth: false,
      nu,
      nv: 3,
      f: (u, v) => {
        const th = TAU * u;
        const r = hexRadius(s, th);
        const z0 = zc(r);
        return polar(r, th, z0 + v * (m - 2 * z0));
      },
    },
    {
      id: 5,
      smooth: true,
      nu,
      nv: 5,
      f: (u, v) => {
        const th = TAU * u;
        const r1 = hexRadius(s, th);
        const r = rc + v * (r1 - rc);
        return polar(r, th, m - zc(r));
      },
    },
    ...bore(o.d, o.P, 0, m, opt),
  ];
}

/** ISO 7089: a flat ring with its outer edge rounded off a little. */
function washer(
  o: { d1: number; d2: number; h: number },
  opt: ModelOptions,
): Patch[] {
  const r1 = o.d1 / 2;
  const r2 = o.d2 / 2;
  const h = o.h;
  const e = Math.min(0.08, h * 0.2);
  const nu = steps(96, opt.detail);
  return [
    {
      id: 4,
      smooth: false,
      nu,
      nv: 3,
      f: (u, v) => polar(r1 + v * (r2 - e - r1), TAU * u, 0),
    },
    {
      id: 3,
      smooth: true,
      nu,
      nv: 2,
      f: (u, v) => polar(r2 - e + v * e, TAU * u, v * e),
    },
    {
      id: 2,
      smooth: true,
      nu,
      nv: 2,
      f: (u, v) => polar(r2, TAU * u, e + v * (h - e)),
    },
    {
      id: 31,
      smooth: true,
      nu,
      nv: 2,
      f: (u, v) => polar(r1, TAU * u, v * h),
    },
  ];
}

/** A heat-set insert: two knurled bands, one slanted each way, a groove between, a threaded bore. */
function insert(
  o: { d: number; P: number; od: number; L: number },
  opt: ModelOptions,
): Patch[] {
  const R = o.od / 2;
  const L = o.L;
  const g0 = L * 0.4;
  const g1 = L * 0.6;
  const rg = R * 0.84;
  const a = R * 0.085;
  const n = 22;
  const ch = Math.min(0.18, L * 0.1);
  const tri = (turn: number) => {
    const w = turn - Math.floor(turn);
    return w < 0.5 ? w * 2 : 2 - w * 2;
  };
  const radiusAt = (u: number, z: number) => {
    if (z > g0 && z < g1) return rg;
    const hand = z <= g0 ? 1 : -1;
    let r = R - a * (1 - tri(n * u + hand * z * 1.15));
    r = Math.min(
      r,
      R - Math.max(0, ch - z) * 0.9,
      R - Math.max(0, z - (L - ch)) * 0.9,
    );
    return r;
  };
  const rb = o.d / 2 - 0.54 * o.P;
  const nu = steps(96, opt.detail);
  const knurlNu = Math.max(n * 4, Math.round(264 * opt.detail));
  const knurlNv = Math.max(10, Math.round(28 * Math.max(opt.detail, 0.4)));
  return [
    {
      id: 4,
      smooth: false,
      nu,
      nv: 3,
      f: (u, v) => polar(rb + v * (R - ch * 0.9 - rb), TAU * u, 0),
    },
    {
      id: 2,
      smooth: true,
      nu: knurlNu,
      nv: knurlNv,
      f: (u, v) => {
        const z = v * g0;
        return polar(radiusAt(u, z), TAU * u, z);
      },
    },
    {
      id: 3,
      smooth: true,
      nu,
      nv: 2,
      f: (u, v) => polar(rg, TAU * u, g0 + v * (g1 - g0)),
    },
    {
      id: 7,
      smooth: false,
      nu,
      nv: 2,
      f: (u, v) => polar(rg + v * (R - a - rg), TAU * u, g0),
    },
    {
      id: 8,
      smooth: false,
      nu,
      nv: 2,
      f: (u, v) => polar(rg + v * (R - a - rg), TAU * u, g1),
    },
    {
      id: 9,
      smooth: true,
      nu: knurlNu,
      nv: knurlNv,
      f: (u, v) => {
        const z = g1 + v * (L - g1);
        return polar(radiusAt(u, z), TAU * u, z);
      },
    },
    ...bore(o.d, o.P, 0, L, opt),
  ];
}

const HEADS = { bhcs: BHCS_HEAD, shcs: SHCS_HEAD, fhcs: FHCS_HEAD } as const;
const MAKERS = { bhcs, shcs, fhcs } as const;

function row<T>(table: Record<ThreadSize, T>, thread: ThreadSize): T {
  return table[thread];
}

/** The patches of one drawing. */
export function buildModel(drawing: PartDrawing, opt: ModelOptions): Model {
  const { type, thread } = drawing;
  const d = THREAD_DIAMETER[thread];
  const P = THREAD_PITCH[thread];
  switch (type) {
    case "bhcs":
    case "shcs":
    case "fhcs": {
      const head = row(HEADS[type], thread);
      const L = drawing.length ?? 0;
      return {
        patches: MAKERS[type]({ ...head, d, P, L }, opt),
        pose: "lying",
      };
    }
    case "nut":
      return {
        patches: nut({ d, P, ...row(NUT_BODY, thread) }, opt),
        pose: "standing",
      };
    case "washer":
      return {
        patches: washer(row(WASHER_BODY, thread), opt),
        pose: "standing",
      };
    case "insert": {
      const typical = row(INSERT_TYPICAL, thread);
      return {
        patches: insert(
          {
            d,
            P,
            od: drawing.outerDiameter ?? typical.od,
            L: drawing.length ?? typical.length,
          },
          opt,
        ),
        pose: "standing",
      };
    }
  }
}

/** The longest dimension of a drawing in mm, used to size the thread to the picture. */
export function longestDimension(drawing: PartDrawing): number {
  const { type, thread } = drawing;
  switch (type) {
    case "bhcs":
    case "shcs":
      return (drawing.length ?? 0) + row(HEADS[type], thread).k;
    case "fhcs":
      // The length is measured from the top of the head.
      return Math.max(drawing.length ?? 0, row(FHCS_HEAD, thread).k);
    case "nut":
      return row(NUT_BODY, thread).s;
    case "washer":
      return row(WASHER_BODY, thread).d2;
    case "insert":
      return Math.max(drawing.outerDiameter ?? 0, drawing.length ?? 0);
  }
}
