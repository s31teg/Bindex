import type { Point, Rect } from "./geometry";
import {
  MARKER_TTL_MS,
  type Marker,
  type MarkerRole,
  type ScanCode,
  type TakeOutcome,
} from "./markers";
import { createRepeatFilter, REPEAT_WINDOW_MS } from "./repeat-filter";
import { classify, pickCandidates } from "./sighting";

/**
 * The read-and-take decision of the scan screen, with no camera, no clock and
 * no DOM in it: every event comes in with its time, and what to do comes out.
 * The component only feeds it events (a reading with its codes, a tap, a sheet
 * opening or closing, a request starting and finishing, a change of mode) and
 * runs the "take" it returns. The principle for every doubt: never take a part
 * the person did not mean, and never take one twice; when unsure, take nothing
 * and let the person tap. The rules:
 *
 * 1. What is decided is what is drawn. The candidates are the codes whose last
 *    sighting was in the square and that still count (rule 2), not the
 *    current reading alone. A Bindex label counts before any other kind of
 *    code. Exactly one candidate is "found" (the only one that can be taken by
 *    itself); every other marker has the role its own last sighting gives it.
 * 2. A code that was last seen in the square and then is not read is probably
 *    still there (glare, a blur): it stays a candidate, and stays drawn
 *    without a button, for `BLOCK_MS` after its last sighting and for at least
 *    `BLOCK_READINGS` readings (a slow phone reads every half second or less
 *    often), so a label beside it is not taken meanwhile. A code whose last
 *    sighting was outside the square left, and counts for `MARKER_TTL_MS` as a
 *    drawn marker only.
 * 3. A code is taken by itself only after it has been the one candidate and
 *    has stayed where it was for a dwell: by time, `DWELL_MS` and at least
 *    `DWELL_READINGS` readings, and over the whole dwell, not between two
 *    readings: the centre of its outline stays within `STEADY_SHARE` of the
 *    code's own size of where the dwell began (a reading that is further away
 *    starts the dwell again there). So a sweep or a slow pan takes nothing,
 *    however often the phone reads.
 * 4. A label that stays in view is taken once, whatever came of it: the repeat
 *    filter holds a key until it has not been read for its whole window
 *    (`REPEAT_WINDOW_MS`, longer than any glare), and what is held when a
 *    request finishes (answered, refused or lost) is the code taken, the
 *    codes that were in the square, and the codes in view that the filter
 *    already holds (taken before), not every code on the screen: a label that
 *    was only in view, outside the square, and never taken, is the next one
 *    the person moves to, and is taken by itself after the usual dwell. Time
 *    spent paused (a slow request, a sheet) or with the camera stopped does not
 *    count as time away for a code that was held and in view when it began:
 *    its hold starts again when reading resumes. "In view" does not depend on
 *    how often the phone reads: every code the filter holds that was seen in
 *    the last reading before the pause (or within the gap between the last two
 *    readings, or `MARKER_TTL_MS`, whichever is longer) is carried, not only
 *    the codes whose drawn marker is still alive. The same holds when a sheet
 *    closes and when the page comes back (`viewReturned`): what is in the
 *    square is not a new scan, nor is a taken label that is in view outside
 *    it; a label never taken that is outside the square on return counts as
 *    new. When the page comes back, every code carried across the hide is
 *    held again by the first reading back, whether or not that reading shows
 *    it (the camera may still be settling, and a picture that cannot be read
 *    changes nothing), and what is in the square is held, not scanned, in
 *    every reading up to `BLOCK_MS` after that first one, so one or two
 *    unreadable pictures do not turn what was there into a new scan. A label
 *    never taken that is first read after that is taken as usual; one first
 *    read sooner is held and needs a tap (or to leave the picture and come
 *    back). A code whose request is still running when the camera stops is
 *    carried too (a tap from outside the square, with the tab hidden while it
 *    runs). A sheet's close holds the first reading only. Nothing is ever
 *    retried by itself.
 * 5. A tap takes the code whatever the repeat filter says, but is ignored from
 *    the moment a request for that code starts (whoever started it) until
 *    `TAP_AFTER_TAKE_MS` after it finished, and only a code of the latest
 *    reading answers it.
 * 6. Reading pauses while a request runs or a sheet is open; what is in view
 *    when it resumes is not a new scan. (So a label slid into the square just
 *    as a sheet closes can be held, and then needs a tap.) A label that is
 *    held in view and has not just been taken says so in its caption.
 */

