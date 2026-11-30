/**
 * Dimension tables for the part pictures. They are for DRAWING, not for
 * engineering: tolerances, thread run-outs, fillets and finishes are left
 * out or simplified, and nothing here should be used to choose, order or
 * inspect a part.
 *
 * Every value is in millimetres and comes from a published dimension table
 * of the standard named above the table. No supplier's CAD model is used or
 * referred to. Where a standard has no row for a size, the value is a
 * proportional estimate and the row says `estimate: true`; the tests keep that
 * list explicit so an estimate cannot slip in unmarked.
 *
 * The tables were checked in November 2026 against these published tables
 * (a standard's own number is the name of each table below):
 *  - ISO 4762, ISO 7380-1 and ISO 10642: the dimension tables of each
 *    standard as transcribed in an open-source OpenSCAD fastener database
 *    (ISO 4762 and ISO 7380 pages, M2 to M10), compared with a second
 *    published dimension table for each (a standards-data table for ISO 4762
 *    head diameter, head height and hex width; the ISO 7380 table of the
 *    same site; and a fastener maker's ISO 10642 Table 1 for M2 to M10).
 *  - ISO 4032: the "across flats s" and "height m" columns, agreeing in two
 *    published tables (a metric nut chart marked "according to ISO 4032" and
 *    a nut data sheet).
 *  - ISO 7089: the normal series (product grade A) inner diameter d1,
 *    outer diameter d2 and thickness h, agreeing in two published tables.
 *  - ISO 2338 (parallel pins, table 1, the end c), DIN 562 and DIN 557
 *    (square nuts: width across flats, height): the values of those tables.
 *    Plungers, round magnets and BT self-tapping screws have no standard:
 *    their tables say "catalogue tables, no standard" and mark each row that
 *    is an estimate.
 *  - DIN 985 (nylon-insert lock nut): the width across flats s and the
 *    greatest height h for M3 to M10, agreeing in two published dimension
 *    tables of the standard (for M10 it gives 17 across flats, and ISO 10511
 *    gives 16).
 *  - Heat-set inserts: there is no ISO standard for them. The outside
 *    diameters are from a distributor's published specification table for
 *    brass heat-set inserts; the lengths are a typical choice within the
 *    lengths that table lists for the size.
 */

export const THREAD_SIZES = [
  "M2",
  "M2.5",
  "M3",
  "M4",
  "M5",
  "M6",
  "M8",
  "M10",
] as const;
export type ThreadSize = (typeof THREAD_SIZES)[number];

export function isThreadSize(value: unknown): value is ThreadSize {
  return (
    typeof value === "string" &&
    (THREAD_SIZES as readonly string[]).includes(value)
  );
}

/** Nominal (major) diameter of a metric thread, in mm. */
export const THREAD_DIAMETER: Record<ThreadSize, number> = {
  M2: 2,
  "M2.5": 2.5,
  M3: 3,
  M4: 4,
  M5: 5,
  M6: 6,
  M8: 8,
  M10: 10,
};

/** Coarse pitch, ISO 261 / ISO 262 (the pitch every table above lists), in mm. */
export const THREAD_PITCH: Record<ThreadSize, number> = {
  M2: 0.4,
  "M2.5": 0.45,
  M3: 0.5,
  M4: 0.7,
  M5: 0.8,
  M6: 1,
  M8: 1.25,
  M10: 1.5,
};

/** A row that is a proportional estimate where the standard has no row for the size. */
type Estimate = { estimate?: true };

/** A screw head: head diameter dk, head height k, hex socket across flats s, socket depth t. */
export type ScrewHead = {
  dk: number;
  k: number;
  s: number;
  t: number;
} & Estimate;

/**
 * ISO 4762, hexagon socket head cap screw: dk (smooth head, max), k (max),
 * s (nominal), t (min). M2 to M10 all have rows.
 */
