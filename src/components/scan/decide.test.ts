import { describe, expect, it } from "vitest";
import {
  BLOCK_MS,
  BLOCK_READINGS,
  createScanDecider,
  DWELL_MS,
  DWELL_READINGS,
  type ScanDecider,
  STEADY_FLOOR_PX,
  STEADY_SHARE,
  TAP_AFTER_TAKE_MS,
  type Take,
} from "./decide";
import { type FrameCrop, liveCrop, scanSquare } from "./geometry";
import {
  AWAY_SECONDS,
  captionFor,
  MARKER_TTL_MS,
  type ScanCode,
  type TakeOutcome,
} from "./markers";
import { REPEAT_WINDOW_MS } from "./repeat-filter";

/** An upright phone: a 390 x 779 box, so the square is 200 px in the middle (95..295 by 289.5..489.5). */
const view = { width: 390, height: 779 };
const crop = liveCrop({ width: 1080, height: 1920 }, view) as FrameCrop;
const square = scanSquare(view);
const MIDDLE = { x: 195, y: 389.5 };
const OUTSIDE = { x: 195, y: 650 };

const link = (code: string) => `HTTPS://BINDEX.EXAMPLE.COM/I/${code}`;
const A = link("AAAAAA");
const B = link("BBBBBB");
const EAN = "5012345678955";

/** A code of `side` view px whose middle is at (x, y). The frame outline is the same box (the mapping is tested in geometry.test.ts). */
function code(value: string, x: number, y: number, side = 60): ScanCode {
  const h = side / 2;
  const points = [
    { x: x - h, y: y - h },
    { x: x + h, y: y - h },
    { x: x + h, y: y + h },
    { x: x - h, y: y + h },
  ];
  return { value, points, frame: points, crop };
}

const at = (value: string, p = MIDDLE, side = 60) =>
  code(value, p.x, p.y, side);

type Taken = { at: number; take: Take };

/** Feeds a reading every `step` ms from `from` to `to` (both included) and returns the takes. */
function readings(
  decider: ScanDecider,
  from: number,
  to: number,
  codesAt: (time: number) => ScanCode[],
  step = 125,
): Taken[] {
  const taken: Taken[] = [];
  for (let time = from; time <= to; time += step) {
    for (const take of decider.reading(time, codesAt(time), square)) {
      taken.push({ at: time, take });
    }
  }
  return taken;
}

const keysOf = (taken: Taken[]) => taken.map((entry) => entry.take.key);

describe("the constants", () => {
  it("dwell for at least 450 ms and two readings, steady within a fifth of the code's own size over the whole dwell", () => {
    expect(DWELL_MS).toBe(450);
    expect(DWELL_READINGS).toBe(2);
    expect(STEADY_SHARE).toBe(0.2);
    expect(STEADY_FLOOR_PX).toBeGreaterThan(0);
    expect(MARKER_TTL_MS).toBe(500);
  });

  it("a code last seen in the square blocks the others for 1.5 s and three readings", () => {
    expect(BLOCK_MS).toBe(1500);
    expect(BLOCK_READINGS).toBe(3);
    expect(TAP_AFTER_TAKE_MS).toBe(2000);
  });
});

describe("taking one label by itself", () => {
  it("takes the one label in the square once it has been steady for the dwell, and not before", () => {
    const decider = createScanDecider();
    const taken = readings(decider, 0, 2000, () => [at(A)]);
    // Readings at 0, 125, 250, 375 span 375 ms: not enough. The one at 500 spans 500 ms.
    expect(taken).toEqual([
      {
        at: 500,
        take: { kind: "take", key: "AAAAAA", value: A, via: "scan" },
      },
    ]);
  });

  it("marks it found as soon as it is the only candidate, before it is taken", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(A)], square);
    expect(decider.markers().map((m) => [m.key, m.role, m.current])).toEqual([
      ["AAAAAA", "found", true],
    ]);
  });

  it("takes nothing from a label outside the square, however long it stays", () => {
    const decider = createScanDecider();
    expect(readings(decider, 0, 5000, () => [at(A, OUTSIDE)])).toEqual([]);
    expect(decider.markers()[0]?.role).toBe("outside");
  });

  it("takes a product barcode only when no label is in the square", () => {
    const alone = createScanDecider();
    expect(keysOf(readings(alone, 0, 1000, () => [at(EAN)]))).toEqual([EAN]);
    const beside = createScanDecider();
    const taken = readings(beside, 0, 1000, () => [
      at(EAN, { x: 150, y: 389.5 }),
      at(A, { x: 240, y: 389.5 }),
    ]);
    expect(keysOf(taken)).toEqual(["AAAAAA"]);
  });

  it("takes nothing from two labels in the square", () => {
    const decider = createScanDecider();
    const taken = readings(decider, 0, 5000, () => [
      at(A, { x: 150, y: 389.5 }),
      at(B, { x: 240, y: 389.5 }),
    ]);
    expect(taken).toEqual([]);
    expect(decider.markers().map((m) => m.role)).toEqual(["square", "square"]);
  });
});

describe("a label that comes back is taken again (S1)", () => {
  it.each([
    4000, 10_000, 60_000,
  ])("taken, out of the picture for %i ms, back: taken again", (away) => {
    const decider = createScanDecider();
    const first = readings(decider, 0, 1500, () => [at(A)]);
    expect(first).toHaveLength(1);
    // The request ran 100 ms.
    decider.finish("AAAAAA", 600, "ok");
    // The label leaves view for `away` ms: readings keep coming, with nothing in them.
    const goneUntil = 1500 + away;
    expect(readings(decider, 1625, goneUntil, () => [])).toEqual([]);
    const back = readings(decider, goneUntil + 125, goneUntil + 2000, () => [
      at(A),
    ]);
    expect(keysOf(back)).toEqual(["AAAAAA"]);
  });

  it("does not take it again while it stays in view, however long", () => {
    const decider = createScanDecider();
    const taken = readings(decider, 0, 60_000, () => [at(A)]).filter(
      () => true,
    );
    expect(taken).toHaveLength(1);
  });

  it("does not take it again after it was unreadable for 2.5 s (glare), as the same sighting", () => {
    const decider = createScanDecider();
    readings(decider, 0, 600, () => [at(A)]);
    decider.finish("AAAAAA", 650, "ok");
    expect(readings(decider, 750, 3125, () => [])).toEqual([]);
    expect(readings(decider, 3250, 9000, () => [at(A)])).toEqual([]);
  });

  it("takes it once when the request takes three seconds and the label stays in view", () => {
    const decider = createScanDecider();
    const first = readings(decider, 0, 500, () => [at(A)]);
    expect(keysOf(first)).toEqual(["AAAAAA"]);
    expect(decider.paused()).toBe(true);
    // Nothing is read while the request runs (the component skips the reading); a reading that was
    // already under way when the take started is not a scan either.
    expect(readings(decider, 625, 1000, () => [at(A)])).toEqual([]);
    decider.finish("AAAAAA", 3500, "ok");
    expect(decider.paused()).toBe(false);
    expect(readings(decider, 3625, 12_000, () => [at(A)])).toEqual([]);
  });

  it("takes it once when the sheet stays open for a minute and the label stays in view", () => {
    const decider = createScanDecider();
    const first = readings(decider, 0, 500, () => [at(A)]);
    expect(first).toHaveLength(1);
    // Look up: the sheet opens before the request is marked finished.
    decider.pause("sheet", 700);
    decider.finish("AAAAAA", 700, "ok");
    expect(decider.paused()).toBe(true);
    decider.resume("sheet", 60_700);
    expect(readings(decider, 60_825, 70_000, () => [at(A)])).toEqual([]);
    // It goes out of the picture for four seconds and comes back: taken again.
    readings(decider, 70_125, 74_125, () => []);
    expect(keysOf(readings(decider, 74_250, 75_500, () => [at(A)]))).toEqual([
      "AAAAAA",
    ]);
  });
});

