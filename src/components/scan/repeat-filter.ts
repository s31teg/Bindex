/**
 * How long a label must go unread before it counts as a new scan. It is
 * longer than any glare or blur on a held label and shorter than a label that
 * was really taken out of the picture:
 *
 *  - a taken label that cannot be read for up to 2.5 s, at any reading period
 *    up to 500 ms, is not taken again when it can be read again in the same
 *    place;
 *  - a label that is out of the picture for 4 s or more is taken again, after
 *    the dwell.
 *
 * The window runs from the last reading that showed the label to the first one
 * that shows it again, and that gap is the time unreadable plus up to one
 * reading period at each end, so what the window means in time unreadable
 * depends on the period: never taken again up to 3750 - 2 x period (3.5 s at
 * 125 ms, 2.75 s at 500 ms), always taken again from 3.75 s. Between those
 * either answer is possible. The midpoint of the two requirements, 3.5 s and
 * 4 s, is what 3750 ms is: 250 ms of room each way at the slowest period.
 */
export const REPEAT_WINDOW_MS = 3750;

export type RepeatFilter = {
  /**
   * True when `key` should count as a new scan: it was never counted, or it
   * has been out of view for the whole period. A key whose period is still
   * open is ignored, and the call renews that period (it is in view), so a
   * label held in view is counted once however long it stays there.
   */
  accept: (key: string, now: number) => boolean;
  /** Treat `key` as in view now without counting it (a request finished or a sheet closed with the label in view). */
  hold: (key: string, now: number) => void;
  /**
   * `key` is in view now. Renews the period of a key whose period is still
   * open, so a label that stays in view is not counted again. A key whose
   * period has run out is not renewed: a label that went away for the whole
   * period and came back counts again. Does nothing for a key that was never
   * counted or held (a label seen for the first time must still count).
   */
  seen: (key: string, now: number) => void;
  /** True while `key` is held: it was in view within the window and has not been out of it for the whole period. */
  held: (key: string, now: number) => boolean;
  /** Forgets `key`, so its next sighting counts. */
  forget: (key: string) => void;
  reset: () => void;
};

export function createRepeatFilter(windowMs = REPEAT_WINDOW_MS): RepeatFilter {
  const lastInView = new Map<string, number>();
  const isOpen = (key: string, now: number) => {
    const before = lastInView.get(key);
    return before !== undefined && now - before < windowMs;
  };
  const prune = (now: number) => {
    // Forget keys that have been gone for a while so the map stays small.
    for (const [key, at] of lastInView) {
      if (now - at > windowMs * 4) lastInView.delete(key);
    }
  };
  return {
    accept(key, now) {
      const open = isOpen(key, now);
      lastInView.set(key, now);
      prune(now);
      return !open;
    },
    hold(key, now) {
      lastInView.set(key, now);
    },
    seen(key, now) {
      if (isOpen(key, now)) lastInView.set(key, now);
    },
    held: isOpen,
    forget(key) {
      lastInView.delete(key);
    },
    reset() {
      lastInView.clear();
    },
  };
}
