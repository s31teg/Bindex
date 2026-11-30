import "server-only";
import {
  BHCS_HEAD,
  BT_HEAD,
  BT_PITCH,
  type BtSize,
  btSize,
  DOWEL_C,
  FHCS_HEAD,
  INSERT_TYPICAL,
  isBtDiameter,
  isDowelDiameter,
  isNylocThread,
  NUT_BODY,
  NYLOC_NUT_BODY,
  NYLOC_SHAPE,
  PLUNGER_BODY,
  plungerKey,
  type ScrewHead,
  SHCS_HEAD,
  SQUARE_NUT_BODY,
  THREAD_DIAMETER,
  THREAD_PITCH,
  type ThreadSize,
  WASHER_BODY,
} from "@/lib/part-picture/dimensions";
import type { PictureDrawing } from "@/lib/part-picture/picture-drawing";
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

// --- Dowel pin ---

/**
 * ISO 2338 parallel pin: a plain cylinder, both ends finished alike with a
 * small rounded edge. Lying, like a screw; the end at z = 0 faces the camera.
 * The end: axial depth c (ISO 2338 "c", about d/6) and a radial inset of
 * 0.45 c, drawn as a quarter ellipse, so it reads as an eased end (DIN 7
 * draws an oval point), never as a screw's chamfered thread end.
 */
/** ISO 2338 end c for a diameter; one sixth of it for a diameter the table does not list. */
const dowelEnd = (d: number): number =>
  isDowelDiameter(d) ? DOWEL_C[d] : d / 6;

function dowel(o: { d: number; L: number }, opt: ModelOptions): Patch[] {
  const R = o.d / 2;
  const c = Math.min(dowelEnd(o.d), o.L / 4);
  const a = 0.45 * c;
  const nu = steps(96, opt.detail);
  const nvRound = Math.max(3, Math.round(6 * Math.max(opt.detail, 0.5)));
  // quarter ellipse: t = 0 at the end face edge, t = 1 on the side
  const edge = (t: number) => {
    const ang = (t * Math.PI) / 2;
    return { r: R - a * (1 - Math.sin(ang)), z: c * (1 - Math.cos(ang)) };
  };
  return [
    {
      id: 4,
      smooth: false,
      nu,
      nv: 2,
      f: (u, v) => polar(v * (R - a), TAU * u, 0),
    },
    {
      id: 2, // the side's id: a tangent blend draws no crease
      smooth: true,
      nu,
      nv: nvRound,
      f: (u, v) => {
        const e = edge(v);
        return polar(e.r, TAU * u, e.z);
      },
    },
    {
      id: 2,
      smooth: true,
      nu,
      nv: 2,
      f: (u, v) => polar(R, TAU * u, c + v * (o.L - 2 * c)),
    },
    {
      id: 2,
      smooth: true,
      nu,
      nv: nvRound,
      f: (u, v) => {
        const e = edge(1 - v);
        return polar(e.r, TAU * u, o.L - e.z);
      },
    },
    {
      id: 6,
      smooth: false,
      nu,
      nv: 2,
      f: (u, v) => polar(v * (R - a), TAU * u, o.L),
    },
  ];
}

// --- Round magnet ---

/**
 * A disc magnet: two flat faces and a straight side, no hole. Standing; the
 * face at z = 0 is the one seen. The edge is eased by e = min(0.12, 0.03 D)
 * (no source gives an edge; a hairline rounded rim catches the light the way
 * a plated edge does, and keeps the outline crisp).
 */
function magnet(o: { D: number; T: number }, opt: ModelOptions): Patch[] {
  const R = o.D / 2;
  const e = Math.min(0.12, 0.03 * o.D, o.T * 0.1);
  const nu = steps(128, opt.detail);
  return [
    {
      id: 4,
      smooth: false,
      nu,
      nv: 3,
      f: (u, v) => polar(v * (R - e), TAU * u, 0),
    },
    {
      id: 4, // the face's id: the hairline round draws no second ellipse
      smooth: true,
      nu,
      nv: 3,
      f: (u, v) => {
        const ang = (v * Math.PI) / 2;
        return polar(
          R - e * (1 - Math.sin(ang)),
          TAU * u,
          e * (1 - Math.cos(ang)),
        );
      },
    },
    {
      id: 2,
      smooth: true,
      nu,
      nv: 2,
      f: (u, v) => polar(R, TAU * u, e + v * (o.T - e)),
    },
  ];
}