export const SHCS_HEAD: Record<ThreadSize, ScrewHead> = {
  M2: { dk: 3.8, k: 2, s: 1.5, t: 1 },
  "M2.5": { dk: 4.5, k: 2.5, s: 2, t: 1.1 },
  M3: { dk: 5.5, k: 3, s: 2.5, t: 1.3 },
  M4: { dk: 7, k: 4, s: 3, t: 2 },
  M5: { dk: 8.5, k: 5, s: 4, t: 2.5 },
  M6: { dk: 10, k: 6, s: 5, t: 3 },
  M8: { dk: 13, k: 8, s: 6, t: 4 },
  M10: { dk: 16, k: 10, s: 8, t: 5 },
};

/**
 * ISO 7380-1, hexagon socket button head screw: dk (max), k (max), s
 * (nominal), t (min). The standard starts at M3. The M2 and M2.5 rows are
 * estimates. M2.5 follows a published row for that size (head 4.5 mm, height
 * 1.5 mm, 1.5 mm key); M2 uses the head diameter of 1.9 d and the height of
 * 0.55 d as in M3 to M5, with the usual 1.5 mm hex key.
 */
export const BHCS_HEAD: Record<ThreadSize, ScrewHead> = {
  M2: { dk: 3.8, k: 1.1, s: 1.5, t: 0.7, estimate: true },
  "M2.5": { dk: 4.5, k: 1.5, s: 1.5, t: 0.9, estimate: true },
  M3: { dk: 5.7, k: 1.65, s: 2, t: 1.04 },
  M4: { dk: 7.6, k: 2.2, s: 2.5, t: 1.3 },
  M5: { dk: 9.5, k: 2.75, s: 3, t: 1.56 },
  M6: { dk: 10.5, k: 3.3, s: 4, t: 2.08 },
  M8: { dk: 14, k: 4.4, s: 5, t: 2.6 },
  M10: { dk: 17.5, k: 5.5, s: 6, t: 3.12 },
};

/**
 * ISO 10642, hexagon socket countersunk head screw: dk (theoretical max,
 * the diameter where the 90 degree cone meets the top face), k (max),
 * s (nominal), t (min). The M2 and M2.5 rows are in the 2019 edition's Table 1
 * as one published table lists them; no second table was found for those two.
 */
export const FHCS_HEAD: Record<ThreadSize, ScrewHead> = {
  M2: { dk: 4.7, k: 1.35, s: 1.3, t: 0.75 },
  "M2.5": { dk: 5.88, k: 1.69, s: 1.5, t: 1 },
  M3: { dk: 6.72, k: 1.86, s: 2, t: 1.1 },
  M4: { dk: 8.96, k: 2.48, s: 2.5, t: 1.5 },
  M5: { dk: 11.2, k: 3.1, s: 3, t: 1.9 },
  M6: { dk: 13.44, k: 3.72, s: 4, t: 2.2 },
  M8: { dk: 17.92, k: 4.96, s: 5, t: 3 },
  M10: { dk: 22.4, k: 6.2, s: 6, t: 3.6 },
};

/** ISO 4032, hexagon nut style 1: width across flats s (max) and height m (max). */
export const NUT_BODY: Record<ThreadSize, { s: number; m: number } & Estimate> =
  {
    M2: { s: 4, m: 1.6 },
    "M2.5": { s: 5, m: 2 },
    M3: { s: 5.5, m: 2.4 },
    M4: { s: 7, m: 3.2 },
    M5: { s: 8, m: 4.7 },
    M6: { s: 10, m: 5.2 },
    M8: { s: 13, m: 6.8 },
    M10: { s: 16, m: 8.4 },
  };

/** ISO 7089, plain washer, normal series, product grade A: inner d1, outer d2, thickness h (nominal). */
export const WASHER_BODY: Record<
  ThreadSize,
  { d1: number; d2: number; h: number } & Estimate
> = {
  M2: { d1: 2.2, d2: 5, h: 0.3 },
  "M2.5": { d1: 2.7, d2: 6, h: 0.5 },
  M3: { d1: 3.2, d2: 7, h: 0.5 },
  M4: { d1: 4.3, d2: 9, h: 0.8 },
  M5: { d1: 5.3, d2: 10, h: 1 },
  M6: { d1: 6.4, d2: 12, h: 1.6 },
  M8: { d1: 8.4, d2: 16, h: 1.6 },
  M10: { d1: 10.5, d2: 20, h: 2 },
};