/** Readings of one code, spanning at least this long, take it by itself. */
export const DWELL_MS = 450;

/** ...and at least this many readings (a phone that reads every half second needs two). */
export const DWELL_READINGS = 2;

/**
 * "Steady": over the whole dwell the outline's centre stays within this share
 * of the code's own size of where the dwell began. Chosen with moving clips
 * (e2e/42-scan-slide.spec.ts) and the simulations of decide.test.ts: at 0.2 a
 * label panned at 0.5 label sizes a second (0.23 of its size in a dwell) is
 * never taken, whatever the reading rate, and one that is nearly still is. A
 * hand holding a phone at a label stays far inside it (a few pixels on a
 * label 60 px wide, 12 px allowed); a wobble wider than a fifth of the
 * label's size, or a drift of more than that over half a second, is not
 * steady and takes nothing: the person holds still, or taps.
 */
export const STEADY_SHARE = 0.2;

/** Never stricter than this many CSS pixels, so the jitter of a hand does not defeat a small code. */
export const STEADY_FLOOR_PX = 4;

/** Two readings further apart than this are not "consecutive" (the tab was hidden, the decoder stalled). */
export const MAX_READING_GAP_MS = 2000;

/** A tap on a code is ignored until this long after a request for it finished. */
export const TAP_AFTER_TAKE_MS = 2000;

/** A marker older than this answers no tap (the phone may have moved since). */
export const TAP_MAX_AGE_MS = 1000;

/** A code last seen in the square blocks the others for this long after its last sighting... */
export const BLOCK_MS = 1500;

/** ...and for at least this many readings that did not show it... */
export const BLOCK_READINGS = 3;

/** ...but never longer than this (a decoder that stalls does not block for ever). */
export const BLOCK_MAX_MS = 5000;

/** Why reading is paused besides a request: a sheet that holds the person's attention. */
export type PauseReason = "sheet" | "typing" | "photo";

/** What the component must do: take this code (look it up, take one out, count it). */
export type Take = {
  kind: "take";
  key: string;
  /** The text of the code, as read. */
  value: string;
  /** By itself (the scan) or by a tap. */
  via: "scan" | "tap";
};

export type DeciderOptions = {
  ttlMs?: number;
  dwellMs?: number;
  dwellReadings?: number;
  steadyShare?: number;
  steadyFloorPx?: number;
  repeatMs?: number;
  tapAfterTakeMs?: number;
  blockMs?: number;
  blockReadings?: number;
};

export type ScanDecider = {
  /** One reading of the camera: its codes (outlines in view pixels) and the square that decides. */
  reading: (at: number, codes: readonly ScanCode[], square: Rect) => Take[];
  /** A tap on the marker of `key`. */
  tap: (at: number, key: string) => Take[];
  /**
   * A request for `key` starts that the decision did not ask for (a typed
   * code, a choice from a photo). False, and nothing started, when a request
   * for `key` is already running, whoever started it: one removal, one answer.
   */
  begin: (key: string, at: number) => boolean;
  /**
   * The request for `key` is over, however it ended: answered, refused or lost
   * (`outcome`). Whatever the outcome, the code is held like one that was
   * taken: it must leave the view and come back, or be tapped.
   */
  finish: (key: string, at: number, outcome: TakeOutcome) => void;
  pause: (reason: PauseReason, at: number) => void;
  resume: (reason: PauseReason, at: number) => void;
  /** The mode changed: a half-confirmed code starts its confirmation again. */
  modeChanged: (at: number) => void;
  /** Time passed with no reading (paused, hidden): markers age. */
  age: (at: number) => Marker[];
  /**
   * The camera stopped (at `at`): nothing is in view. The codes the filter
   * held and that were in view are remembered, so that `viewReturned` can
   * treat them as still in view when the camera restarts.
   */
  clearView: (at: number) => void;
  /**
   * The page is visible again (the camera restarts): whatever the next
   * reading shows in the square is not a new scan, as after a sheet closes. A
   * tap still takes.
   */
  viewReturned: () => void;
  /** The markers to draw, each with the role the decision gives it. */
  markers: () => Marker[];
  /** True while a request runs or a sheet is open: do not read. */
  paused: () => boolean;
};

