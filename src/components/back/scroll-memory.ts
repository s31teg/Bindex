/*
 * The pure parts of ScrollKeeper: what is remembered about each history
 * entry's scroll position, how it is stored, and when a restore may act.
 */

/** Entries remembered; the oldest is dropped first. */
export const SCROLL_CAP = 50;

/** Within this many pixels of the target, the page is where it was left. */
export const SCROLL_TOLERANCE = 2;

/** A restore gives up after this long (the page never grew tall enough). */
export const RESTORE_TIMEOUT_MS = 3000;

/** The key a history entry's position is kept under in session storage. */
export const SCROLL_STORAGE_KEY = "bindex:scroll";

export type ScrollMemory = Map<string, number>;

/** Remembers `y` for `key` (the most recent last); drops the oldest beyond `cap`. */
export function remember(
  memory: ScrollMemory,
  key: string,
  y: number,
  cap: number = SCROLL_CAP,
): ScrollMemory {
  memory.delete(key);
  memory.set(key, Math.max(0, Math.round(y)));
  while (memory.size > cap) {
    const oldest = memory.keys().next();
    if (oldest.done) break;
    memory.delete(oldest.value);
  }
  return memory;
}

/** Reads what `serialise` wrote; anything else (null, garbage, wrong shapes) is an empty memory. */
export function parse(text: string | null | undefined): ScrollMemory {
  const memory: ScrollMemory = new Map();
  if (!text) return memory;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return memory;
  }
  if (!Array.isArray(value)) return memory;
  for (const pair of value) {
    if (
      Array.isArray(pair) &&
      pair.length === 2 &&
      typeof pair[0] === "string" &&
      typeof pair[1] === "number" &&
      Number.isFinite(pair[1])
    ) {
      remember(memory, pair[0], pair[1]);
    }
  }
  return memory;
}

export function serialise(memory: ScrollMemory): string {
  return JSON.stringify([...memory]);
}

/**
 * One animation frame of a restore: "done" (nothing to do, or already there),
 * "scroll" (the page is tall enough: scroll now) or "wait" (the page is still
 * too short, because the list is being drawn again).
 */
export function restoreStep(state: {
  target: number | undefined;
  scrollY: number;
  /** The most the page can scroll: scrollHeight - innerHeight. */
  room: number;
}): "done" | "scroll" | "wait" {
  const { target, scrollY, room } = state;
  if (!target || target <= 0) return "done";
  if (Math.abs(scrollY - target) <= SCROLL_TOLERANCE) return "done";
  return room >= target - SCROLL_TOLERANCE ? "scroll" : "wait";
}