// --- Smooth ball spring plunger ---

/**
 * A press-fit ball spring plunger with a smooth body. Lying; the ball end at
 * z <= 0 faces the camera like a screw head. From the front: the ball d2
 * standing p in front of the face; the rolled lip, a round ring from the
 * mouth out to the collar diameter d3 (its front at z = 0); the flare from d3
 * back to the body d1 over the collar length lc; the body d1 to the back; a
 * closed back with an eased corner (radius 0.12 d1, a proportion: the body
 * is a drawn cup).
 */
function plunger(
  o: { d1: number; L: number; d2: number; p: number; d3: number; lc: number },
  opt: ModelOptions,
): Patch[] {
  const R1 = o.d1 / 2;
  const collar = o.d3 > o.d1;
  const R3 = collar ? o.d3 / 2 : R1;
  const rb = o.d2 / 2;
  const L = o.L;
  const back = 0.12 * o.d1;
  const zc = -o.p + rb; // the ball's centre
  const rm = rb * Math.sqrt(Math.max(0, 1 - (zc / rb) ** 2)); // the ball's radius at the face
  const rho = Math.max(0.05, (R3 - rm) / 2); // the lip's round
  const rr = rm + rho; // centre radius of the lip's round
  const zLip = rho; // its centre, behind the face
  const z0 = collar ? Math.max(o.lc, zLip + 0.05) : zLip; // where the body starts
  // the ball is drawn back to the lip's centre plane, where the lip hides it
  const phiMax = Math.acos(Math.max(-1, Math.min(1, (zc - zLip) / rb)));
  const nu = steps(96, opt.detail);
  const nvBall = Math.max(6, Math.round(16 * Math.max(opt.detail, 0.5)));
  return [
    {
      id: 7,
      smooth: true,
      nu,
      nv: nvBall,
      f: (u, v) => {
        const phi = v * phiMax;
        return polar(rb * Math.sin(phi), TAU * u, zc - rb * Math.cos(phi));
      },
    },
    // the lip: the front half of a round ring, from the mouth to d3
    {
      id: 4,
      smooth: true,
      nu,
      nv: Math.max(5, Math.round(10 * Math.max(opt.detail, 0.5))),
      f: (u, v) => {
        const a = Math.PI + v * Math.PI; // pi: inside, 3pi/2: front, 2pi: outside
        return polar(rr + rho * Math.cos(a), TAU * u, zLip + rho * Math.sin(a));
      },
    },
    // the flare from d3 back to the body (none when the lip stays inside the body)
    ...(collar
      ? [
          {
            id: 3,
            smooth: true,
            nu,
            nv: 2,
            f: (u: number, v: number) =>
              polar(R3 + v * (R1 - R3), TAU * u, zLip + v * (z0 - zLip)),
          },
        ]
      : []),
    // body
    {
      id: 2,
      smooth: true,
      nu,
      nv: 2,
      f: (u, v) => polar(R1, TAU * u, z0 + v * (L - back - z0)),
    },
    {
      id: 2,
      smooth: true,
      nu,
      nv: 4,
      f: (u, v) => {
        const ang = (v * Math.PI) / 2;
        return polar(
          R1 - back * (1 - Math.cos(ang)),
          TAU * u,
          L - back + back * Math.sin(ang),
        );
      },
    },
    {
      id: 6,
      smooth: false,
      nu,
      nv: 2,
      f: (u, v) => polar(v * (R1 - back), TAU * u, L),
    },
  ];
}

// --- Square nut ---