describe("a take that failed is never retried by itself (T1)", () => {
  it.each([
    "refused",
    "unknown",
  ] as TakeOutcome[])("%s: the label stays in view for a minute and is taken once, not again and again", (outcome) => {
    const decider = createScanDecider();
    const first = readings(decider, 0, 500, () => [at(A)]);
    expect(first).toHaveLength(1);
    decider.finish("AAAAAA", 600, outcome);
    // 60 s in view, readings every 125 ms: no second take by itself, however the first ended.
    expect(readings(decider, 625, 60_000, () => [at(A)])).toEqual([]);
  });

  it.each([
    "refused",
    "unknown",
  ] as TakeOutcome[])("%s: it is treated like a label that was taken: it must leave and come back, and then it counts again", (outcome) => {
    const decider = createScanDecider();
    readings(decider, 0, 500, () => [at(A)]);
    decider.finish("AAAAAA", 600, outcome);
    expect(readings(decider, 625, 3000, () => [at(A)])).toEqual([]);
    // Out of the picture for four seconds, then back.
    expect(readings(decider, 3125, 7125, () => [])).toEqual([]);
    expect(keysOf(readings(decider, 7250, 8500, () => [at(A)]))).toEqual([
      "AAAAAA",
    ]);
  });

  it("a request that never finished keeps reading paused: nothing is taken meanwhile, and nothing is retried", () => {
    const decider = createScanDecider();
    readings(decider, 0, 500, () => [at(A)]);
    expect(decider.paused()).toBe(true);
    expect(readings(decider, 625, 30_000, () => [at(A)])).toEqual([]);
  });

  it("a tap is the way to try again, once the moment after the request has passed", () => {
    const decider = createScanDecider();
    readings(decider, 0, 500, () => [at(A)]);
    decider.finish("AAAAAA", 600, "refused");
    readings(decider, 700, 750, () => [at(A)]);
    expect(decider.tap(750, "AAAAAA")).toEqual([]);
    // The label stays in view the whole time: nothing is taken by itself.
    expect(readings(decider, 875, 2700, () => [at(A)])).toEqual([]);
    expect(decider.tap(2700, "AAAAAA")).toEqual([
      { kind: "take", key: "AAAAAA", value: A, via: "tap" },
    ]);
  });

  it("says what happened to the label that stays in view, by outcome", () => {
    for (const outcome of ["ok", "refused", "unknown"] as TakeOutcome[]) {
      const decider = createScanDecider();
      readings(decider, 0, 500, () => [at(A)]);
      expect(decider.markers()[0]?.after).toBeNull();
      decider.finish("AAAAAA", 600, outcome);
      decider.reading(700, [at(A)], square);
      expect(decider.markers()[0]?.after).toBe(outcome);
      // Out of the picture for four seconds: it is a new sighting again, with nothing said about it.
      readings(decider, 825, 4800, () => []);
      decider.reading(4925, [at(A)], square);
      expect(decider.markers()[0]?.after).toBeNull();
    }
  });
});

describe("a tap (S1, S3)", () => {
  it("takes a label that was taken five seconds ago and is still in view", () => {
    const decider = createScanDecider();
    readings(decider, 0, 500, () => [at(A)]);
    decider.finish("AAAAAA", 600, "ok");
    readings(decider, 625, 5500, () => [at(A)]);
    const takes = decider.tap(5500, "AAAAAA");
    expect(takes).toEqual([
      { kind: "take", key: "AAAAAA", value: A, via: "tap" },
    ]);
  });

  it("takes a label that was taken a moment ago and left the view for a minute", () => {
    const decider = createScanDecider();
    readings(decider, 0, 500, () => [at(A)]);
    decider.finish("AAAAAA", 600, "ok");
    readings(decider, 625, 60_000, () => []);
    decider.reading(60_125, [at(A)], square);
    expect(decider.tap(60_130, "AAAAAA")).toHaveLength(1);
  });

  it("takes a code outside the square, and one of several in it", () => {
    const decider = createScanDecider();
    decider.reading(
      0,
      [
        at(A, { x: 150, y: 389.5 }),
        at(B, { x: 240, y: 389.5 }),
        at(EAN, OUTSIDE),
      ],
      square,
    );
    expect(decider.tap(10, EAN)[0]?.key).toBe(EAN);
    decider.finish(EAN, 100, "ok");
    decider.reading(
      850,
      [at(A, { x: 150, y: 389.5 }), at(B, { x: 240, y: 389.5 })],
      square,
    );
    expect(decider.tap(900, "BBBBBB")[0]?.key).toBe("BBBBBB");
  });

  it("takes a double tap once", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(A)], square);
    expect(decider.tap(10, "AAAAAA")).toHaveLength(1);
    // While the request runs, and then until 2 s after it finished, the same code is not taken again.
    expect(decider.tap(300, "AAAAAA")).toEqual([]);
    decider.finish("AAAAAA", 400, "ok");
    // The label stays in view; nothing is taken by itself.
    expect(readings(decider, 450, 500, () => [at(A)])).toEqual([]);
    expect(decider.tap(500, "AAAAAA")).toEqual([]);
    expect(readings(decider, 625, 2375, () => [at(A)])).toEqual([]);
    expect(decider.tap(2399, "AAAAAA")).toEqual([]);
    // A deliberate second tap after the moment is a second take.
    expect(decider.tap(400 + TAP_AFTER_TAKE_MS, "AAAAAA")).toHaveLength(1);
  });

  it("does not take a code while its request is running, however late the tap", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(A)], square);
    expect(decider.tap(10, "AAAAAA")).toHaveLength(1);
    expect(decider.tap(5000, "AAAAAA")).toEqual([]);
  });

  it("ignores a tap on an older marker: only the codes of the latest reading answer", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(A), at(B, OUTSIDE)], square);
    // The next reading shows only B: A is still drawn (400 ms is inside the marker lifetime) but is not tappable.
    decider.reading(125, [at(B, OUTSIDE)], square);
    const markers = decider.markers();
    expect(markers.map((m) => [m.key, m.current])).toEqual([
      ["AAAAAA", false],
      ["BBBBBB", true],
    ]);
    expect(decider.tap(200, "AAAAAA")).toEqual([]);
    expect(decider.tap(210, "BBBBBB")).toHaveLength(1);
  });

  it("ignores a tap while a sheet is open, and one on a marker that is gone", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(A)], square);
    decider.pause("sheet", 50);
    expect(decider.tap(100, "AAAAAA")).toEqual([]);
    decider.resume("sheet", 200);
    expect(decider.tap(250, "ZZZZZZ")).toEqual([]);
  });
});

describe("a tap just after a take is ignored, whoever started the take (T2)", () => {
  /** A label taken by itself at 500 ms; the request runs 100 ms. */
  function takenByItself() {
    const decider = createScanDecider();
    const first = readings(decider, 0, 500, () => [at(A)]);
    expect(first).toHaveLength(1);
    expect(first[0]?.at).toBe(500);
    return decider;
  }

  it("a tap 50 ms after the automatic take, while the request runs, takes nothing", () => {
    const decider = takenByItself();
    expect(decider.tap(550, "AAAAAA")).toEqual([]);
    decider.finish("AAAAAA", 600, "ok");
  });

  it.each([
    300, 700,
  ])("a tap %i ms after the automatic take (the request finished at 600) takes nothing", (after) => {
    const decider = takenByItself();
    decider.finish("AAAAAA", 600, "ok");
    decider.reading(500 + after - 1, [at(A)], square);
    expect(decider.tap(500 + after, "AAAAAA")).toEqual([]);
  });

  it("a tap 2500 ms after the automatic take, when the toast has long been read, takes the next one", () => {
    const decider = takenByItself();
    decider.finish("AAAAAA", 600, "ok");
    decider.reading(2999, [at(A)], square);
    expect(decider.tap(3000, "AAAAAA")).toEqual([
      { kind: "take", key: "AAAAAA", value: A, via: "tap" },
    ]);
  });

  it("the moment lasts 2 s after the request finished, however long the request ran", () => {
    const decider = takenByItself();
    // A slow request: it finishes 3 s after it started.
    decider.finish("AAAAAA", 3500, "ok");
    expect(readings(decider, 3625, 5375, () => [at(A)])).toEqual([]);
    expect(decider.tap(5400, "AAAAAA")).toEqual([]);
    expect(readings(decider, 5500, 5500, () => [at(A)])).toEqual([]);
    expect(decider.tap(5500, "AAAAAA")).toHaveLength(1);
  });

  it("a tap that started the take blocks the taps after it the same way", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(A)], square);
    expect(decider.tap(10, "AAAAAA")).toHaveLength(1);
    decider.finish("AAAAAA", 200, "ok");
    for (const time of [300, 900, 1500, 2150]) {
      decider.reading(time, [at(A)], square);
      expect(decider.tap(time, "AAAAAA")).toEqual([]);
    }
    decider.reading(2250, [at(A)], square);
    expect(decider.tap(2250, "AAAAAA")).toHaveLength(1);
  });

  it("a typed code or a photo's choice counts too: a tap on that code's marker is ignored after it", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(A)], square);
    decider.begin("AAAAAA", 10);
    decider.finish("AAAAAA", 300, "ok");
    decider.pause("typing", 350);
    decider.resume("typing", 400);
    decider.reading(450, [at(A)], square);
    expect(decider.tap(600, "AAAAAA")).toEqual([]);
    decider.reading(2400, [at(A)], square);
    expect(decider.tap(2400, "AAAAAA")).toHaveLength(1);
  });

  it("only the code that was taken is held: another marker can be tapped at once", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(A, { x: 150, y: 389.5 }), at(B, OUTSIDE)], square);
    expect(decider.tap(10, "AAAAAA")).toHaveLength(1);
    decider.finish("AAAAAA", 100, "ok");
    decider.reading(200, [at(A, { x: 150, y: 389.5 }), at(B, OUTSIDE)], square);
    expect(decider.tap(300, "BBBBBB")).toHaveLength(1);
  });
});