/**
 * Heat-set insert: typical outside diameter `od` and installed length
 * `length` for a spec that names only the thread. A spec such as "M3×5×4"
 * (thread, outside diameter, length) overrides both. The M10 row is an
 * estimate; the others are from the distributor's table described above.
 */
export const INSERT_TYPICAL: Record<
  ThreadSize,
  { od: number; length: number } & Estimate
> = {
  M2: { od: 3.5, length: 4 },
  "M2.5": { od: 4, length: 4 },
  M3: { od: 4.6, length: 5 },
  M4: { od: 6, length: 6 },
  M5: { od: 7.1, length: 8 },
  M6: { od: 8.4, length: 10 },
  M8: { od: 11.1, length: 12 },
  M10: { od: 13.5, length: 15, estimate: true },
};

/**
 * ISO 2338 parallel pin: the diameters that are drawn (the standard's table 1
 * lists these sizes up to 10 mm) and the end c ("about", in mm). The pin's end
 * is eased by c; no other dimension of the pin is needed.
 */
export const DOWEL_DIAMETERS = [2, 2.5, 3, 4, 5, 6, 8, 10] as const;
export type DowelDiameter = (typeof DOWEL_DIAMETERS)[number];

export function isDowelDiameter(value: number): value is DowelDiameter {
  return (DOWEL_DIAMETERS as readonly number[]).includes(value);
}

export const DOWEL_C: Record<DowelDiameter, number> = {
  2: 0.35,
  2.5: 0.4,
  3: 0.5,
  4: 0.63,
  5: 0.8,
  6: 1.2,
  8: 1.6,
  10: 2,
};

/**
 * The longest dowel pin drawn is 25 diameters: a limit chosen, not a fact of
 * the drawing. At 40 CSS pixels at 1x in the dark scheme a 2×50 pin is 2.35 px
 * thick; a longer one thins towards a hairline (a 2×100 pin is 1.45 px).
 */
export const DOWEL_MAX_RATIO = 25;

/** Dowel pin length limits in mm for a diameter: at least 2 and the diameter, at most 100 and 25 diameters. */
export function dowelLengthRange(diameter: number): {
  min: number;
  max: number;
} {
  return {
    min: Math.max(2, diameter),
    max: Math.min(100, DOWEL_MAX_RATIO * diameter),
  };
}

/**
 * Round (disc) magnet limits in mm. Catalogue tables, no standard: the
 * diameter, and the thickness, which may not exceed the diameter (a disc, not
 * a rod).
 */
export const MAGNET_RANGE = {
  diameter: { min: 2, max: 50 },
  thickness: { min: 0.5, max: 20 },
} as const;

/** The thickness range of a magnet of a diameter. */
export function magnetThicknessRange(diameter: number): {
  min: number;
  max: number;
} {
  return {
    min: MAGNET_RANGE.thickness.min,
    max: Math.min(MAGNET_RANGE.thickness.max, diameter),
  };
}

/**
 * Smooth-body press-fit ball spring plungers, keyed by body diameter d1 and
 * length L as `${d1}x${L}`: ball diameter d2, how far the ball stands out p,
 * collar diameter d3 and collar length lc. Catalogue tables of the type, no
 * standard, so every row is an estimate in the sense of this file. The 2x3 row
 * is scaled from the 3x4 one: no catalogue series with a collar has a 2 mm
 * body, so its rolled lip stays inside the body (d3 = d1, no collar), the
 * form both series share.
 */
export const PLUNGER_BODY: Record<
  string,
  { d2: number; p: number; d3: number; lc: number } & Estimate