type Entry = {
  key: string;
  value: string;
  label: string | null;
  frame: Point[];
  crop: ScanCode["crop"];
  seenAt: number;
  current: boolean;
  /** Where the last sighting was: in the square or not. */
  inSquare: boolean;
  /** Readings since the last sighting that did not show it. */
  missed: number;
};

/** One code's dwell: where it began, and the readings since. */
type Run = {
  key: string;
  startAt: number;
  lastAt: number;
  readings: number;
  anchor: Point;
};

export function createScanDecider(options: DeciderOptions = {}): ScanDecider {
  const ttl = options.ttlMs ?? MARKER_TTL_MS;
  const dwell = options.dwellMs ?? DWELL_MS;
  const dwellReadings = options.dwellReadings ?? DWELL_READINGS;
  const share = options.steadyShare ?? STEADY_SHARE;
  const floor = options.steadyFloorPx ?? STEADY_FLOOR_PX;
  const tapAfterTake = options.tapAfterTakeMs ?? TAP_AFTER_TAKE_MS;
  const blockMs = options.blockMs ?? BLOCK_MS;
  const blockReadings = options.blockReadings ?? BLOCK_READINGS;
  const filter = createRepeatFilter(options.repeatMs ?? REPEAT_WINDOW_MS);

  let entries: Entry[] = [];
  let shown: Marker[] = [];
  let run: Run | null = null;
  const reasons = new Set<PauseReason>();
  const inFlight = new Set<string>();
  /**
   * The codes held when reading paused (in the square, or in view and already
   * held by the filter), and those finished since: held again when it resumes.
   */
  let inView = new Set<string>();
  /** The codes that were in view and held when the camera stopped: held again by the first reading after the page returns. */
  let carried = new Set<string>();
  /** When each code was last read by a reading that ran (not paused), for what is carried across a pause. */
  const sighted = new Map<string, number>();
  /** When the last reading that ran was taken, and how long after the one before it. */
  let lastReadingAt = Number.NEGATIVE_INFINITY;
  let lastGap = 0;
  /** A sheet was closed or the page came back: whatever the next reading shows in the square is not a new scan. */
  let holdNext = false;
  /** The page came back (not only a sheet): the first reading back also opens the window below. */
  let returned = false;
  /** Until this time (the first reading back plus `BLOCK_MS`), every reading's square is held, not scanned. */
  let holdUntil = Number.NEGATIVE_INFINITY;
  /** When the last request for a code finished. */
  const finishedAt = new Map<string, number>();
  /** How the last request for a code ended, for the caption, while the code is held in view. */
  const outcomes = new Map<string, TakeOutcome>();

  const paused = () => reasons.size > 0 || inFlight.size > 0;

  /** Whether a code last read at `entry.seenAt` still counts (and is drawn) at `at`. */
  function alive(entry: Entry, at: number): boolean {
    const since = at - entry.seenAt;
    if (!entry.inSquare) return since < ttl;
    // It vanished where it was: probably still there.
    return (
      since < Math.max(ttl, blockMs) ||
      (entry.missed < blockReadings && since < BLOCK_MAX_MS)
    );
  }

  /**
   * The codes to carry across a pause or a camera stop at `at`: those the
   * filter holds and that were read in the last reading that ran, or within
   * the gap before it (never less than the marker lifetime). Independent of
   * the reading period and of how long ago the last reading was dated by the
   * time the pause is noticed. A code never taken or held is not carried.
   */
  function carriedKeys(at: number): Set<string> {
    const window = Math.max(ttl, lastGap);
    const keys = new Set<string>();
    for (const [key, seenAt] of sighted) {
      if (seenAt >= lastReadingAt - window && filter.held(key, at)) {
        keys.add(key);
      }
    }
    return keys;
  }

  /** Runs a change to what pauses reading, and does what pausing or resuming needs. */
  function changePause(change: () => void, at: number) {
    const was = paused();
    change();
    const now = paused();
    if (!was && now) {
      ageEntries(at);
      // What is in the square, and what in view the filter already holds (taken before, stays on the
      // screen outside the square): the pause is not time away. A label in view that was never taken is
      // the next one the person moves to, and is not held. What is in view is not read from the drawn
      // markers alone: a marker outside the square lives only half a second, less than a reading of a slow phone.
      inView = new Set([
        ...entries.filter((entry) => entry.inSquare).map((entry) => entry.key),
        ...carriedKeys(at),
      ]);
      run = null;
    } else if (was && !now) {
      for (const key of inView) filter.hold(key, at);
      inView = new Set();
    }
  }

  function ageEntries(at: number) {
    entries = entries.filter((entry) => alive(entry, at));
  }

  /** A request for `key` starts. */
  function start(key: string, at: number) {
    outcomes.delete(key);
    changePause(() => inFlight.add(key), at);
  }

  /** The roles, from every code last seen in the square that still counts. */
  function build(at: number): string | null {
    const inWindow = entries
      .filter((entry) => entry.inSquare)
      .map((entry) => ({ key: entry.key, label: entry.label }));
    const candidates = pickCandidates(inWindow);
    const candidateKeys = new Set(candidates.map((code) => code.key));
    const [only] = candidates;
    const target = candidates.length === 1 && only ? only.key : null;
    for (const key of [...outcomes.keys()]) {
      if (!inFlight.has(key) && !paused() && !filter.held(key, at)) {
        outcomes.delete(key);
      }
    }
    shown = entries.map((entry) => {
      const role: MarkerRole = !entry.inSquare
        ? "outside"
        : entry.key === target
          ? "found"
          : "square";
      return {
        key: entry.key,
        value: entry.value,
        label: entry.label,
        role,
        candidate: candidateKeys.has(entry.key),
        current: entry.current,
        frame: entry.frame,
        crop: entry.crop,
        seenAt: entry.seenAt,
        after: outcomes.get(entry.key) ?? null,
        held: filter.held(entry.key, at),
      };
    });
    return target;
  }

  const steady = (from: Point, to: Point, size: number) =>
    Math.hypot(to.x - from.x, to.y - from.y) <= Math.max(floor, share * size);

  return {
    reading(at, codes, square) {
      if (paused() || !(square.width > 0 && square.height > 0)) {
        // A reading that ran while a sheet opened, or in a box with no size, is not a scan.
        ageEntries(at);
        build(at);
        return [];
      }
      const sighting = classify(codes, square);
      lastGap =
        lastReadingAt === Number.NEGATIVE_INFINITY
          ? 0
          : Math.min(Math.max(at - lastReadingAt, 0), MAX_READING_GAP_MS);
      lastReadingAt = at;
      for (const code of sighting.placed) sighted.set(code.key, at);
      for (const [key, seenAt] of sighted) {
        if (at - seenAt > REPEAT_WINDOW_MS) sighted.delete(key);
      }
      const fresh = new Map(sighting.placed.map((code) => [code.key, code]));
      const next: Entry[] = [];
      const entryOf = (code: (typeof sighting.placed)[number]): Entry => ({
        key: code.key,
        value: code.value,
        label: code.label,
        frame: code.frame,
        crop: code.crop,
        seenAt: at,
        current: true,
        inSquare: code.inSquare,
        missed: 0,
      });
      for (const entry of entries) {
        const code = fresh.get(entry.key);
        if (code) {
          next.push(entryOf(code));
          fresh.delete(entry.key);
        } else {
          const missed = { ...entry, current: false, missed: entry.missed + 1 };
          if (alive(missed, at)) next.push(missed);
        }
      }
      for (const code of fresh.values()) next.push(entryOf(code));
      entries = next;

      const back = carried;
      carried = new Set();
      if (holdNext) {
        // The first reading after a sheet closed or the page came back: what is in the square is not a new scan.
        // Every label that was taken before and was in view when the camera stopped is held again, whether this
        // reading shows it or not (as a sheet does), so a picture that cannot be read changes nothing.
        holdNext = false;
        for (const key of back) filter.hold(key, at);
        for (const code of sighting.placed) {
          if (code.inSquare) filter.hold(code.key, at);
        }
        if (returned) {
          // A camera that has just restarted may need a moment: the same holds for every reading in the next
          // `BLOCK_MS`, so one or two pictures that cannot be read do not turn what was there into a new scan.
          returned = false;
          holdUntil = at + blockMs;
        }
        run = null;
        build(at);
        return [];
      }
      if (at <= holdUntil) {
        for (const code of sighting.placed) {
          if (code.inSquare) filter.hold(code.key, at);
          else filter.seen(code.key, at);
        }
        run = null;
        build(at);
        return [];
      }
      for (const code of sighting.placed) filter.seen(code.key, at);

      const target = build(at);
      const [only] = sighting.candidates;
      if (!only || sighting.candidates.length !== 1 || only.key !== target) {
        run = null;
        return [];
      }
      if (
        run &&
        run.key === only.key &&
        at - run.lastAt <= MAX_READING_GAP_MS &&
        steady(run.anchor, only.centre, only.size)
      ) {
        run.lastAt = at;
        run.readings += 1;
      } else {
        run = {
          key: only.key,
          startAt: at,
          lastAt: at,
          readings: 1,
          anchor: only.centre,
        };
      }
      if (run.lastAt - run.startAt < dwell || run.readings < dwellReadings) {
        return [];
      }
      if (!filter.accept(only.key, at)) return [];
      run = null;
      start(only.key, at);
      return [{ kind: "take", key: only.key, value: only.value, via: "scan" }];
    },

    tap(at, key) {
      if (reasons.size > 0) return [];
      const entry = entries.find((candidate) => candidate.key === key);
      // Only a code of the latest reading answers a tap: the phone may have moved since an older one.
      if (!entry || !entry.current || at - entry.seenAt >= TAP_MAX_AGE_MS) {
        return [];
      }
      if (inFlight.has(key)) return [];
      // The person reached for the marker while the scan took it, or took it a moment ago: not a second one.
      const done = finishedAt.get(key);
      if (done !== undefined && at - done < tapAfterTake) return [];
      run = null;
      start(key, at);
      return [{ kind: "take", key, value: entry.value, via: "tap" }];
    },

    begin(key, at) {
      if (inFlight.has(key)) return false;
      start(key, at);
      return true;
    },

    finish(key, at, outcome) {
      changePause(() => {
        inFlight.delete(key);
        // However it ended, it is held like a code that was taken: it must leave and come back, or be tapped.
        inView.add(key);
        finishedAt.set(key, at);
        outcomes.set(key, outcome);
      }, at);
    },

    pause(reason, at) {
      changePause(() => reasons.add(reason), at);
    },

    resume(reason, at) {
      if (!reasons.has(reason)) return;
      changePause(() => reasons.delete(reason), at);
      holdNext = true;
    },

    modeChanged() {
      run = null;
      outcomes.clear();
    },

    age(at) {
      ageEntries(at);
      build(at);
      return shown;
    },

    clearView(at) {
      ageEntries(at);
      // What is held and was in view, whatever the reading period; and, when reading is already paused, what was
      // carried at the start of that pause (the filter has not been renewed since), and every code whose request
      // is still running (a tap from outside the square on a label never held: its request ends while hidden, and
      // it must be held again by the first reading back like the rest).
      for (const key of carriedKeys(at)) carried.add(key);
      if (paused())
        for (const key of [...inView, ...inFlight]) carried.add(key);
      sighted.clear();
      lastReadingAt = Number.NEGATIVE_INFINITY;
      lastGap = 0;
      entries = [];
      shown = [];
      run = null;
    },

    viewReturned() {
      holdNext = true;
      returned = true;
    },

    markers: () => shown,
    paused,
  };
}