describe("several labels, one missed (S2)", () => {
  const left = { x: 150, y: 389.5 };
  const right = { x: 240, y: 389.5 };

  it("takes nothing when the second label is missed by two readings", () => {
    const decider = createScanDecider();
    const taken = readings(decider, 0, 6000, (t) => {
      const missed = t >= 1000 && t < 1250;
      return missed ? [at(A, left)] : [at(A, left), at(B, right)];
    });
    expect(taken).toEqual([]);
  });

  it("takes nothing when the second label is unreadable for 0.4 s, again and again", () => {
    const decider = createScanDecider();
    // A 1.5 s loop: both for 1.1 s, then only A for 0.4 s.
    const taken = readings(decider, 0, 12_000, (t) =>
      t % 1500 >= 1100 ? [at(A, left)] : [at(A, left), at(B, right)],
    );
    expect(taken).toEqual([]);
  });

  it("draws what it decides: the missed label's marker is still a code in the square, and nobody is found", () => {
    const decider = createScanDecider();
    readings(decider, 0, 500, () => [at(A, left), at(B, right)]);
    decider.reading(625, [at(A, left)], square);
    const markers = decider.markers();
    expect(markers.map((m) => [m.key, m.role, m.current])).toEqual([
      ["AAAAAA", "square", true],
      ["BBBBBB", "square", false],
    ]);
    expect(captionFor(markers)).toBe(
      "2 labels in the square. Move closer so that one is in the square, or tap the one you want.",
    );
  });

  it("never draws two found markers, and a found marker is always the only candidate", () => {
    const decider = createScanDecider();
    // A messy sequence: B comes and goes, C flickers outside, a barcode sits in the square.
    for (let t = 0; t <= 8000; t += 125) {
      const scene = [at(A, left)];
      if (t % 700 < 400) scene.push(at(B, right));
      if (t % 500 < 250) scene.push(at(link("CCCCCC"), OUTSIDE));
      if (t % 900 < 300) scene.push(at(EAN, { x: 195, y: 330 }));
      decider.reading(t, scene, square);
      const markers = decider.markers();
      const found = markers.filter((m) => m.role === "found");
      expect(found.length).toBeLessThanOrEqual(1);
      const candidates = markers.filter((m) => m.candidate);
      if (found[0]) {
        expect(found[0].candidate).toBe(true);
        expect(
          markers.filter((m) => m.candidate && m.role !== "outside"),
        ).toHaveLength(1);
        expect(captionFor(markers)).toContain(`label ${found[0].label}`);
      } else {
        expect(captionFor(markers)).not.toContain("Found");
      }
      expect(candidates.length).toBeGreaterThanOrEqual(found.length);
    }
  });

  it("takes the first label only after the second has been gone for the blocking time and then a dwell", () => {
    const decider = createScanDecider();
    readings(decider, 0, 500, () => [at(A, left), at(B, right)]);
    // B's last reading was at 500, in the square; from now only A.
    const taken = readings(decider, 625, 4000, () => [at(A, left)]);
    expect(keysOf(taken)).toEqual(["AAAAAA"]);
    // B blocks until 500 + 1500; A is then alone in the square, and must be steady a dwell after that.
    expect(taken[0]?.at).toBeGreaterThanOrEqual(500 + BLOCK_MS + DWELL_MS);
    expect(taken[0]?.at).toBeLessThan(500 + BLOCK_MS + DWELL_MS + 250);
  });

  it("does not count a code that was last seen outside the square: it left, so the label that stays is taken after the usual dwell", () => {
    const decider = createScanDecider();
    // B was in the square at 0 and is outside from 125 on; A is alone and steady in the square.
    decider.reading(0, [at(A, left), at(B, right)], square);
    const taken = readings(decider, 125, 1500, () => [
      at(A, left),
      at(B, OUTSIDE),
    ]);
    expect(keysOf(taken)).toEqual(["AAAAAA"]);
    // A's dwell started at the reading after B left the square (125): 125 + 450 = 575, at readings every 125 ms.
    expect(taken[0]?.at).toBe(625);
  });
});

describe("a label that vanishes in the square still blocks its neighbour (T4)", () => {
  const left = { x: 150, y: 389.5 };
  const right = { x: 240, y: 389.5 };

  /** Both labels for a while, then B missing for `gap` ms, then both again; one reading every `step` ms. */
  function glare(gap: number, step: number, total = 12_000) {
    const decider = createScanDecider();
    const lostFrom = 1000;
    const taken = readings(
      decider,
      0,
      total,
      (t) => {
        const hidden = t >= lostFrom && t < lostFrom + gap;
        return hidden ? [at(A, left)] : [at(A, left), at(B, right)];
      },
      step,
    );
    return { decider, taken };
  }

  it.each([
    1000, 1200, 1375,
  ])("takes nothing when the other label is unreadable for %i ms (readings every 125 ms)", (gap) => {
    expect(glare(gap, 125).taken).toEqual([]);
  });

  it.each([
    500, 1000,
  ])("takes nothing when it is unreadable for %i ms on a slow phone that reads every 500 ms (two missed readings are not enough)", (gap) => {
    expect(glare(gap, 500).taken).toEqual([]);
  });

  it("takes nothing when it is unreadable for two readings of a phone that reads every second", () => {
    // Missing at 1000 and 2000 (the readings are every 1000 ms): three readings are needed to let it go.
    const decider = createScanDecider();
    const taken = readings(
      decider,
      0,
      9000,
      (t) =>
        t === 1000 || t === 2000 ? [at(A, left)] : [at(A, left), at(B, right)],
      1000,
    );
    expect(taken).toEqual([]);
  });

  it("lets it go after the blocking time when the other label has really gone: 1.6 s unreadable, then A is taken", () => {
    const decider = createScanDecider();
    readings(decider, 0, 1000, () => [at(A, left), at(B, right)]);
    const taken = readings(decider, 1125, 6000, () => [at(A, left)]);
    expect(keysOf(taken)).toEqual(["AAAAAA"]);
    expect(taken[0]?.at).toBeGreaterThanOrEqual(1000 + BLOCK_MS);
  });

  it("draws the blocking label, without a button, as long as it blocks, and the caption agrees", () => {
    const decider = createScanDecider();
    readings(decider, 0, 500, () => [at(A, left), at(B, right)]);
    // B is not read from 625 on.
    for (const time of [625, 1000, 1499, 1999]) {
      decider.reading(time, [at(A, left)], square);
      const markers = decider.markers();
      expect(markers.map((m) => [m.key, m.role, m.current])).toEqual([
        ["AAAAAA", "square", true],
        ["BBBBBB", "square", false],
      ]);
      expect(captionFor(markers)).toContain("2 labels in the square");
    }
    decider.reading(2000, [at(A, left)], square);
    expect(decider.markers().map((m) => [m.key, m.role])).toEqual([
      ["AAAAAA", "found"],
    ]);
  });

  it("does not block, and is drawn only for the marker lifetime, when its last sighting was outside the square", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(A, left), at(B, right)], square);
    decider.reading(125, [at(A, left), at(B, OUTSIDE)], square);
    // B is not read from 250 on: its marker stays for half a second and is no candidate.
    decider.reading(250, [at(A, left)], square);
    const markers = decider.markers();
    expect(markers.map((m) => [m.key, m.role, m.candidate])).toEqual([
      ["AAAAAA", "found", true],
      ["BBBBBB", "outside", false],
    ]);
    decider.reading(125 + MARKER_TTL_MS, [at(A, left)], square);
    expect(decider.markers().map((m) => m.key)).toEqual(["AAAAAA"]);
  });

  it("moving from one label to the next still works: after the first has slid out of the square the next is taken after the usual dwell", () => {
    const decider = createScanDecider();
    // A is taken where it is; then both slide to the right: A leaves the square while B comes in, 30 px a reading.
    const first = readings(decider, 0, 500, () => [
      at(A, { x: 195, y: 389.5 }),
    ]);
    expect(keysOf(first)).toEqual(["AAAAAA"]);
    decider.finish("AAAAAA", 600, "ok");
    const slide = (t: number) => {
      const shift = Math.max(0, ((t - 625) / 125) * 30);
      return [
        at(A, { x: 195 + shift, y: 389.5 }),
        at(B, { x: 195 - 120 + shift, y: 389.5 }),
      ];
    };
    // Until A has gone outside the square (right edge 295: it centre passes it at shift 100) B may not be taken.
    const moving = readings(decider, 625, 1500, slide);
    expect(moving).toEqual([]);
    // Held there (A outside, B in the square, steady): B is taken after the dwell, no 1.5 s wait.
    const settled = slide(1500);
    const held = readings(decider, 1625, 4000, () => settled);
    expect(keysOf(held)).toEqual(["BBBBBB"]);
    expect(held[0]?.at).toBeLessThan(1500 + DWELL_MS + 500);
  });
});