> = {
  "2x3": { d2: 1.6, p: 0.5, d3: 2, lc: 0, estimate: true },
  "3x4": { d2: 2.4, p: 0.7, d3: 3.5, lc: 0.75, estimate: true },
  "4x5": { d2: 3, p: 1, d3: 4.6, lc: 0.9, estimate: true },
  "5x6": { d2: 4, p: 1.4, d3: 5.6, lc: 0.9, estimate: true },
};

/** The key of a plunger size in PLUNGER_BODY. */
export function plungerKey(diameter: number, length: number): string {
  return `${diameter}x${length}`;
}

/**
 * Square nut: width across flats s from DIN 562 (the same in DIN 557) and
 * height m from DIN 557 for M5 to M10. DIN 557 has no row below M5, so m for
 * M2 to M4 is 0.8 d, DIN 557's own proportion, and those rows are estimates.
 */
export const SQUARE_NUT_BODY: Record<
  ThreadSize,
  { s: number; m: number } & Estimate
> = {
  M2: { s: 4, m: 1.6, estimate: true },
  "M2.5": { s: 5, m: 2, estimate: true },
  M3: { s: 5.5, m: 2.4, estimate: true },
  M4: { s: 7, m: 3.2, estimate: true },
  M5: { s: 8, m: 4 },
  M6: { s: 10, m: 5 },
  M8: { s: 13, m: 6.5 },
  M10: { s: 16, m: 8 },
};

/**
 * Self-tapping screws for plastics (BT): the nominal diameters that are drawn
 * and the lengths, in mm. No standard gives the sizes; "BT3" is a catalogue
 * designation.
 */
export const BT_DIAMETERS = [2, 2.5, 3] as const;
export type BtDiameter = (typeof BT_DIAMETERS)[number];
export type BtSize = `BT${BtDiameter}`;
export const BT_LENGTH_RANGE = { min: 3, max: 25 } as const;

export function isBtDiameter(value: number): value is BtDiameter {
  return (BT_DIAMETERS as readonly number[]).includes(value);
}

/** The designation of a BT diameter: 3 gives "BT3". */
export function btSize(diameter: BtDiameter): BtSize {
  return `BT${diameter}`;
}

/**
 * BT screw heads: the button head (BHCS) and the low socket cap head (SHCS)
 * at head diameter dk, head height k, hex socket across flats s and socket
 * depth t. Catalogue tables, no standard, so every row is an estimate: the
 * button head has the shape of ISO 7380-1 and the cap head that of ISO 4762,
 * at head sizes that are guesses for the BT size.
 */
export const BT_HEAD: Record<"bhcs" | "shcs", Record<BtSize, ScrewHead>> = {
  bhcs: {
    BT2: { dk: 3.5, k: 1.3, s: 1.3, t: 0.6, estimate: true },
    "BT2.5": { dk: 4.7, k: 1.5, s: 1.5, t: 0.8, estimate: true },
    BT3: { dk: 5.7, k: 1.65, s: 2, t: 1, estimate: true },
  },
  shcs: {
    BT2: { dk: 3.5, k: 1.2, s: 1.5, t: 0.7, estimate: true },
    "BT2.5": { dk: 4.6, k: 1.6, s: 2, t: 0.85, estimate: true },
    BT3: { dk: 5.5, k: 1.9, s: 2, t: 1, estimate: true },
  },
};

/**
 * BT screw thread pitch in mm. A guess: no standard and no table gives it.
 * It sets how coarse the thread is drawn and nothing else.
 */
export const BT_PITCH: Record<BtSize, number> = {
  BT2: 0.8,
  "BT2.5": 0.9,
  BT3: 1,
};

/**
 * The outside diameter and thickness a flat washer may have for a thread when
 * its name gives its own size ("M3×6×0.5"), in mm, both ends inclusive. The
 * hole is ISO 7089's d1. The table is the bounds of a washer that can exist:
 * od of at least d1 + 1 and between 1.6 d and 3.2 d, and a thickness of 0.08 d
 * to 0.35 d and at least 0.2, each minimum rounded up to 0.1 and each maximum
 * down. Every ISO 7089, ISO 7092 and ISO 7093-1 row lies inside. It is written
 * out so that no edge depends on floating point.
 */
