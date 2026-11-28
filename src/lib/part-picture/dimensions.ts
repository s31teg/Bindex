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