describe("a sweep is not a scan (S4)", () => {
  it("takes nothing from a label that moves across the square", () => {
    const decider = createScanDecider();
    // 30 px every 125 ms: 240 px a second, half a label per reading.
    const taken = readings(decider, 0, 2000, (t) => [
      at(A, { x: 95 + (t / 125) * 30, y: 389.5 }),
    ]);
    expect(taken).toEqual([]);
  });

  it("takes nothing from two readings 125 ms apart (the old rule took it)", () => {
    const decider = createScanDecider();
    expect(readings(decider, 0, 125, () => [at(A)])).toEqual([]);
  });

  it("takes the label once it is held still after the sweep", () => {
    const decider = createScanDecider();
    // From the left edge of the square to its right part, 30 px per reading.
    const moving = readings(decider, 0, 750, (t) => [
      at(A, { x: 95 + (t / 125) * 30, y: 389.5 }),
    ]);
    expect(moving).toEqual([]);
    // Held at the last place: the reading at 750 already stood there, so the dwell runs from it.
    const place = { x: 95 + (750 / 125) * 30, y: 389.5 };
    const held = readings(decider, 875, 3000, () => [at(A, place)]);
    expect(keysOf(held)).toEqual(["AAAAAA"]);
    expect(held[0]?.at).toBeGreaterThanOrEqual(750 + DWELL_MS);
    expect(held[0]?.at).toBeLessThan(750 + DWELL_MS + 250);
  });

  it("allows the drift of a hand: a few pixels between readings", () => {
    const decider = createScanDecider();
    const taken = readings(decider, 0, 1500, (t) => [
      at(A, { x: 195 + Math.sin(t / 90) * 3, y: 389.5 + Math.cos(t / 70) * 3 }),
    ]);
    expect(taken).toHaveLength(1);
  });

  it("is steady only within a share of the code's own size: a small code tolerates less than a large one", () => {
    // 3 px between readings (24 px a second) for 500 ms is 12 px: inside a fifth of a 150 px code (30 px), outside a fifth of a 40 px one (8 px).
    const step = (t: number, size: number) =>
      at(A, { x: 150 + (t / 125) * 3, y: 389.5 }, size);
    const large = createScanDecider();
    expect(readings(large, 0, 700, (t) => [step(t, 150)])).toHaveLength(1);
    const small = createScanDecider();
    expect(readings(small, 0, 1500, (t) => [step(t, 40)])).toEqual([]);
  });

  it("an ordinary hand tremor takes, at every reading rate; a wobble wider than a fifth of the label does not", () => {
    for (const step of [125, 250, 500]) {
      const steady = createScanDecider();
      const taken = readings(
        steady,
        0,
        3000,
        (t) => [
          at(A, {
            x: 195 + Math.sin(t / 90) * 3,
            y: 389.5 + Math.cos(t / 70) * 3,
          }),
        ],
        step,
      );
      expect(taken, `readings every ${step} ms`).toHaveLength(1);
    }
    // A 60 px label that swings 15 px to either side (a fifth is 12 px) is never steady.
    const wobbling = createScanDecider();
    const none = readings(wobbling, 0, 8000, (t) => [
      at(A, { x: 195 + (Math.round(t / 125) % 2 === 0 ? 15 : -15), y: 389.5 }),
    ]);
    expect(none).toEqual([]);
  });

  describe("a pan is not a dwell, however often the phone reads (T5)", () => {
    // A 60 px label slides across the square at `rate` label sizes a second, then stops where it ends.
    const pan = (rate: number, step: number) => {
      const decider = createScanDecider();
      const speed = (rate * 60) / 1000; // px per ms
      const stopAt = 2400;
      const place = (t: number) => 100 + speed * Math.min(t, stopAt);
      const moving = readings(
        decider,
        0,
        stopAt - step,
        (t) => [at(A, { x: place(t), y: 389.5 })],
        step,
      );
      return { decider, moving, place, stopAt };
    };

    it.each([
      [0.5, 125],
      [0.7, 125],
      [0.5, 250],
      [0.7, 250],
      [0.5, 500],
      [0.7, 500],
      [0.7, 60],
    ])("a pan of %f label sizes a second, read every %i ms, takes nothing", (rate, step) => {
      expect(pan(rate, step).moving).toEqual([]);
    });

    it("a label held still at the end of the pan is taken after the dwell, at every reading rate", () => {
      for (const step of [125, 250, 500]) {
        const { decider, place, stopAt } = pan(0.7, step);
        const held = readings(
          decider,
          stopAt,
          stopAt + 4000,
          () => [at(A, { x: place(stopAt), y: 389.5 })],
          step,
        );
        expect(keysOf(held), `every ${step} ms`).toEqual(["AAAAAA"]);
        // Nothing is taken before it has stopped; the last readings of the pan may already be within a fifth of where it stops.
        expect(held[0]?.at).toBeGreaterThanOrEqual(stopAt);
        expect(held[0]?.at).toBeLessThanOrEqual(stopAt + DWELL_MS + step);
      }
    });

    it("a very slow drift, under a fifth of the label's size over the dwell (0.3 sizes a second), still counts as held", () => {
      const decider = createScanDecider();
      const taken = readings(decider, 0, 2000, (t) => [
        at(A, { x: 150 + (0.3 * 60 * t) / 1000, y: 389.5 }),
      ]);
      expect(taken).toHaveLength(1);
    });
  });

  it("a held label on a phone that reads every 500 ms is taken within about 1.5 s", () => {
    const decider = createScanDecider();
    const taken = readings(decider, 0, 6000, () => [at(A)], 500);
    expect(keysOf(taken)).toEqual(["AAAAAA"]);
    // Two readings spanning 500 ms are a dwell: the second reading takes it.
    expect(taken[0]?.at).toBe(500);
    expect(taken[0]?.at).toBeLessThanOrEqual(1500);
  });

  it("a slightly moving hand on a phone that reads every 500 ms still takes, and a single reading never does", () => {
    const decider = createScanDecider();
    const taken = readings(
      decider,
      0,
      3000,
      (t) => [at(A, { x: 195 + (t / 500) * 2, y: 389.5 })],
      500,
    );
    expect(keysOf(taken)).toEqual(["AAAAAA"]);
    const once = createScanDecider();
    expect(once.reading(0, [at(A)], square)).toEqual([]);
  });

  it("starts the dwell again when the label jumps to a new place and when it is lost", () => {
    const decider = createScanDecider();
    // 375 ms still, a jump, 375 ms still: neither stretch is long enough on its own.
    const taken = readings(decider, 0, 750, (t) => [
      at(A, t < 500 ? { x: 150, y: 389.5 } : { x: 240, y: 389.5 }),
    ]);
    expect(taken).toEqual([]);
    const lost = createScanDecider();
    const none = readings(lost, 0, 1500, (t) =>
      t % 500 === 375 ? [] : [at(A)],
    );
    expect(none).toEqual([]);
  });

  it("does not count readings far apart as consecutive", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(A)], square);
    // The decoder stalled for ten seconds: this is one reading, not a dwell.
    expect(decider.reading(10_000, [at(A)], square)).toEqual([]);
  });
});

describe("a change of mode (S9b)", () => {
  it("starts the confirmation again", () => {
    const decider = createScanDecider();
    expect(readings(decider, 0, 375, () => [at(A)])).toEqual([]);
    decider.modeChanged(400);
    // Without the change the reading at 500 would take it.
    expect(readings(decider, 500, 875, () => [at(A)])).toEqual([]);
    const taken = readings(decider, 1000, 2000, () => [at(A)]);
    expect(keysOf(taken)).toEqual(["AAAAAA"]);
    expect(taken[0]?.at).toBeGreaterThanOrEqual(500 + DWELL_MS);
  });
});

describe("the Type a code sheet (S5)", () => {
  it("does not read while it is open, and what is in view when it closes is not a new scan", () => {
    const decider = createScanDecider();
    // The person opens the sheet; a label (never in view before) is steady in the square meanwhile.
    decider.reading(0, [], square);
    decider.pause("typing", 100);
    expect(decider.paused()).toBe(true);
    expect(readings(decider, 125, 8000, () => [at(A)])).toEqual([]);
    decider.resume("typing", 8100);
    expect(decider.paused()).toBe(false);
    // Whatever is in view at the first reading after it closes is held, and stays held while in view.
    expect(readings(decider, 8125, 20_000, () => [at(A)])).toEqual([]);
  });

  it("takes a label that appears after the sheet has closed", () => {
    const decider = createScanDecider();
    decider.pause("typing", 0);
    decider.resume("typing", 5000);
    decider.reading(5125, [], square);
    expect(keysOf(readings(decider, 5250, 6500, () => [at(B)]))).toEqual([
      "BBBBBB",
    ]);
  });

  it("leaves a label that was in view before it opened held, then lets it count again once it has gone", () => {
    const decider = createScanDecider();
    readings(decider, 0, 500, () => [at(A)]);
    decider.finish("AAAAAA", 550, "ok");
    readings(decider, 625, 1000, () => [at(A)]);
    decider.pause("typing", 1050);
    decider.resume("typing", 9000);
    expect(readings(decider, 9125, 12_000, () => [at(A)])).toEqual([]);
    readings(decider, 12_125, 16_125, () => []);
    expect(keysOf(readings(decider, 16_250, 17_500, () => [at(A)]))).toEqual([
      "AAAAAA",
    ]);
  });

  it("keeps reading paused while two things hold it, and resumes when the last lets go", () => {
    const decider = createScanDecider();
    decider.pause("typing", 0);
    decider.pause("photo", 10);
    decider.resume("typing", 20);
    expect(decider.paused()).toBe(true);
    decider.resume("photo", 30);
    expect(decider.paused()).toBe(false);
  });

  it("holds reading while a typed code's request runs, then holds what is in view", () => {
    const decider = createScanDecider();
    readings(decider, 0, 250, () => [at(A)]);
    // The person types the code of the label that is in view.
    decider.begin("AAAAAA", 300);
    expect(decider.paused()).toBe(true);
    decider.finish("AAAAAA", 900, "ok");
    expect(readings(decider, 1000, 6000, () => [at(A)])).toEqual([]);
  });
});