/** Radius of a square of side s with corners rounded by rc, in direction th (a flat at th = 0). */
function squareRadius(s: number, rc: number, th: number): number {
  const h = s / 2;
  const q =
    (((th % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2)) - Math.PI / 4; // -45..45 degrees
  const c = Math.abs(Math.cos(q));
  const sn = Math.abs(Math.sin(q));
  // on the flat
  const rFlat = h / c;
  const y = rFlat * sn;
  if (y <= h - rc) return rFlat;
  // on the corner arc: centre (h - rc, h - rc)
  const k = h - rc;
  // solve |r (c, sn) - (k, k)| = rc for r
  const b = -2 * k * (c + sn);
  const cc = 2 * k * k - rc * rc;
  return (-b + Math.sqrt(Math.max(0, b * b - 4 * cc))) / 2;
}

/**
 * A square nut: a square body s x s x m with its vertical corners rounded a
 * little (rc = 0.06 s: the standards' e is less than s * sqrt 2, so the
 * corners are relieved), flat faces with no chamfer (DIN 562 is "not
 * chamfered"), and the threaded hole of the hex nut. Standing like the hex nut.
 */
function squareNut(
  o: { d: number; P: number; s: number; m: number },
  opt: ModelOptions,
): Patch[] {
  const { s, m } = o;
  const rc = 0.06 * s;
  const rb = o.d / 2 - 0.54 * o.P;
  const nu = steps(96, opt.detail);
  // u = 0 at a corner, so that the four face ids change at the corners
  const th0 = Math.PI / 4;
  return [
    {
      id: 4,
      smooth: false,
      nu,
      nv: 3,
      f: (u, v) => {
        const th = TAU * u + th0;
        return polar(rb + v * (squareRadius(s, rc, th) - rb), th, 0);
      },
    },
    {
      id: 100,
      faceIds: 4,
      smooth: false,
      nu,
      nv: 2,
      f: (u, v) => {
        const th = TAU * u + th0;
        return polar(squareRadius(s, rc, th), th, v * m);
      },
    },
    ...bore(o.d, o.P, 0, m, opt),
  ];
}

// --- Nylon-insert lock nut ---

/**
 * A nylon-insert lock nut (DIN 985 s and h): the hex nut's body (its chamfers
 * and flats, the ISO 4032 hex nut's own patches) over a height of h less the
 * collar, then a round collar on top whose rim is rolled in over a ring of
 * natural nylon. Standing like the hex nut, with the collar towards the
 * viewer (model z < 0 is up). The ring's patches have ids 40 and 41, which the
 * renderer shades with the nylon look.
 */
function nylocNut(
  o: { d: number; P: number; s: number; h: number },
  opt: ModelOptions,
): Patch[] {
  const { s, h } = o;
  const hc = NYLOC_SHAPE.collar * h;
  const mh = h - hc;
  const rc = (s / 2) * 0.97;
  const rb = o.d / 2 - 0.54 * o.P;
  const Rc = (NYLOC_SHAPE.collarDiameter * s) / 2;
  const el = NYLOC_SHAPE.lip * s;
  const rl = Rc - NYLOC_SHAPE.lipWidth * s;
  const el2 = Math.min(el * 0.5, (rl - rb) * 0.3);
  const zTop = -hc;
  const zRing = zTop + el2;
  const nu = steps(96, opt.detail);
  const body = nut({ d: o.d, P: o.P, s, m: mh }, opt).filter(
    (p) => p.id !== 4 && p.id !== 30,
  );
  return [
    // the hex nut's top face, outside the collar
    {
      id: 4,
      smooth: false,
      nu,
      nv: 2,
      f: (u, v) => polar(Rc + v * (rc - Rc), TAU * u, 0),
    },
    ...body,
    // the collar
    {
      id: 2,
      smooth: true,
      nu,
      nv: 2,
      f: (u, v) => polar(Rc, TAU * u, -v * (hc - el)),
    },
    // the rolled lip: a quarter round over the top, then the flat of the lip
    {
      id: 2,
      smooth: true,
      nu,
      nv: 6,
      f: (u, v) => {
        const a = (v * Math.PI) / 2;
        return polar(
          Rc - el + el * Math.cos(a),
          TAU * u,
          zTop + el - el * Math.sin(a),
        );
      },
    },
    {
      id: 8,
      smooth: true,
      nu,
      nv: 4,
      f: (u, v) => {
        if (v <= 0.5) {
          return polar(
            Rc - el + (v / 0.5) * (rl + el2 - (Rc - el)),
            TAU * u,
            zTop,
          );
        }
        const a = ((v - 0.5) / 0.5) * (Math.PI / 2);
        return polar(
          rl + el2 - el2 * Math.sin(a),
          TAU * u,
          zTop + el2 - el2 * Math.cos(a),
        );
      },
    },
    // the nylon ring: its top face inside the lip, and its bore
    {
      id: 40,
      smooth: false,
      nu,
      nv: 2,
      f: (u, v) => polar(rl + v * (rb - rl), TAU * u, zRing),
    },
    {
      id: 41,
      smooth: true,
      nu,
      nv: 2,
      f: (u, v) => polar(rb, TAU * u, zRing + v * (0 - zRing)),
    },
    ...bore(o.d, o.P, 0, mh, opt),
  ];
}

// --- Washer with its own size ---

/** A flat washer whose outside diameter and thickness are the item's own ("M3×6×0.5"); the hole is ISO 7089's d1. */
function sizedWasher(
  o: { thread: ThreadSize; od: number; h: number },
  opt: ModelOptions,
): Patch[] {
  return washer({ d1: WASHER_BODY[o.thread].d1, d2: o.od, h: o.h }, opt);
}

// --- Self-tapping screw for plastics (BT) ---

/**
 * A thread for plastics: a sharp symmetric profile (crest and root narrow,
 * flanks straight), deeper than the metric one (depth 0.3 d, a proportion:
 * no source gives the BT3 minor diameter), over the whole length, and a
 * blunt point: a short taper of one pitch to a flat end of 0.55 d.
 */
function btProfile(turn: number): number {
  const w = turn - Math.floor(turn);
  const crest = 0.06;
  const root = 0.14;
  const flank = (1 - crest - root) / 2;
  if (w < crest) return 1;
  if (w < crest + flank) return 1 - (w - crest) / flank;
  if (w < crest + flank + root) return 0;
  return (w - crest - flank - root) / flank;
}

function btShank(
  o: { d: number; P: number; L: number },
  opt: ModelOptions,
): Patch[] {
  const rM = o.d / 2;
  const Pd = o.P * opt.pitchScale;
  const depth = Math.min(0.3 * o.d, 0.55 * o.P) * Math.min(1.6, opt.pitchScale);
  const L = o.L;
  const tip = Math.min(L * 0.25, Math.max(o.P, 0.4 * o.d));
  const rTip = 0.55 * rM;
  const nu = steps(120, opt.detail);
  const radiusAt = (u: number, z: number) => {
    let r = rM - depth * (1 - btProfile(z / Pd - u));
    // the point: the crest falls to the flat end
    if (z > L - tip) {
      const t = (z - (L - tip)) / tip;
      const crestLimit = rM - t * (rM - rTip);
      r = Math.min(r, crestLimit);
    }
    // the thread runs out right under the head
    if (z < Pd * 0.5) r = Math.max(r, rM - (depth * z) / (Pd * 0.5));
    return r;
  };
  const turns = L / Pd;
  const nv = Math.min(900, Math.ceil(turns * Math.max(8, 18 * opt.detail)));
  return [
    {
      id: 1,
      smooth: true,
      nu,
      nv,
      f: (u, v) => {
        const z = v * L;
        return polar(radiusAt(u, z), TAU * u, z);
      },
    },
    {
      id: 6,
      smooth: false,
      nu: steps(48, opt.detail),
      nv: 2,
      f: (u, v) => polar(v * rTip, TAU * u, L),
    },
  ];
}

/** BT self-tapping screw with the button head (ISO 7380-1 shape at the head sizes of the BT table) or the low socket cap head. */
function btScrew(
  o: { size: BtSize; head: "bhcs" | "shcs"; L: number },
  opt: ModelOptions,
): Patch[] {
  const h = BT_HEAD[o.head][o.size];
  const d = Number(o.size.slice(2));
  const P = BT_PITCH[o.size];
  const headPatches = (o.head === "bhcs" ? bhcs : shcs)(
    { ...h, d, P, L: 0.0001 },
    opt,
  ).filter((p) => p.id !== 1 && p.id !== 6); // drop the metric shank the head maker adds
  return [...headPatches, ...btShank({ d, P, L: o.L }, opt)];
}

const HEADS = { bhcs: BHCS_HEAD, shcs: SHCS_HEAD, fhcs: FHCS_HEAD } as const;
const MAKERS = { bhcs, shcs, fhcs } as const;

function row<T>(table: Record<ThreadSize, T>, thread: ThreadSize): T {
  return table[thread];
}

/** The BT size of a drawing's nominal diameter; a diameter no BT screw has is a mistake of the caller. */
function btSizeOf(diameter: number): BtSize {
  if (!isBtDiameter(diameter)) throw new Error("no BT screw of that diameter");
  return btSize(diameter);
}

/** The row of PLUNGER_BODY for a drawing's size; a size the table lacks is a mistake of the caller. */
function plungerRow(drawing: { outerDiameter: number; length: number }) {
  const found = PLUNGER_BODY[plungerKey(drawing.outerDiameter, drawing.length)];
  if (!found) throw new Error("no plunger row for that size");
  return found;
}

/** The patches of one drawing. */
export function buildModel(drawing: PictureDrawing, opt: ModelOptions): Model {
  switch (drawing.type) {
    case "bhcs":
    case "shcs":
    case "fhcs": {
      const type = drawing.type;
      const { thread } = drawing;
      const d = THREAD_DIAMETER[thread];
      const P = THREAD_PITCH[thread];
      const head = row(HEADS[type], thread);
      const L = drawing.length ?? 0;
      return {
        patches: MAKERS[type]({ ...head, d, P, L }, opt),
        pose: "lying",
      };
    }
    case "nut": {
      const { thread } = drawing;
      const d = THREAD_DIAMETER[thread];
      const P = THREAD_PITCH[thread];
      return {
        patches: nut({ d, P, ...row(NUT_BODY, thread) }, opt),
        pose: "standing",
      };
    }
    case "washer":
      return {
        patches: washer(row(WASHER_BODY, drawing.thread), opt),
        pose: "standing",
      };
    case "insert": {
      const { thread } = drawing;
      const d = THREAD_DIAMETER[thread];
      const P = THREAD_PITCH[thread];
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
    case "squarenut": {
      const { thread } = drawing;
      return {
        patches: squareNut(
          {
            d: THREAD_DIAMETER[thread],
            P: THREAD_PITCH[thread],
            ...row(SQUARE_NUT_BODY, thread),
          },
          opt,
        ),
        pose: "standing",
      };
    }
    case "nylocnut": {
      const { thread } = drawing;
      if (!isNylocThread(thread))
        throw new Error("no nylon-insert nut of that thread");
      return {
        patches: nylocNut(
          {
            d: THREAD_DIAMETER[thread],
            P: THREAD_PITCH[thread],
            ...NYLOC_NUT_BODY[thread],
          },
          opt,
        ),
        pose: "standing",
      };
    }
    case "washerdim":
      return {
        patches: sizedWasher(
          {
            thread: drawing.thread,
            od: drawing.outerDiameter,
            h: drawing.length,
          },
          opt,
        ),
        pose: "standing",
      };
    case "dowel":
      return {
        patches: dowel({ d: drawing.outerDiameter, L: drawing.length }, opt),
        pose: "lying",
      };
    case "magnet":
      return {
        patches: magnet({ D: drawing.outerDiameter, T: drawing.length }, opt),
        pose: "standing",
      };
    case "plunger":
      return {
        patches: plunger(
          {
            d1: drawing.outerDiameter,
            L: drawing.length,
            ...plungerRow(drawing),
          },
          opt,
        ),
        pose: "lying",
      };
    case "btbhcs":
    case "btshcs":
      return {
        patches: btScrew(
          {
            size: btSizeOf(drawing.outerDiameter),
            head: drawing.type === "btbhcs" ? "bhcs" : "shcs",
            L: drawing.length,
          },
          opt,
        ),
        pose: "lying",
      };
  }
}

/** The longest dimension of a drawing in mm, used to size the thread to the picture. */
export function longestDimension(drawing: PictureDrawing): number {
  switch (drawing.type) {
    case "bhcs":
    case "shcs":
      return (drawing.length ?? 0) + row(HEADS[drawing.type], drawing.thread).k;
    case "fhcs":
      // The length is measured from the top of the head.
      return Math.max(drawing.length ?? 0, row(FHCS_HEAD, drawing.thread).k);
    case "nut":
      return row(NUT_BODY, drawing.thread).s;
    case "washer":
      return row(WASHER_BODY, drawing.thread).d2;
    case "insert":
      return Math.max(drawing.outerDiameter ?? 0, drawing.length ?? 0);
    case "squarenut":
      return row(SQUARE_NUT_BODY, drawing.thread).s;
    case "nylocnut":
      if (!isNylocThread(drawing.thread))
        throw new Error("no nylon-insert nut of that thread");
      return NYLOC_NUT_BODY[drawing.thread].s;
    case "washerdim":
      return drawing.outerDiameter;
    case "dowel":
      return drawing.length;
    case "magnet":
      return drawing.outerDiameter;
    case "plunger":
      return drawing.length + plungerRow(drawing).p;
    case "btbhcs":
    case "btshcs":
      return (
        drawing.length +
        BT_HEAD[drawing.type === "btbhcs" ? "bhcs" : "shcs"][
          btSizeOf(drawing.outerDiameter)
        ].k
      );
  }
}
