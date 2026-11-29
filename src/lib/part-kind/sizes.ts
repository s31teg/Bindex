/**
 * The everyday sizes a run offers (4.10): the lengths each thread of machine
 * screw is sold in, and the rows of the other kinds. Pure and browser-safe.
 * The owner's own sizes are offered with these, and a size can be typed in.
 */

/** Screw lengths in mm by thread, shortest first. A thread that is not listed has none. */
export const SCREW_LENGTHS: Readonly<Record<string, readonly number[]>> = {
  M2: [3, 4, 5, 6, 8, 10, 12, 16, 20],
  "M2.5": [4, 5, 6, 8, 10, 12, 16, 20, 25],
  M3: [5, 6, 8, 10, 12, 16, 20, 25, 30],
  M4: [6, 8, 10, 12, 16, 20, 25, 30, 35, 40],
  M5: [8, 10, 12, 16, 20, 25, 30, 35, 40, 45, 50],
  M6: [10, 12, 16, 20, 25, 30, 35, 40, 45, 50, 55, 60],
  M8: [12, 16, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 80],
  M10: [16, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 80, 90, 100],
};

/** The threads of nuts, washers and screws that a run offers first. */
export const FASTENER_THREADS = [
  "M2",
  "M2.5",
  "M3",
  "M4",
  "M5",
  "M6",
  "M8",
  "M10",
] as const;

/** The cross-sections a ferrule run offers, mm². */
export const FERRULE_ROWS = [0.5, 0.75, 1, 1.5, 2.5, 4, 6] as const;

/** The studs a ring or fork terminal run offers. */
export const CRIMP_STUDS = [
  "M3",
  "M3.5",
  "M4",
  "M5",
  "M6",
  "M8",
  "M10",
] as const;

/** The tab widths a blade run offers, mm. 9.5 may be added by hand. */
export const CRIMP_TABS = [2.8, 4.8, 6.3] as const;