describe("what is drawn", () => {
  it("shows every code of a reading, outside ones too, each with the role of its own last sighting", () => {
    const decider = createScanDecider();
    decider.reading(
      1000,
      [at(A), at(B, OUTSIDE), at(EAN, { x: 195, y: 330 })],
      square,
    );
    expect(decider.markers().map((m) => [m.key, m.role, m.candidate])).toEqual([
      ["AAAAAA", "found", true],
      ["BBBBBB", "outside", false],
      // A barcode beside a label is in the square but is not a candidate.
      [EAN, "square", false],
    ]);
  });

  it("keeps a code the reading missed for half a second, then drops it, when it was last seen outside the square", () => {
    const decider = createScanDecider();
    decider.reading(1000, [at(A, OUTSIDE)], square);
    decider.reading(1499, [], square);
    expect(decider.markers().map((m) => m.key)).toEqual(["AAAAAA"]);
    decider.reading(1500, [], square);
    expect(decider.markers()).toEqual([]);
  });

  it("keeps a code the reading missed for 1.5 s, drawn and counted, when it was last seen in the square", () => {
    const decider = createScanDecider();
    decider.reading(1000, [at(A)], square);
    readings(decider, 1125, 2375, () => []);
    decider.reading(2499, [], square);
    expect(decider.markers().map((m) => [m.key, m.role, m.current])).toEqual([
      ["AAAAAA", "found", false],
    ]);
    decider.reading(2500, [], square);
    expect(decider.markers()).toEqual([]);
  });

  it("ages the markers while nothing is read", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(A, OUTSIDE)], square);
    expect(decider.age(400)).toHaveLength(1);
    expect(decider.age(500)).toEqual([]);
    // A code last seen in the square is kept for the blocking time.
    decider.reading(1000, [at(A)], square);
    readings(decider, 1125, 2375, () => []);
    expect(decider.age(2400)).toHaveLength(1);
    expect(decider.age(2500)).toEqual([]);
  });

  it("keeps the list order of codes that stay, and moves a code to where it was just found", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(A), at(B, OUTSIDE)], square);
    decider.reading(
      100,
      [
        at(B, OUTSIDE),
        at(A, { x: 150, y: 389.5 }),
        at(EAN, { x: 300, y: 600 }),
      ],
      square,
    );
    expect(decider.markers().map((m) => m.key)).toEqual([
      "AAAAAA",
      "BBBBBB",
      EAN,
    ]);
    expect(decider.markers()[0]?.frame[0]?.x).toBe(120);
  });

  it("reads nothing in a box that has no size", () => {
    const decider = createScanDecider();
    const none = { left: 0, top: 0, width: 0, height: 0 };
    const taken: Take[] = [];
    for (let t = 0; t <= 2000; t += 125) {
      taken.push(...decider.reading(t, [code(A, 0, 0, 0)], none));
    }
    expect(taken).toEqual([]);
    expect(decider.markers()).toEqual([]);
  });

  it("forgets what was in view when the camera stops", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(A)], square);
    decider.clearView(1000);
    expect(decider.markers()).toEqual([]);
    expect(decider.tap(10, "AAAAAA")).toEqual([]);
  });
});

describe("the next label on a row is taken by itself (F1)", () => {
  // A is in the square and B is in view beside it, outside the square, while A is taken.
  const LEFT = { x: 195 - 150, y: 389.5 };
  const slide = (t: number, from: number) =>
    Math.min(150, Math.max(0, (t - from) / 4));
  const scene = (from: number) => (t: number) => [
    at(A, { x: 195 - slide(t, from), y: 389.5 }),
    at(B, { x: 195 + 150 - slide(t, from), y: 389.5 }),
  ];

  it.each([
    100, 1500, 10_000,
  ])("a label that was in view, outside the square, while another was taken (a request of %i ms) is taken after the dwell once it is in the square", (requestMs) => {
    const decider = createScanDecider();
    const first = readings(decider, 0, 1000, scene(Number.POSITIVE_INFINITY));
    expect(keysOf(first)).toEqual(["AAAAAA"]);
    const done = first[0]?.at ?? 0;
    // Nothing is read while the request runs; the phone slides to B at the end of it.
    decider.finish("AAAAAA", done + requestMs, "ok");
    const from = done + requestMs + 1000;
    const taken = readings(
      decider,
      done + requestMs + 125,
      from + 5000,
      scene(from),
    );
    expect(keysOf(taken)).toEqual(["BBBBBB"]);
    // And only once B is the one in the square, not while it is still on its way.
    expect(taken[0]?.at).toBeGreaterThan(from + 500);
  });

  it("the code being taken is held; a code in view outside the square is not", () => {
    const decider = createScanDecider();
    const first = readings(decider, 0, 600, () => [at(A), at(B, LEFT)]);
    expect(keysOf(first)).toEqual(["AAAAAA"]);
    decider.finish("AAAAAA", 700, "ok");
    // A stays: held. B (outside) moves into the square after A has left the picture: taken.
    const after = readings(decider, 825, 3000, (t) => [
      at(B, t < 1500 ? LEFT : MIDDLE),
    ]);
    expect(keysOf(after)).toEqual(["BBBBBB"]);
  });

  it("a label outside the square while a sheet was open is taken once it is brought into the square", () => {
    const decider = createScanDecider();
    readings(decider, 0, 500, () => [at(A), at(B, LEFT)]);
    decider.pause("sheet", 700);
    decider.finish("AAAAAA", 700, "ok");
    decider.resume("sheet", 5000);
    // The first reading after the sheet closed: A held in the square, B outside.
    decider.reading(5125, [at(A), at(B, LEFT)], square);
    const taken = readings(decider, 5250, 9000, (t) => [
      at(B, t < 6000 ? LEFT : MIDDLE),
    ]);
    expect(keysOf(taken)).toEqual(["BBBBBB"]);
  });
});

describe("a taken label that cannot be read for a while is not taken again (F2)", () => {
  /** The takes of one label that is unreadable from 2000 ms for `unreadable` ms after its take, readings every `period` ms from `phase`. */
  function takesWith(
    period: number,
    phase: number,
    unreadable: number,
  ): number[] {
    const decider = createScanDecider();
    const times: number[] = [];
    let finishAt = Number.POSITIVE_INFINITY;
    for (let t = phase; t < 2000 + unreadable + 5000; t += period) {
      if (finishAt <= t) {
        decider.finish("AAAAAA", finishAt, "ok");
        finishAt = Number.POSITIVE_INFINITY;
      }
      const glare = times.length > 0 && t >= 2000 && t < 2000 + unreadable;
      for (const _ of decider.reading(t, glare ? [] : [at(A)], square)) {
        times.push(t);
        finishAt = t + 100;
      }
    }
    return times;
  }

  const PERIODS = [125, 250, 400, 500];
  const phases = (period: number) =>
    Array.from({ length: Math.ceil(period / 20) }, (_, i) => i * 20);

  it.each(
    PERIODS,
  )("at a reading every %i ms: unreadable for up to 2.5 s, then readable in the same place: one take", (period) => {
    for (const phase of phases(period)) {
      for (let unreadable = 0; unreadable <= 2500; unreadable += 50) {
        expect(
          takesWith(period, phase, unreadable),
          `period ${period}, phase ${phase}, unreadable ${unreadable}`,
        ).toHaveLength(1);
      }
    }
  });

  it.each(
    PERIODS,
  )("at a reading every %i ms: out of the picture for 4 s or more, then back: taken again after the dwell", (period) => {
    for (const phase of phases(period)) {
      for (const away of [4000, 4500, 6000]) {
        const times = takesWith(period, phase, away);
        expect(
          times,
          `period ${period}, phase ${phase}, away ${away}`,
        ).toHaveLength(2);
        // After the dwell: not at the first reading that shows it again.
        expect((times[1] as number) - (2000 + away)).toBeGreaterThanOrEqual(
          DWELL_MS - period,
        );
      }
    }
  });

  it("the window is shorter than the time the captions ask for, and longer than the 2.5 s of glare plus a slow reading each side", () => {
    expect(REPEAT_WINDOW_MS).toBeLessThan(AWAY_SECONDS * 1000);
    expect(REPEAT_WINDOW_MS).toBeGreaterThanOrEqual(2500 + 2 * 500);
  });

  it("a label held still and unreadable for 2.5 s is not taken by a tap's absence either: the tap still takes at once", () => {
    const decider = createScanDecider();
    readings(decider, 0, 500, () => [at(A)]);
    decider.finish("AAAAAA", 600, "ok");
    readings(decider, 625, 5000, (t) => (t < 1000 || t > 3500 ? [at(A)] : []));
    expect(decider.tap(5000, "AAAAAA")).toHaveLength(1);
  });
});

describe("a take of a code already being taken is refused (F6)", () => {
  it("a typed code or a choice from a photo is refused while a request for the same code runs, and accepted for another", () => {
    const decider = createScanDecider();
    expect(decider.begin("AAAAAA", 0)).toBe(true);
    expect(decider.begin("AAAAAA", 100)).toBe(false);
    expect(decider.begin("BBBBBB", 100)).toBe(true);
    decider.finish("AAAAAA", 200, "ok");
    // Another request for B still runs; A may be asked for again (a tap rule, not this one, makes it wait).
    expect(decider.paused()).toBe(true);
    expect(decider.begin("AAAAAA", 300)).toBe(true);
  });

  it("a code the scan started is refused for a typed code, and a tap is ignored too", () => {
    const decider = createScanDecider();
    const first = readings(decider, 0, 600, () => [at(A)]);
    expect(keysOf(first)).toEqual(["AAAAAA"]);
    expect(decider.begin("AAAAAA", 700)).toBe(false);
    expect(decider.tap(700, "AAAAAA")).toEqual([]);
  });

  it("a code a tap started is refused for a typed code", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(EAN, OUTSIDE)], square);
    expect(decider.tap(10, EAN)).toHaveLength(1);
    expect(decider.begin(EAN, 50)).toBe(false);
  });

  it("a request that was refused does not stay running: the code is free again once the first finishes", () => {
    const decider = createScanDecider();
    expect(decider.begin("AAAAAA", 0)).toBe(true);
    expect(decider.begin("AAAAAA", 10)).toBe(false);
    decider.finish("AAAAAA", 20, "ok");
    expect(decider.paused()).toBe(false);
  });
});

