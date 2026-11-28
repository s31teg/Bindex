/**
 * What a screen reader is told about the camera. The caption changes several
 * times a second as the phone moves, which would be read out over and over;
 * only a sentence that has been the caption for `STABLE_MS` is announced. The
 * caption on the screen follows at once.
 */
export const STABLE_MS = 1000;

export type StableText = {
  /** The text on the screen now. It is announced once it has stayed for the delay. */
  set: (text: string) => void;
  /** Drops a pending announcement (the screen is gone). */
  stop: () => void;
};

export type Timers = {
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

/**
 * `announce` is called with a sentence only after it has been `set` for `ms`
 * without a different one in between; the same sentence set again does not
 * restart the wait, and a sentence already announced is not announced twice.
 */
export function createStableText(
  announce: (text: string) => void,
  ms = STABLE_MS,
  timers: Timers = {
    setTimeout: (callback, delay) => setTimeout(callback, delay),
    clearTimeout: (handle) => clearTimeout(handle as number),
  },
): StableText {
  let pending: string | null = null;
  let announced: string | null = null;
  let handle: unknown = null;
  const clear = () => {
    if (handle !== null) timers.clearTimeout(handle);
    handle = null;
  };
  return {
    set(text) {
      if (text === pending) return;
      pending = text;
      clear();
      if (text === announced) return;
      handle = timers.setTimeout(() => {
        handle = null;
        announced = text;
        announce(text);
      }, ms);
    },
    stop() {
      clear();
      pending = null;
    },
  };
}
