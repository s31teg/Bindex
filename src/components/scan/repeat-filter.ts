/** How long the same label is ignored after it was last seen. */
export const REPEAT_WINDOW_MS = 1500;

export type RepeatFilter = {
  /**
   * True when `key` should count as a new scan. The same key seen again within
   * the window is ignored, and every sighting renews the window, so a label
   * held in view is counted once however long it stays there.
   */
  accept: (key: string, now: number) => boolean;
  /** Treat `key` as just seen without counting it (the sheet closed with the label still in view). */
  hold: (key: string, now: number) => void;
  /**
   * `key` is in view now: renews the window of a label that was counted
   * lately, so it is not counted again while it stays in view. Does nothing for
   * a key that was never counted (a label seen for the first time must still count).
   */
  seen: (key: string, now: number) => void;
  reset: () => void;
};

export function createRepeatFilter(windowMs = REPEAT_WINDOW_MS): RepeatFilter {
  const lastSeen = new Map<string, number>();
  return {
    accept(key, now) {
      const before = lastSeen.get(key);
      lastSeen.set(key, now);
      // Forget keys that have been gone for a while so the map stays small.
      for (const [other, at] of lastSeen) {
        if (now - at > windowMs * 4) lastSeen.delete(other);
      }
      return before === undefined || now - before >= windowMs;
    },
    hold(key, now) {
      lastSeen.set(key, now);
    },
    seen(key, now) {
      if (lastSeen.has(key)) lastSeen.set(key, now);
    },
    reset() {
      lastSeen.clear();
    },
  };
}