describe("the page comes back (F7)", () => {
  const scene = () => [at(A)];

  it.each([
    1000, 2000, 5000, 60_000,
  ])("hidden for %i ms with the label still in the square: nothing is taken by itself on return", (hidden) => {
    const decider = createScanDecider();
    const first = readings(decider, 0, 1000, scene);
    expect(keysOf(first)).toEqual(["AAAAAA"]);
    decider.finish("AAAAAA", 600, "ok");
    // The tab is hidden: the camera stops. It comes back: the view is treated as already seen.
    decider.clearView(1000);
    decider.viewReturned();
    expect(
      readings(decider, 1000 + hidden, 1000 + hidden + 8000, scene),
    ).toEqual([]);
  });

  it("a tap still takes on return", () => {
    const decider = createScanDecider();
    readings(decider, 0, 1000, scene);
    decider.finish("AAAAAA", 600, "ok");
    decider.clearView(1000);
    decider.viewReturned();
    decider.reading(10_000, scene(), square);
    expect(decider.tap(10_010, "AAAAAA")).toHaveLength(1);
  });

  it("a label that comes into the square more than BLOCK_MS after the first reading back is taken as usual", () => {
    const decider = createScanDecider();
    decider.clearView(1000);
    decider.viewReturned();
    decider.reading(0, [], square);
    // It first appears 2 s after the first reading back: the dwell, then the take.
    expect(
      keysOf(
        readings(decider, 125, 2000 + 500, (t) => (t < 2000 ? [] : scene())),
      ),
    ).toEqual(["AAAAAA"]);
  });

  it("a label that comes into the square within BLOCK_MS of the first reading back is held, not taken by itself", () => {
    const decider = createScanDecider();
    decider.clearView(1000);
    decider.viewReturned();
    decider.reading(0, [], square);
    expect(readings(decider, 125, 6000, scene)).toEqual([]);
    expect(decider.tap(6010, "AAAAAA")).toHaveLength(1);
  });

  it("without the return, the same label is taken again (the case this guards)", () => {
    const decider = createScanDecider();
    readings(decider, 0, 1000, scene);
    decider.finish("AAAAAA", 600, "ok");
    decider.clearView(1000);
    expect(keysOf(readings(decider, 6000, 12_000, scene))).toEqual(["AAAAAA"]);
  });
});

describe("what the caption says about a label that is held (V1)", () => {
  const HELD =
    "Label BBBBBB counts as already seen, so it is not taken by itself. To take it, tap it, or take it out of the picture for 4 seconds and bring it back.";
  const captionNow = (decider: ScanDecider) => captionFor(decider.markers());

  it("a label that was in the square when the page came back says it is not taken by itself, and what to do", () => {
    const decider = createScanDecider();
    decider.clearView(0);
    decider.viewReturned();
    decider.reading(1000, [], square);
    decider.reading(1250, [at(B)], square);
    expect(decider.markers().map((m) => [m.key, m.role, m.held])).toEqual([
      ["BBBBBB", "found", true],
    ]);
    expect(captionNow(decider)).toBe(HELD);
  });

  it("a label that was in the square when a sheet closed says the same", () => {
    const decider = createScanDecider();
    decider.pause("typing", 0);
    decider.resume("typing", 1000);
    decider.reading(1250, [at(B)], square);
    expect(captionNow(decider)).toBe(HELD);
  });

  it("a label that is only being waited for says Found, and one that has been away for the window and returns does too", () => {
    const decider = createScanDecider();
    decider.reading(0, [at(B)], square);
    expect(decider.markers()[0]?.held).toBe(false);
    expect(captionNow(decider)).toBe("Found label BBBBBB.");
    const back = createScanDecider();
    back.clearView(0);
    back.viewReturned();
    readings(back, 1000, 2000, () => [at(B)]);
    expect(captionNow(back)).toBe(HELD);
    // Out of the picture for the window, then back: a new sighting.
    back.reading(2125, [], square);
    back.reading(2125 + REPEAT_WINDOW_MS + 500, [at(B)], square);
    expect(back.markers()[0]?.held).toBe(false);
    expect(captionNow(back)).toBe("Found label BBBBBB.");
  });

  it("a label that was looked up and is held says what happened to it, not that it counts as already seen", () => {
    const decider = createScanDecider();
    readings(decider, 0, 1000, () => [at(B)]);
    decider.finish("BBBBBB", 700, "ok");
    decider.reading(1125, [at(B)], square);
    expect(captionNow(decider)).toContain("Label BBBBBB was looked up.");
  });
});

describe("a taken label that stays in view is held through a pause (N1)", () => {
  const LEFT = { x: 195 - 150, y: 389.5 };
  const RIGHT = { x: 195 + 150, y: 389.5 };

  /** A is taken in the square, and the request is over at once. Returns when. */
  function takeA(decider: ScanDecider): number {
    const first = readings(decider, 0, 1000, () => [at(A), at(B, LEFT)]);
    expect(keysOf(first)).toEqual(["AAAAAA"]);
    const done = (first[0]?.at ?? 0) + 100;
    decider.finish("AAAAAA", done, "ok");
    return done;
  }

  it.each([
    4000, 6000, 10_000,
  ])("A is taken and stays on the screen outside the square; B is taken and its request runs %i ms; A moved back into the square is not taken again", (requestMs) => {
    const decider = createScanDecider();
    const done = takeA(decider);
    // The phone moves to B: A slides out to the right, B into the square. Both stay on the screen.
    const taken = readings(decider, done + 125, done + 3000, (t) => {
      const slide = Math.min(150, Math.max(0, (t - done - 125) / 4));
      return [
        at(A, { x: 195 + slide, y: 389.5 }),
        at(B, { x: 45 + slide, y: 389.5 }),
      ];
    });
    expect(keysOf(taken)).toEqual(["BBBBBB"]);
    const startedAt = taken[0]?.at ?? 0;
    decider.finish("BBBBBB", startedAt + requestMs, "ok");
    // Back to A: it slides into the square, B out to the left.
    const back = startedAt + requestMs + 125;
    const again = readings(decider, back, back + 10_000, (t) => {
      const slide = Math.min(150, Math.max(0, (t - back) / 4));
      return [
        at(A, { x: 345 - slide, y: 389.5 }),
        at(B, { x: 195 - slide, y: 389.5 }),
      ];
    });
    expect(keysOf(again)).toEqual([]);
  });

  it.each([
    125, 250, 400, 500, 1000,
  ])("at a reading every %i ms: A taken, B taken with a request of 5 s, A moved back: one take of A", (period) => {
    const decider = createScanDecider();
    const first = readings(
      decider,
      0,
      2000,
      () => [at(A), at(B, LEFT)],
      period,
    );
    expect(keysOf(first)).toEqual(["AAAAAA"]);
    const done = (first[0]?.at ?? 0) + 100;
    decider.finish("AAAAAA", done, "ok");
    const moved = readings(
      decider,
      done + period,
      done + 6000,
      (t) => {
        const slide = Math.min(150, Math.max(0, (t - done) / 4));
        return [
          at(A, { x: 195 + slide, y: 389.5 }),
          at(B, { x: 45 + slide, y: 389.5 }),
        ];
      },
      period,
    );
    expect(keysOf(moved)).toEqual(["BBBBBB"]);
    const startedAt = moved[0]?.at ?? 0;
    decider.finish("BBBBBB", startedAt + 5000, "ok");
    const back = startedAt + 5000 + period;
    const again = readings(
      decider,
      back,
      back + 10_000,
      (t) => {
        const slide = Math.min(150, Math.max(0, (t - back) / 4));
        return [
          at(A, { x: 345 - slide, y: 389.5 }),
          at(B, { x: 195 - slide, y: 389.5 }),
        ];
      },
      period,
    );
    expect(keysOf(again)).toEqual([]);
  });

  it.each([
    4000, 6000, 60_000,
  ])("the Type a code sheet open %i ms while A stays on the screen outside the square: A moved back is not taken again", (sheetMs) => {
    const decider = createScanDecider();
    const done = takeA(decider);
    expect(
      keysOf(readings(decider, done + 125, done + 1500, () => [at(A, RIGHT)])),
    ).toEqual([]);
    decider.pause("typing", done + 1600);
    const closed = done + 1600 + sheetMs;
    decider.resume("typing", closed);
    const again = readings(decider, closed + 125, closed + 9000, (t) => [
      at(A, t < closed + 1000 ? RIGHT : MIDDLE),
    ]);
    expect(keysOf(again)).toEqual([]);
  });

  it.each([
    2000, 5000, 60_000,
  ])("the tab hidden %i ms while A stays on the screen outside the square: A moved back is not taken again", (hiddenMs) => {
    const decider = createScanDecider();
    const done = takeA(decider);
    readings(decider, done + 125, done + 1500, () => [at(A, RIGHT)]);
    decider.clearView(done + 1600);
    decider.viewReturned();
    const back = done + 1600 + hiddenMs;
    const again = readings(decider, back, back + 9000, (t) => [
      at(A, t < back + 1000 ? RIGHT : MIDDLE),
    ]);
    expect(keysOf(again)).toEqual([]);
  });

  it("a label that was never taken and is in view outside the square when a request, a sheet or a hide ends is taken once it is in the square", () => {
    for (const how of ["request", "sheet", "hide"] as const) {
      const decider = createScanDecider();
      readings(decider, 0, 500, () => [at(B, LEFT)]);
      if (how === "request") {
        decider.begin("AAAAAA", 600);
        decider.finish("AAAAAA", 6000, "ok");
      } else if (how === "sheet") {
        decider.pause("sheet", 600);
        decider.resume("sheet", 6000);
      } else {
        decider.clearView(600);
        decider.viewReturned();
      }
      // After a hide the first reading back is at 6125, and what comes into the square within BLOCK_MS of it is
      // held; B moves in after that.
      const movesIn = how === "hide" ? 6125 + BLOCK_MS + 125 : 7000;
      const taken = readings(decider, 6125, 9500, (t) => [
        at(B, t < movesIn ? LEFT : MIDDLE),
      ]);
      expect(keysOf(taken), how).toEqual(["BBBBBB"]);
    }
  });

  it("a taken label that really left the picture during the pause is taken again once it has been away for the window after it", () => {
    const decider = createScanDecider();
    const done = takeA(decider);
    readings(decider, done + 125, done + 1500, () => [at(A, RIGHT)]);
    decider.pause("typing", done + 1600);
    decider.resume("typing", done + 11_600);
    // A is not in the picture when reading resumes, and stays away for the window and more.
    const away = readings(
      decider,
      done + 11_725,
      done + 11_725 + REPEAT_WINDOW_MS + 500,
      () => [],
    );
    expect(away).toEqual([]);
    const returned = done + 11_725 + REPEAT_WINDOW_MS + 625;
    const taken = readings(decider, returned, returned + 2000, () => [at(A)]);
    expect(keysOf(taken)).toEqual(["AAAAAA"]);
  });
});