export const WASHER_DIM_RANGE: Record<
  ThreadSize,
  { od: { min: number; max: number }; h: { min: number; max: number } }
> = {
  M2: { od: { min: 3.2, max: 6.4 }, h: { min: 0.2, max: 0.7 } },
  "M2.5": { od: { min: 4, max: 8 }, h: { min: 0.2, max: 0.8 } },
  M3: { od: { min: 4.8, max: 9.6 }, h: { min: 0.3, max: 1 } },
  M4: { od: { min: 6.4, max: 12.8 }, h: { min: 0.4, max: 1.4 } },
  M5: { od: { min: 8, max: 16 }, h: { min: 0.4, max: 1.7 } },
  M6: { od: { min: 9.6, max: 19.2 }, h: { min: 0.5, max: 2.1 } },
  M8: { od: { min: 12.8, max: 25.6 }, h: { min: 0.7, max: 2.8 } },
  M10: { od: { min: 16, max: 32 }, h: { min: 0.8, max: 3.5 } },
};

/**
 * The shortest countersunk screw that is drawn, in mm: one and a half head
 * heights, to half a millimetre. ISO 10642 dimensions the length from the top
 * of the head, so a screw no longer than its head cannot exist.
 */
export function fhcsMinLength(thread: ThreadSize): number {
  return Math.max(
    SCREW_LENGTH_RANGE.min,
    Math.ceil(FHCS_HEAD[thread].k * 1.5 * 2) / 2,
  );
}

/** Screw length limits in mm; a longer or shorter screw is not drawn. */
export const SCREW_LENGTH_RANGE = { min: 2, max: 100 } as const;
/** Insert length limits in mm. */
export const INSERT_LENGTH_RANGE = { min: 2, max: 25 } as const;

/** The range an insert's outside diameter must lie in for a thread, in mm. */
export function insertOdRange(thread: ThreadSize): {
  min: number;
  max: number;
} {
  const d = THREAD_DIAMETER[thread];
  return { min: d + 0.8, max: d * 3 };
}

/** The length of a screw whose spec gives none: three diameters, to half a millimetre. */
export function typicalScrewLength(thread: ThreadSize): number {
  return Math.round(THREAD_DIAMETER[thread] * 3 * 2) / 2;
}

/** The threads a nylon-insert lock nut is drawn for. */
export const NYLOC_THREADS = ["M3", "M4", "M5", "M6", "M8", "M10"] as const;
export type NylocThread = (typeof NYLOC_THREADS)[number];
export function isNylocThread(value: string): value is NylocThread {
  return (NYLOC_THREADS as readonly string[]).includes(value);
}

/**
 * Nylon-insert lock nut, DIN 985 (prevailing torque type hexagon thin nut
 * with non-metallic insert): width across flats s and total height h (max),
 * M3 to M10. For M10 DIN 985 gives 17 and the ISO width 16; 16 is drawn, the
 * width of the ISO 4032 hex nut. M2 and M2.5 are not drawn: their numbers are
 * not established here.
 */
export const NYLOC_NUT_BODY: Record<NylocThread, { s: number; h: number }> = {
  M3: { s: 5.5, h: 4 },
  M4: { s: 7, h: 5 },
  M5: { s: 8, h: 5 },
  M6: { s: 10, h: 6 },
  M8: { s: 13, h: 8 },
  M10: { s: 16, h: 10 },
};

/**
 * The drawn shape of a nylon-insert nut inside s and h: the collar, the
 * rolled lip and the nylon ring, in fixed proportions. No standard gives
 * them: every value is an estimate.
 */
export const NYLOC_SHAPE = {
  /** Collar height, a fraction of h; the hex body is the rest. */
  collar: 0.32,
  /** Collar diameter, a fraction of s. */
  collarDiameter: 0.88,
  /** Radius of the lip rolled over the top, a fraction of s. */
  lip: 0.05,
  /** How far the lip reaches in over the ring, a fraction of s. */
  lipWidth: 0.1,
  estimate: true,
} as const;
