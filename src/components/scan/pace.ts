/**
 * How long to wait between two readings of the camera. Reading often keeps the
 * markers on the codes as the phone moves; decoding all the time makes a phone
 * hot. The pause follows how long the last reading took:
 *
 *  - at least a third of that time, so the decoder works at most 75% of the
 *    time and a slow phone is eased off;
 *  - long enough that there are never more than about eight readings a second;
 *  - never so long that the markers lag (the pause is not stretched past
 *    `MAX_PAUSE_MS`).
 */
export const MIN_CYCLE_MS = 125;
export const REST_SHARE = 1 / 3;
export const MAX_PAUSE_MS = 1000;

export function pauseAfter(readingMs: number): number {
  const took = Number.isFinite(readingMs) ? Math.max(0, readingMs) : 0;
  const pause = Math.max(took * REST_SHARE, MIN_CYCLE_MS - took);
  return Math.min(MAX_PAUSE_MS, Math.round(pause));
}