describe("what is carried across a pause does not depend on the reading period (R1)", () => {
  const LEFT = { x: 195 - 150, y: 389.5 };
  const RIGHT = { x: 195 + 150, y: 389.5 };
  const PERIODS = [125, 250, 500, 600, 750, 1000];
  /** Where in the gap between two readings the pause begins, as a share of the period; 1.3 is after the next reading was due (it ran late and is delivered during the pause). */
  const PHASES = [0, 0.3, 0.6, 0.99, 1.3];
  const PAUSES = [
    ["sheet", 2000],
    ["sheet", 5000],
    ["sheet", 60_000],
    ["hidden page", 2000],
    ["hidden page", 5000],
    ["hidden page", 60_000],
  ] as const;

  /**
   * A is taken in the square (B is on the screen at the left, never taken), A
   * moves out of the square to the right and stays on the screen, readings
   * every `period` ms. Returns the time of the last reading.
   */
  function setUp(decider: ScanDecider, period: number): number {
    const first = readings(
      decider,
      0,
      3 * period + 1000,
      () => [at(A), at(B, LEFT)],
      period,
    );
    expect(keysOf(first)).toEqual(["AAAAAA"]);
    const startedAt = first[0]?.at ?? 0;
    decider.finish("AAAAAA", startedAt + 100, "ok");
    let last = startedAt + period;
    readings(
      decider,
      last,
      last + 4 * period,
      () => [at(A, RIGHT), at(B, LEFT)],
      period,
    );
    last += 4 * period;
    return last;
  }

  /** The pause, begun `phase` of a period after the last reading `last`, lasting `ms`. Returns when reading resumes. */
  function pauseFor(
    decider: ScanDecider,
    kind: (typeof PAUSES)[number][0],
    ms: number,
    last: number,
    period: number,
    phase: number,
  ): number {
    const begins = Math.round(last + phase * period);
    if (phase > 1) {
      // The reading that was due ran late: it was grabbed before the pause and is delivered during it.
      decider.reading(last + period, [at(A, RIGHT), at(B, LEFT)], square);
    }
    if (kind === "sheet") decider.pause("typing", begins);
    else decider.clearView(begins);
    const ends = begins + ms;
    if (kind === "sheet") decider.resume("typing", ends);
    else decider.viewReturned();
    return ends;
  }

  describe.each(PERIODS)("a reading every %i ms", (period) => {
    it.each(
      PAUSES.flatMap(([kind, ms]) =>
        PHASES.map((phase) => [kind, ms, phase] as const),
      ),
    )("the taken label stays on the screen through a %s of %i ms begun at %f of a period and is moved back: it is not taken again", (kind, ms, phase) => {
      const decider = createScanDecider();
      const last = setUp(decider, period);
      const ends = pauseFor(decider, kind, ms, last, period, phase);
      const again = readings(
        decider,
        ends + Math.round(period / 2),
        ends + 10_000,
        (t) => [at(A, t < ends + 1500 ? RIGHT : MIDDLE), at(B, LEFT)],
        period,
      );
      expect(keysOf(again)).toEqual([]);
    });

    it("the tab hidden while the sheet is open, the sheet closed while hidden, and the page back a minute later: the taken label is not taken again", () => {
      const decider = createScanDecider();
      const last = setUp(decider, period);
      const opened = last + Math.round(period / 2);
      decider.pause("typing", opened);
      decider.clearView(opened + 6000);
      decider.resume("typing", opened + 8000);
      const back = opened + 60_000;
      decider.viewReturned();
      const again = readings(
        decider,
        back,
        back + 10_000,
        (t) => [at(A, t < back + 1500 ? RIGHT : MIDDLE), at(B, LEFT)],
        period,
      );
      expect(keysOf(again)).toEqual([]);
    });

    it.each(
      PAUSES.flatMap(([kind, ms]) =>
        PHASES.map((phase) => [kind, ms, phase] as const),
      ),
    )("a label that was only on the screen (never taken) is taken once it is moved into the square after a %s of %i ms begun at %f of a period", (kind, ms, phase) => {
      const decider = createScanDecider();
      const last = setUp(decider, period);
      const ends = pauseFor(decider, kind, ms, last, period, phase);
      const firstBack = ends + Math.round(period / 2);
      // After a hide, what comes into the square within BLOCK_MS of the first reading back is held.
      const movesIn =
        kind === "hidden page" ? firstBack + BLOCK_MS + 1 : ends + 1500;
      const taken = readings(
        decider,
        firstBack,
        ends + 10_000,
        (t) => [at(A, RIGHT), at(B, t < movesIn ? LEFT : MIDDLE)],
        period,
      );
      expect(keysOf(taken)).toEqual(["BBBBBB"]);
    });
  });
});

describe("the page comes back and the first pictures cannot be read (V1)", () => {
  const RIGHT = { x: 195 + 150, y: 389.5 };
  const PERIODS = [125, 250, 500, 750, 1000];
  const HIDDEN = [2000, 5000, 60_000];
  const BLANKS = [0, 1, 2];
  const CASES = PERIODS.flatMap((period) =>
    HIDDEN.flatMap((hiddenMs) =>
      BLANKS.map((blanks) => [period, hiddenMs, blanks] as const),
    ),
  );

  /**
   * Readings every `period` ms of the scene `before`, with the answer to a take 100 ms later; the tab is hidden half
   * a period after the last of them for `hiddenMs`; then readings every `period` ms from the return, the first
   * `blanks` of them unreadable (no codes), then `after` (the time since the first reading back in, the codes).
   */
  function comeBack(
    period: number,
    hiddenMs: number,
    blanks: number,
    before: (t: number) => ScanCode[],
    after: (since: number) => ScanCode[],
    until = 10_000,
  ) {
    const decider = createScanDecider();
    const early: Taken[] = [];
    let finishAt = Number.POSITIVE_INFINITY;
    const beforeEnd = 1500 + 4 * period;
    for (let t = 0; t <= beforeEnd; t += period) {
      if (finishAt <= t) {
        decider.finish("AAAAAA", finishAt, "ok");
        finishAt = Number.POSITIVE_INFINITY;
      }
      for (const take of decider.reading(t, before(t), square)) {
        early.push({ at: t, take });
        finishAt = t + 100;
      }
    }
    if (finishAt < Number.POSITIVE_INFINITY) {
      decider.finish("AAAAAA", finishAt, "ok");
    }
    decider.clearView(beforeEnd + Math.round(period / 2));
    decider.viewReturned();
    const first = beforeEnd + Math.round(period / 2) + hiddenMs;
    const late: Taken[] = [];
    for (let i = 0; first + i * period <= first + until; i += 1) {
      const time = first + i * period;
      const codes = i < blanks ? [] : after(time - first);
      for (const take of decider.reading(time, codes, square)) {
        late.push({ at: time, take });
      }
    }
    return { decider, early, late, first };
  }

  const inSquare = () => [at(A)];
  const thenOutside = (t: number) => (t < 1500 ? [at(A)] : [at(A, RIGHT)]);

  it.each(
    CASES,
  )("at a reading every %i ms, hidden %i ms, %i unreadable pictures after the return: a taken label still in the square is not taken again", (period, hiddenMs, blanks) => {
    const { early, late } = comeBack(period, hiddenMs, blanks, inSquare, () => [
      at(A),
    ]);
    expect(keysOf(early)).toEqual(["AAAAAA"]);
    expect(keysOf(late)).toEqual([]);
  });

  it.each(
    CASES,
  )("at a reading every %i ms, hidden %i ms, %i unreadable pictures: a taken label kept on the screen outside the square and then moved in is not taken again", (period, hiddenMs, blanks) => {
    for (const movesIn of [0, 1000, 3000]) {
      const { early, late } = comeBack(
        period,
        hiddenMs,
        blanks,
        thenOutside,
        (since) => [at(A, since < movesIn ? RIGHT : MIDDLE)],
      );
      expect(keysOf(early), `moved in at ${movesIn}`).toEqual(["AAAAAA"]);
      expect(keysOf(late), `moved in at ${movesIn}`).toEqual([]);
    }
  });

  it.each(
    CASES,
  )("at a reading every %i ms, hidden %i ms, %i unreadable pictures: a taken label that left the picture counts as away from the first reading back, whether or not that shows it", (period, hiddenMs, blanks) => {
    // Away for 2 s after the return, then back in the square: held, not taken (the window runs from the return).
    const short = comeBack(period, hiddenMs, blanks, inSquare, (since) =>
      since < 2000 ? [] : [at(A)],
    );
    expect(keysOf(short.late)).toEqual([]);
    // Away for the window and more after the return: taken again.
    const long = comeBack(period, hiddenMs, blanks, inSquare, (since) =>
      since < REPEAT_WINDOW_MS + 500 ? [] : [at(A)],
    );
    expect(keysOf(long.late)).toEqual(["AAAAAA"]);
    expect((long.late[0]?.at ?? 0) - long.first).toBeGreaterThanOrEqual(
      REPEAT_WINDOW_MS,
    );
  });

  it.each(
    CASES.filter(([period, , blanks]) => period * blanks <= BLOCK_MS),
  )("at a reading every %i ms, hidden %i ms, %i unreadable pictures: a label never taken that sits in the square at the return is not taken by itself", (period, hiddenMs, blanks) => {
    const { late } = comeBack(
      period,
      hiddenMs,
      blanks,
      () => [],
      () => [at(B)],
    );
    expect(late).toEqual([]);
  });

  it("a reading every second with two unreadable pictures: the first readable picture is 2 s in, so what it shows counts as new (the known limit)", () => {
    const { late } = comeBack(
      1000,
      5000,
      2,
      () => [],
      () => [at(B)],
    );
    expect(keysOf(late)).toEqual(["BBBBBB"]);
  });

  it.each(
    CASES,
  )("at a reading every %i ms, hidden %i ms, %i unreadable pictures: a label that first appears 2 s after the first reading back is taken after the dwell", (period, hiddenMs, blanks) => {
    const { late, first } = comeBack(
      period,
      hiddenMs,
      blanks,
      () => [],
      (since) => (since >= 2000 ? [at(B)] : []),
    );
    expect(late.map((entry) => [entry.take.key, entry.take.via])).toEqual([
      ["BBBBBB", "scan"],
    ]);
    const appeared = Math.ceil(2000 / period) * period;
    // At least the dwell, and two readings, after the first picture that shows it.
    expect((late[0]?.at ?? 0) - first).toBeGreaterThanOrEqual(
      appeared + Math.max(DWELL_MS, (DWELL_READINGS - 1) * period),
    );
  });

  it.each(
    CASES,
  )("at a reading every %i ms, hidden %i ms, %i unreadable pictures: a tap takes, a held label included", (period, hiddenMs, blanks) => {
    const same = comeBack(period, hiddenMs, blanks, inSquare, () => [at(A)]);
    expect(same.decider.tap(same.first + 10_000 + 10, "AAAAAA")).toHaveLength(
      1,
    );
    const fresh = comeBack(
      period,
      hiddenMs,
      blanks,
      () => [],
      () => [at(B)],
      2000,
    );
    const taps = fresh.decider.tap(fresh.first + 2000 + 10, "BBBBBB");
    // The last reading ran at the end of the loop; a tap takes the code of the latest reading.
    expect(taps.map((take) => [take.key, take.via])).toEqual([
      ["BBBBBB", "tap"],
    ]);
  });

  it("a label brought into the square within BLOCK_MS of the first reading back is held and needs a tap, or to be taken out of the picture and brought back", () => {
    const { decider, late, first } = comeBack(
      250,
      5000,
      0,
      () => [],
      (since) => (since >= 750 ? [at(B)] : []),
      3000,
    );
    expect(late).toEqual([]);
    expect(decider.tap(first + 3010, "BBBBBB")).toHaveLength(1);
    // The other way: out of the picture for the window, then back.
    const again = comeBack(
      250,
      5000,
      0,
      () => [],
      (since) =>
        since >= 750 && since < 1500
          ? [at(B)]
          : since >= 1500 + REPEAT_WINDOW_MS + 500
            ? [at(B)]
            : [],
      12_000,
    );
    expect(keysOf(again.late)).toEqual(["BBBBBB"]);
  });
});

describe("a label taken by a tap from outside the square, the page hidden or a sheet open while that request runs (N1 of the last check)", () => {
  const OUT = { x: 195 + 150, y: 389.5 };
  const PERIODS = [125, 500, 1000];
  const REQUESTS = [400, 1500, 5000];
  const PAUSES = [2000, 5000, 60_000];
  const BLANKS = [0, 1];
  const CASES = PERIODS.flatMap((period) =>
    REQUESTS.flatMap((request) =>
      PAUSES.flatMap((pause) =>
        BLANKS.map((blanks) => [period, request, pause, blanks] as const),
      ),
    ),
  );

  /**
   * A label A is read outside the square every `period` ms and tapped (a take of `request` ms). `dh` ms after the tap
   * the page is hidden (or a sheet opens) for `pause` ms; the request finishes when its time comes, hidden or not.
   * After the return A stays outside until 3 s after it, then is moved into the square (more than BLOCK_MS after the
   * first reading back). The takes after the tap are returned.
   */
  function run(
    kind: "hide" | "sheet",
    period: number,
    request: number,
    pause: number,
    blanks: number,
    dh: number,
  ) {
    const decider = createScanDecider();
    const outside = () => [at(A, OUT)];
    let time = 0;
    for (; time < 2000; time += period)
      decider.reading(time, outside(), square);
    const tapAt = time - period + 10;
    const taps = decider.tap(tapAt, "AAAAAA");
    const t0 = tapAt + dh;
    const t1 = t0 + pause;
    const finishAt = tapAt + request;
    const inAt = t1 + 3000;
    const taken: Taken[] = [];
    const events: [number, () => void][] = [
      [
        t0,
        () => {
          if (kind === "hide") decider.clearView(t0);
          else decider.pause("sheet", t0);
        },
      ],
      [finishAt, () => decider.finish("AAAAAA", finishAt, "ok")],
      [
        t1,
        () => {
          if (kind === "hide") decider.viewReturned();
          else decider.resume("sheet", t1);
        },
      ],
    ];
    events.sort((a, b) => a[0] - b[0]);
    for (const [, event] of events) event();
    // Readings every `period` ms from the return, the first `blanks` of them unreadable.
    const first = t1 + 175;
    const last = inAt + 6000;
    let lastReading = first;
    for (let i = 0; first + i * period <= last; i += 1) {
      const t = first + i * period;
      lastReading = t;
      const codes = i < blanks ? [] : [at(A, t >= inAt ? MIDDLE : OUT)];
      for (const take of decider.reading(t, codes, square)) {
        taken.push({ at: t, take });
      }
    }
    return { decider, taps, taken, lastReading };
  }

  it.each(
    CASES,
  )("at a reading every %i ms, a request of %i ms, hidden %i ms, %i unreadable pictures: the label is not taken a second time when it is read in the square", (period, request, pause, blanks) => {
    for (const dh of [50, 200, Math.round(request / 2), request - 50]) {
      const { taps, taken } = run("hide", period, request, pause, blanks, dh);
      expect(
        taps.map((take) => take.via),
        `hidden ${dh} after the tap`,
      ).toEqual(["tap"]);
      expect(keysOf(taken), `hidden ${dh} after the tap`).toEqual([]);
    }
  });

  it.each(
    CASES,
  )("at a reading every %i ms, a request of %i ms, a sheet open %i ms: the same (already so)", (period, request, pause, blanks) => {
    for (const dh of [50, 200, Math.round(request / 2), request - 50]) {
      const { taps, taken } = run("sheet", period, request, pause, blanks, dh);
      expect(taps).toHaveLength(1);
      expect(keysOf(taken), `sheet ${dh} after the tap`).toEqual([]);
    }
  });

  it("a tap after the return still takes", () => {
    for (const period of PERIODS) {
      const { decider, lastReading } = run("hide", period, 1500, 5000, 0, 200);
      expect(
        decider.tap(lastReading + 10, "AAAAAA").map((take) => take.via),
      ).toEqual(["tap"]);
    }
  });
});
