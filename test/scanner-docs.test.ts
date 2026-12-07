import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BLOCK_MAX_MS,
  BLOCK_MS,
  BLOCK_READINGS,
  createScanDecider,
  DWELL_MS,
  DWELL_READINGS,
  MAX_READING_GAP_MS,
  STEADY_FLOOR_PX,
  STEADY_SHARE,
  TAP_AFTER_TAKE_MS,
  TAP_MAX_AGE_MS,
} from "@/components/scan/decide";
import {
  LIVE_PIXELS,
  liveCrop,
  SQUARE_EDGE,
  scanSquare,
} from "@/components/scan/geometry";
import {
  AWAY_SECONDS,
  captionFor,
  MARKER_TTL_MS,
  type ScanCode,
  TARGET_MIN,
} from "@/components/scan/markers";
import { MIN_CYCLE_MS, REST_SHARE } from "@/components/scan/pace";
import { nameLine } from "@/components/scan/photo-choice";
import { REPEAT_WINDOW_MS } from "@/components/scan/repeat-filter";
import { ANSWER_DEADLINE_MS, KEY_REUSE_MS } from "@/components/scan/take-keys";

/**
 * The scanner's numbers and words, held to the documents that state them. The
 * code is the source of the figures; a document that says another number, or
 * lacks one, fails here instead of misleading the next reader. (The README's
 * scanner sentences are held to the same figures by test/repo-docs.test.ts.)
 */

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

const spec = read("design/design-spec.md");
const screens = read("design/screens.md");
const architecture = read("docs/architecture.md");

/** The text from the line that matches `from` up to the line that matches `to`. */
function between(page: string, from: RegExp, to: RegExp): string {
  const start = page.search(from);
  expect(start, String(from)).toBeGreaterThanOrEqual(0);
  const rest = page.slice(start + 1);
  const end = rest.search(to);
  expect(end, String(to)).toBeGreaterThanOrEqual(0);
  return page.slice(start, start + 1 + end);
}

const recipe = between(spec, /^### 7\.32 /m, /^### 7\.33 /m);
const amendment = between(spec, /^24\. \*\*The scanner outlines/m, /^25\. /m);
const m4 = between(screens, /^### M4 Scan/m, /^### M5 /m);
const scanning = between(architecture, /^\*\*Scanning\.\*\*/m, /^\*\*[A-Z]/m);
const amendment45 = between(spec, /^45\. \*\*Put away:/m, /(?![\s\S])/);
const readmeText = read("README.md");

describe("the numbers of the scanner are the ones the documents state", () => {
  it("has the values this guard and the documents are written for", () => {
    expect(DWELL_MS).toBe(450);
    expect(DWELL_READINGS).toBe(2);
    expect(STEADY_SHARE).toBe(0.2);
    expect(STEADY_FLOOR_PX).toBe(4);
    expect(MAX_READING_GAP_MS).toBe(2000);
    expect(BLOCK_MS).toBe(1500);
    expect(BLOCK_READINGS).toBe(3);
    expect(BLOCK_MAX_MS).toBe(5000);
    expect(MARKER_TTL_MS).toBe(500);
    expect(TAP_AFTER_TAKE_MS).toBe(2000);
    expect(TAP_MAX_AGE_MS).toBe(1000);
    expect(REPEAT_WINDOW_MS).toBe(3750);
    expect(AWAY_SECONDS).toBe(4);
    expect(KEY_REUSE_MS).toBe(120_000);
    expect(ANSWER_DEADLINE_MS).toBe(20_000);
    expect(LIVE_PIXELS).toBe(921_600);
    expect(SQUARE_EDGE).toBe(200);
    expect(TARGET_MIN).toBe(44);
    expect(MIN_CYCLE_MS).toBe(125);
    expect(REST_SHARE).toBe(1 / 3);
  });

  it("states the dwell, the steadiness and the blocking time in the recipe's amendment and the architecture, and the dwell in the screen", () => {
    for (const page of [amendment, scanning]) {
      expect(page).toContain("450 ms");
      expect(page).toContain("two readings");
      expect(page).toContain("20%");
      expect(page).toContain("4 px");
      expect(page).toContain("1.5 s");
      expect(page).toContain("three readings");
      expect(page).toContain("5 s");
      expect(page).toContain("more than 2 s after the last");
    }
    expect(m4).toContain("450 ms");
    expect(m4).toContain("a fifth");
    expect(m4).toContain("1.5 s");
    expect(m4).toContain("three readings");
    // A marker stays half a second after its last reading.
    for (const page of [amendment, m4]) expect(page).toContain("half a second");
  });

  it("states the repeat window, the time out of the picture and the tap rules in all three", () => {
    for (const page of [amendment, m4, scanning]) {
      expect(page).toContain("3.75 s");
      expect(page).toContain("2 s");
      expect(page).toContain("two minutes");
      expect(page).toContain("Already looking that one up.");
      expect(page).not.toContain("Already taking that one.");
    }
    for (const page of [amendment, m4]) {
      expect(page).toContain(`${AWAY_SECONDS} seconds`);
    }
    expect(scanning).toContain(`${AWAY_SECONDS} s or more`);
    for (const page of [amendment, scanning]) {
      expect(page).toContain("20 s");
      expect(page).toContain("a second");
    }
  });

  it("states the frame limit, the square and the tap target", () => {
    for (const page of [amendment, scanning]) {
      expect(page).toContain("921,600");
    }
    for (const page of [recipe, m4, scanning]) {
      expect(page).toContain("200 px");
    }
    for (const page of [recipe, m4]) expect(page).toContain("44 × 44 px");
    expect(scanning).toContain("44 x 44 px");
    expect(amendment).toContain("125 ms");
    expect(amendment).toContain("a third");
    expect(scanning).toContain("a third");
  });

  it("says moving a label out of the square is not leaving the picture, and that a row is taken one after another", () => {
    for (const page of [amendment, m4, scanning]) {
      expect(page).toMatch(/out of the picture/);
      expect(page).toMatch(/stays on the screen|stays on the screen/);
    }
    for (const page of [amendment, m4, scanning]) {
      expect(page).toMatch(/one after another/);
    }
  });

  it("states what is held when a request starts, a sheet opens or the page comes back", () => {
    for (const page of [amendment, m4, scanning]) {
      expect(page).toMatch(/visible again/);
    }
    expect(amendment).toContain("not every code on the screen");
    expect(scanning).toContain("not every code on the screen");
  });

  it("states that a point inside a code's own outline is that code's", () => {
    for (const page of [recipe, amendment, m4, scanning]) {
      expect(page).toMatch(/inside a code's own (drawn )?outline/);
    }
  });

  it("states Take out's exact-identity rule and the one transaction", () => {
    for (const page of [amendment, m4, scanning]) {
      expect(page).toMatch(/exactly one item carries/);
    }
    expect(amendment).toContain("one database transaction");
    expect(scanning).toContain("one database transaction");
    expect(scanning).toContain("outcomeOfAnswerError");
    expect(scanning).toContain("viewReturned");
  });

  it("does not call the screen a centred square", () => {
    expect(amendment).not.toContain("a centred square");
    expect(m4).not.toContain("a centred square");
    for (const page of [amendment, m4]) {
      expect(page).toMatch(
        /part of the (camera )?picture that (the screen shows|is on the screen)/,
      );
      expect(page).toContain("corner brackets");
    }
  });
});

// --- F2: the documented thresholds are the measured ones --------------------------------

const view = { width: 390, height: 779 };
const crop = liveCrop({ width: 1080, height: 1920 }, view);
const square = scanSquare(view);
const LABEL = "HTTPS://BINDEX.EXAMPLE.COM/I/AAAAAA";

function label(): ScanCode {
  if (!crop) throw new Error("no crop");
  const points = [
    { x: 165, y: 359.5 },
    { x: 225, y: 359.5 },
    { x: 225, y: 419.5 },
    { x: 165, y: 419.5 },
  ];
  return { value: LABEL, points, frame: points, crop };
}

/** How many times a label is taken when it is unreadable for `unreadable` ms from 2 s after the start. */
function takesWith(period: number, phase: number, unreadable: number): number {
  const decider = createScanDecider();
  let taken = 0;
  let finishAt = Number.POSITIVE_INFINITY;
  for (let t = phase; t < 2000 + unreadable + 5000; t += period) {
    if (finishAt <= t) {
      decider.finish("AAAAAA", finishAt, "ok");
      finishAt = Number.POSITIVE_INFINITY;
    }
    const glare = taken > 0 && t >= 2000 && t < 2000 + unreadable;
    for (const _ of decider.reading(t, glare ? [] : [label()], square)) {
      taken += 1;
      finishAt = t + 100;
    }
  }
  return taken;
}

describe("the repeat window: what the documents say it does at each reading period", () => {
  // Measured at every phase (5 ms steps) and 10 ms steps of time unreadable; the guard samples more coarsely,
  // which can only make "never taken again" larger and "always taken again" smaller, so the documented figures hold.
  const DOCUMENTED = [
    {
      period: 125,
      never: 3500,
      always: 3630,
      never_s: "3.5 s",
      always_s: "3.63 s",
    },
    {
      period: 250,
      never: 3250,
      always: 3500,
      never_s: "3.25 s",
      always_s: "3.5 s",
    },
    {
      period: 400,
      never: 3200,
      always: 3600,
      never_s: "3.2 s",
      always_s: "3.6 s",
    },
    {
      period: 500,
      never: 3000,
      always: 3500,
      never_s: "3.0 s",
      always_s: "3.5 s",
    },
  ];

  it.each(
    DOCUMENTED,
  )("at a reading every $period ms: never taken again up to $never_s unreadable, always from $always_s", ({
    period,
    never,
    always,
    never_s,
    always_s,
  }) => {
    const phases = Array.from(
      { length: Math.ceil(period / 10) },
      (_, i) => i * 10,
    );
    for (const unreadable of [0, 500, 1000, 2000, 2500, never]) {
      for (const phase of phases) {
        expect(
          takesWith(period, phase, unreadable),
          `${unreadable} ms unreadable, phase ${phase}`,
        ).toBe(1);
      }
    }
    for (const unreadable of [always, always + 500, 4000, 6000]) {
      for (const phase of phases) {
        expect(
          takesWith(period, phase, unreadable),
          `${unreadable} ms unreadable, phase ${phase}`,
        ).toBe(2);
      }
    }
    expect(scanning).toContain(never_s);
    expect(scanning).toContain(always_s);
    expect(amendment).toContain(never_s);
    expect(amendment).toContain(always_s);
  });
});

describe("a label that stays in view is held through a pause, as the documents say (N1, R1)", () => {
  /**
   * A is taken, stays on the screen outside the square, readings every `period` ms; a pause (a sheet, or a hidden
   * tab) begins `phase` of a period after the last reading, which is after the outside marker's half second when
   * the period is slow, and lasts `pauseMs`; then A is moved into the square: how many takes in all.
   */
  function takesAcrossPause(
    pauseMs: number,
    kind: "sheet" | "hide",
    period = 125,
    phase = 1,
  ): number {
    if (!crop) throw new Error("no crop");
    const decider = createScanDecider();
    const aAt = (x: number) => {
      const points = [
        { x: x - 30, y: 359.5 },
        { x: x + 30, y: 359.5 },
        { x: x + 30, y: 419.5 },
        { x: x - 30, y: 419.5 },
      ];
      return { value: LABEL, points, frame: points, crop } as ScanCode;
    };
    let taken = 0;
    let t = 0;
    for (; taken === 0 && t <= 20_000; t += period) {
      for (const _ of decider.reading(t, [aAt(195)], square)) taken += 1;
    }
    decider.finish("AAAAAA", t, "ok");
    const last = t + 4 * period;
    for (; t <= last; t += period) decider.reading(t, [aAt(345)], square);
    t = Math.round(last + phase * period);
    if (kind === "sheet") {
      decider.pause("typing", t);
      decider.resume("typing", t + pauseMs);
    } else {
      decider.clearView(t);
      decider.viewReturned();
    }
    const from = t + pauseMs;
    for (let u = from; u <= from + 8000; u += period) {
      const x = u < from + 1500 ? 345 : 195;
      for (const _ of decider.reading(u, [aAt(x)], square)) taken += 1;
    }
    return taken;
  }

  it.each([
    5000, 60_000,
  ])("a pause of %i ms (a sheet, or a hidden tab) takes no second part when the label stays on the screen", (pauseMs) => {
    expect(takesAcrossPause(pauseMs, "sheet")).toBe(1);
    expect(takesAcrossPause(pauseMs, "hide")).toBe(1);
  });

  it("at every reading period from 125 to 1000 ms, a sheet or a hidden tab of 2, 5 and 60 s begun at any point between two readings, the marker's half second included, takes no second part", () => {
    for (const period of [125, 250, 500, 600, 750, 1000]) {
      for (const phase of [0, 0.2, 0.4, 0.6, 0.8, 0.99]) {
        for (const pauseMs of [2000, 5000, 60_000]) {
          for (const kind of ["sheet", "hide"] as const) {
            expect(
              takesAcrossPause(pauseMs, kind, period, phase),
              `${kind} ${pauseMs} ms at ${period} ms, phase ${phase}`,
            ).toBe(1);
          }
        }
      }
    }
    // The cases above include pauses begun after the outside marker's half second (MARKER_TTL_MS).
    expect(0.6 * 1000).toBeGreaterThan(MARKER_TTL_MS);
  });

  it("at a reading every second, a label unreadable for up to 2 s is not taken again, as the documents qualify the 2.5 s", () => {
    for (let phase = 0; phase < 1000; phase += 50) {
      for (const unreadable of [1000, 1500, 2000]) {
        expect(takesWith(1000, phase, unreadable), `${unreadable}`).toBe(1);
      }
    }
    for (const page of [amendment, scanning]) {
      expect(page).toContain("a reading every second");
    }
  });

  it("the documents say a pause is not time away, that a tap during a running request is ignored, and what a label link on another host is", () => {
    for (const page of [amendment, m4, scanning]) {
      expect(page).toContain("a hidden tab");
      expect(page).toContain("is ignored with no message");
      expect(page).toMatch(/ends `?\/I\/`? and one of your/);
    }
    for (const page of [amendment, scanning]) {
      expect(page).toContain("not time away");
      expect(page).toContain("counts as new");
    }
  });

  it("the documents say what is carried across a pause does not depend on the reading period, and which readings are carried", () => {
    expect(amendment).toContain("does not depend on how often the phone reads");
    expect(amendment).toContain(
      "at a reading every 125, 250, 500, 600, 750 or 1000 ms",
    );
    expect(amendment).toContain(
      "a sheet and with a hidden tab of 2, 5 and 60 s",
    );
    expect(amendment).toContain(
      "in the last reading before the pause began (or within the gap between the last two readings, or half a second, whichever is longer)",
    );
    expect(m4).toContain(
      "read in the last reading before that began, or within the gap before it, whichever is longer",
    );
    expect(m4).toContain("at any reading rate");
    expect(scanning).toContain("whatever the reading period");
    expect(scanning).toContain("at a reading every 125 to 1000 ms");
  });

  it("the documents say the controls are disabled during a take and the decider's refusal is the backstop", () => {
    for (const page of [amendment, m4, scanning]) {
      expect(page).toContain("Find and the photo button are disabled");
      expect(page).toContain("backstop");
    }
    expect(m4).not.toContain('is refused with "Already looking that one up."');
  });
});

describe("the page comes back and the first pictures cannot be read, as the documents say (V1, V2, V3)", () => {
  const LABEL_B = "HTTPS://BINDEX.EXAMPLE.COM/I/BBBBBB";
  const codeAt = (value: string, x: number): ScanCode => {
    if (!crop) throw new Error("no crop");
    const points = [
      { x: x - 30, y: 359.5 },
      { x: x + 30, y: 359.5 },
      { x: x + 30, y: 419.5 },
      { x: x - 30, y: 419.5 },
    ];
    return { value, points, frame: points, crop };
  };
  const MIDDLE = 195;
  const RIGHT = 345;

  /**
   * A is taken in the square (or kept outside it afterwards), the tab is hidden for `hiddenMs` and comes back; the
   * first `blanks` readings after the return cannot be read; then `after(since)`, `since` ms after the first reading
   * back. Returns the keys taken by itself, before and after the return.
   */
  function session(
    period: number,
    hiddenMs: number,
    blanks: number,
    before: "square" | "outside" | "none",
    after: (since: number) => ScanCode[],
  ): { early: string[]; late: string[] } {
    const decider = createScanDecider();
    const early: string[] = [];
    const late: string[] = [];
    const sceneBefore = (t: number) =>
      before === "none"
        ? []
        : [codeAt(LABEL, before === "square" || t < 1500 ? MIDDLE : RIGHT)];
    let finishAt = Number.POSITIVE_INFINITY;
    const beforeEnd = 1500 + 4 * period;
    for (let t = 0; t <= beforeEnd; t += period) {
      if (finishAt <= t) {
        decider.finish("AAAAAA", finishAt, "ok");
        finishAt = Number.POSITIVE_INFINITY;
      }
      for (const take of decider.reading(t, sceneBefore(t), square)) {
        early.push(take.key);
        finishAt = t + 100;
      }
    }
    if (finishAt < Number.POSITIVE_INFINITY) {
      decider.finish("AAAAAA", finishAt, "ok");
    }
    decider.clearView(beforeEnd + Math.round(period / 2));
    decider.viewReturned();
    const first = beforeEnd + Math.round(period / 2) + hiddenMs;
    for (let i = 0; i * period <= 10_000; i += 1) {
      const codes = i < blanks ? [] : after(i * period);
      for (const take of decider.reading(first + i * period, codes, square)) {
        late.push(take.key);
      }
    }
    return { early, late };
  }

  const PERIODS = [125, 250, 500, 750, 1000];
  const HIDDEN = [2000, 5000, 60_000];
  const BLANKS = [0, 1, 2];

  it("at a reading every 125, 250, 500, 750 and 1000 ms, hidden 2, 5 and 60 s, with 0, 1 and 2 unreadable first pictures, a taken label is not taken again (in the square, or kept on the screen outside it and moved in), and nothing already in the square is taken by itself", () => {
    for (const period of PERIODS) {
      for (const hiddenMs of HIDDEN) {
        for (const blanks of BLANKS) {
          const where = `${period} ms, hidden ${hiddenMs} ms, ${blanks} unreadable`;
          const inSquare = session(period, hiddenMs, blanks, "square", () => [
            codeAt(LABEL, MIDDLE),
          ]);
          expect(inSquare.early, where).toEqual(["AAAAAA"]);
          expect(inSquare.late, where).toEqual([]);
          for (const movesIn of [0, 1000, 3000]) {
            const outside = session(
              period,
              hiddenMs,
              blanks,
              "outside",
              (since) => [codeAt(LABEL, since < movesIn ? RIGHT : MIDDLE)],
            );
            expect(outside.late, `${where}, in at ${movesIn}`).toEqual([]);
          }
          if (period * blanks <= BLOCK_MS) {
            const fresh = session(period, hiddenMs, blanks, "none", () => [
              codeAt(LABEL_B, MIDDLE),
            ]);
            expect(fresh.late, where).toEqual([]);
          }
        }
      }
    }
  });

  it("a label that first appears 2 s after the first reading back is taken by itself after the dwell, and a tap takes at once", () => {
    for (const period of PERIODS) {
      for (const blanks of BLANKS) {
        const arrives = session(period, 5000, blanks, "none", (since) =>
          since >= 2000 ? [codeAt(LABEL_B, MIDDLE)] : [],
        );
        expect(arrives.late, `${period} ms, ${blanks} unreadable`).toEqual([
          "BBBBBB",
        ]);
      }
    }
    const decider = createScanDecider();
    decider.clearView(0);
    decider.viewReturned();
    decider.reading(1000, [], square);
    decider.reading(1250, [codeAt(LABEL_B, MIDDLE)], square);
    expect(decider.tap(1260, "BBBBBB")).toHaveLength(1);
  });

  it("a label slid into the square just as a sheet closes is held and needs a tap: what is in the square when the sheet closes counts as already seen (V2)", () => {
    const decider = createScanDecider();
    decider.pause("typing", 0);
    decider.resume("typing", 1000);
    const taken: string[] = [];
    for (let t = 1000; t <= 4000; t += 125) {
      for (const take of decider.reading(
        t,
        [codeAt(LABEL_B, MIDDLE)],
        square,
      )) {
        taken.push(take.key);
      }
    }
    expect(taken).toEqual([]);
    expect(decider.tap(4010, "BBBBBB")).toHaveLength(1);
  });

  it("the three documents say it: the carry is held by the first reading back whether or not it shows the label, the first 1.5 s of readings hold the square, the price, and the caption of a held label", () => {
    const held = captionFor(
      [
        {
          role: "found",
          label: "7K2Q9X",
          candidate: true,
          after: null,
          held: true,
        },
      ],
      { mode: "take" },
    );
    expect(held).toBe(
      "Label 7K2Q9X counts as already seen, so it is not taken by itself. To take it, tap it, or take it out of the picture for 4 seconds and bring it back.",
    );
    for (const page of [recipe, m4, scanning]) expect(page).toContain(held);
    expect(amendment).toContain(held);
    expect(amendment).toContain(
      "by the first reading after the page returns, whether or not that reading shows the code",
    );
    expect(m4).toContain(
      "by the first reading after the page returns, whether or not that reading shows the label",
    );
    expect(scanning).toContain(
      "at the first reading back (`holdNext`), whether or not that reading shows it",
    );
    expect(amendment).toContain(
      "from the first reading after the page returns",
    );
    expect(scanning).toContain("from the first reading back, for a hidden tab");
    expect(amendment).toContain(
      "every reading within 1.5 s (`BLOCK_MS`) of that one",
    );
    expect(m4).toContain("every reading within 1.5 s of it");
    expect(scanning).toContain("every reading within `BLOCK_MS` (1.5 s) of it");
    // What decides is when a label is first READ in the square (N4), and the caption says "counts as already seen" (N3).
    expect(held).toBe(
      "Label 7K2Q9X counts as already seen, so it is not taken by itself. To take it, tap it, or take it out of the picture for 4 seconds and bring it back.",
    );
    for (const page of [amendment, m4, scanning]) {
      expect(page).toContain(
        "A label never taken that is first read in the square more than 1.5 s after the first reading back is taken by itself after the",
      );
      expect(page).toContain(
        "one first read in the square within that 1.5 s is held",
      );
      expect(page).not.toContain("brought into the square within that 1.5 s");
      expect(page).not.toContain("one brought in sooner");
      expect(page).not.toContain("A label first in the square more than");
      expect(page).not.toContain("was already in view");
    }
    expect(recipe).not.toContain("was already in view");
    expect(recipe).toContain("it was first read in the square within 1.5 s");
    // A code whose take is still being saved when the camera stops is carried too (N1).
    expect(amendment).toContain(
      "A code whose take is still being saved when the camera stops is carried too",
    );
    expect(scanning).toContain(
      "A code whose take is still being saved when the camera stops is carried too",
    );
    for (const page of [amendment, m4, scanning]) {
      expect(page).toContain("more than 1.5 s after the first reading back");
      expect(page).toContain(
        "a label slid into the square just as a sheet closes can be held and then needs a tap, because what is in the square when the sheet closes counts as already seen",
      );
      expect(page).toContain("one or two pictures that cannot be read");
    }
    for (const page of [amendment, scanning]) {
      expect(page).toContain("2 s in and counts as new");
      expect(page).not.toContain("from the moment reading resumes");
    }
    expect(BLOCK_MS).toBe(1500);
  });
});

// --- The words of the captions -----------------------------------------------------------

describe("the sentences that follow a lookup", () => {
  const found = (
    after: "ok" | "refused" | "unknown",
    mode: "take" | "look" | "count" = "take",
  ) =>
    captionFor([{ role: "found", label: "7K2Q9X", candidate: true, after }], {
      mode,
    });

  it("are the ones the design documents quote, with the time out of the picture the code asks for", () => {
    const again = `tap it after a moment, or take it out of the picture for ${AWAY_SECONDS} seconds and bring it back`;
    const looked = `Label 7K2Q9X was looked up. To look again, ${again}.`;
    // In Take out a reading opens the sheet and takes nothing: the sentence is Look up's, however the lookup ended.
    for (const after of ["ok", "refused", "unknown"] as const) {
      expect(found(after)).toBe(looked);
      expect(found(after, "look")).toBe(looked);
      expect(found(after, "count")).toBe(looked);
    }
    for (const page of [recipe, screens]) {
      expect(page).toContain(looked);
    }
    for (const page of [recipe, screens, spec]) {
      expect(page).not.toContain("One taken from label");
      expect(page).not.toContain("Nothing was taken from label");
      expect(page).not.toContain("Not sure that one was taken");
    }
    expect(screens).not.toContain("move it away and back");
    expect(spec).not.toContain("move it away and back");
  });

  it("are in markers.ts as the code, and the other captions quoted in the documents are too", () => {
    const markers = read("src/components/scan/markers.ts");
    for (const sentence of [
      "was looked up. To look again, ",
      `tap it after a moment, or take it out of the picture for \${AWAY_SECONDS} seconds and bring it back`,
      "in the square. Move closer so that one is in the square, or tap the one you want.",
      "is outside the square. Move it into the square, or tap it.",
      "Point at a Bindex label",
    ]) {
      expect(markers, sentence).toContain(sentence);
    }
    for (const sentence of [
      "To take another, ",
      "Nothing was taken from ",
      "Not sure that one was taken from ",
    ]) {
      expect(markers, sentence).not.toContain(sentence);
    }
    for (const page of [spec, screens]) {
      for (const sentence of [
        "in the square. Move closer so that one is in the square, or tap the one you want.",
        "is outside the square. Move it into the square, or tap it.",
        "Point at a Bindex label",
      ]) {
        expect(page, sentence).toContain(sentence);
      }
    }
  });

  it("the refusal of a second take of the same code is worded once, in the component and the documents", () => {
    const scanner = read("src/components/scan/scanner.tsx");
    expect(scanner).toContain("Already looking that one up.");
    expect(scanner).not.toContain("Already taking that one.");
    for (const page of [amendment, m4, scanning]) {
      expect(page).toContain("Already looking that one up.");
      expect(page).not.toContain("Already taking that one.");
    }
  });
});

describe("the photo list", () => {
  it("says what nameLine says, in the component and in the design documents", () => {
    const source = read("src/components/scan/photo-choice.ts");
    const option = { value: "5012345678955", label: null, kind: "barcode" };
    const words = {
      looking: nameLine(
        option as never,
        {
          names: {},
          named: false,
          failed: false,
        } as never,
      ),
      failed: nameLine(
        option as never,
        {
          names: {},
          named: true,
          failed: true,
        } as never,
      ),
    };
    expect(words.looking).toBe("Looking it up");
    expect(words.failed).toBe("Name not available");
    for (const words of [
      "Name not available",
      "parts match",
      "Not in this inventory",
      "Looking it up",
    ]) {
      expect(source, words).toContain(words);
      expect(spec, words).toContain(words);
      expect(screens, words).toContain(words);
    }
    for (const words of [
      "Name not available",
      "parts match",
      "Not in this inventory",
    ]) {
      expect(architecture, words).toContain(words);
    }
  });
});

// --- What the pure parts may not touch --------------------------------------------------------

describe("the scanner's pure parts and its decoder", () => {
  it("use no browser global, no wall clock and nothing of the server", () => {
    for (const file of [
      "decide.ts",
      "repeat-filter.ts",
      "take-keys.ts",
      "stable-text.ts",
      "markers.ts",
      "geometry.ts",
      "sighting.ts",
    ]) {
      const source = read(`src/components/scan/${file}`);
      expect(source, file).not.toMatch(/\b(document|window|navigator)\./);
      expect(source, file).not.toContain("performance.now");
      expect(source, file).not.toContain("@/server");
      expect(source, file).not.toContain("server-only");
    }
  });

  it("keeps the other deciding parts free of the page and the server too", () => {
    for (const file of ["pace.ts", "photo-choice.ts"]) {
      const source = read(`src/components/scan/${file}`);
      expect(source, file).not.toMatch(/\b(document|window|navigator)\./);
      expect(source, file).not.toContain("@/server");
    }
  });

  it("starts no worker, and the architecture says so beside the policy that allows same-origin workers", () => {
    const decode = read("src/components/scan/decode.ts");
    expect(decode).not.toContain("new Worker");
    expect(decode).not.toMatch(/\bWorker\(/);
    expect(decode).not.toMatch(/https?:\/\//);
    expect(architecture).toContain("worker-src 'self'");
    expect(architecture).toContain("starts no worker");
    expect(architecture).not.toContain("and no worker");
  });

  it("draws the found marker with the only Index Blue stroke and its corner brackets", () => {
    const overlay = read("src/components/scan/scan-overlay.tsx");
    expect(overlay.match(/stroke-accent/g) ?? []).toHaveLength(1);
    expect(overlay).toContain("bracketPath");
  });
});

// --- Put away, the fourth mode (design-spec amendment 45) -------------------------------------------

describe("the four modes and a remembered barcode are in the documents", () => {
  it("names the four modes in the README, in M4 and in amendment 45", () => {
    expect(readmeText).toContain(
      "It has four modes, Look up, Take out, Count and Put away",
    );
    expect(m4).toContain(
      "Look up (selected), Take out, Count, Put away; under 480 px it has its own row",
    );
    expect(amendment45).toContain(
      'The mode** "Put away" is fourth on the switch',
    );
    for (const page of [readmeText, m4, amendment45]) {
      expect(page).not.toContain("three modes");
    }
  });

  it("has the Put away caption in markers.ts, the spec and the screens", () => {
    const caption = captionFor([], { mode: "put" });
    expect(caption).toBe("Point at a packet's barcode or a Bindex label");
    expect(read("src/components/scan/markers.ts")).toContain(caption);
    expect(spec).toContain(caption);
    expect(screens).toContain(caption);
    expect(m4).toContain(caption);
  });

  it("keeps 'exactly one item carries' in the amendment, M4 and the architecture page, now with a remembered barcode", () => {
    for (const page of [amendment, m4, scanning]) {
      expect(page).toMatch(/exactly one item carries/);
    }
    expect(m4).toContain(
      "a product code or remembered barcode that exactly one item carries",
    );
    expect(amendment45).toContain(
      "a store code or a remembered barcode that exactly one item carries",
    );
    expect(scanning).toContain(
      "a product code or a remembered barcode that exactly one item carries",
    );
    expect(readmeText).toContain(
      "a product code or remembered barcode that exactly one part carries",
    );
  });

  it("says a scan never adds in Put away and nothing prints by itself", () => {
    expect(amendment45).toContain("Nothing is added by a scan.");
    expect(amendment45).toContain("nothing prints by itself");
    expect(scanning).toContain(
      "A scan there only looks up and never changes stock",
    );
  });
});

// --- The green pop-up -------------------------------------------------------------------

/** Every source file under `src` that is not a test and not part of the shared components (`src/components/ui`). */
function appSources(): string[] {
  return (readdirSync(join(root, "src"), { recursive: true }) as string[])
    .map((path) => path.split("\\").join("/"))
    .filter(
      (path) =>
        /\.tsx?$/.test(path) &&
        !/\.test\.tsx?$/.test(path) &&
        !path.startsWith("components/ui/"),
    )
    .map((path) => `src/${path}`)
    .sort();
}

/**
 * The argument of every `toast.show(` call in `source`: the text from the bracket that opens it to the one that
 * closes it, skipping strings, template literals and comments.
 */
function toastArguments(source: string): string[] {
  const found: string[] = [];
  const opener = "toast.show(";
  let from = source.indexOf(opener);
  while (from !== -1) {
    let depth = 1;
    let at = from + opener.length;
    const start = at;
    while (at < source.length && depth > 0) {
      const char = source[at];
      if (char === '"' || char === "'") {
        at += 1;
        while (at < source.length && source[at] !== char) {
          at += source[at] === "\\" ? 2 : 1;
        }
      } else if (char === "`") {
        at += 1;
        let braces = 0;
        while (at < source.length && (source[at] !== "`" || braces > 0)) {
          if (source[at] === "\\") at += 1;
          else if (source[at] === "$" && source[at + 1] === "{") {
            braces += 1;
            at += 1;
          } else if (source[at] === "}" && braces > 0) braces -= 1;
          at += 1;
        }
      } else if (char === "/" && source[at + 1] === "/") {
        while (at < source.length && source[at] !== "\n") at += 1;
      } else if (char === "/" && source[at + 1] === "*") {
        at = source.indexOf("*/", at + 2);
        if (at === -1) break;
        at += 1;
      } else if (char === "(" || char === "{" || char === "[") depth += 1;
      else if (char === ")" || char === "}" || char === "]") depth -= 1;
      at += 1;
    }
    found.push(source.slice(start, at - 1));
    // The next call may be inside this one (an Undo's answer is shown from the Undo's own handler).
    from = source.indexOf(opener, from + opener.length);
  }
  return found;
}

describe("the green pop-up is used only for the scanner's stock changes and their Undo", () => {
  const sources = appSources().map((path) => ({ path, text: read(path) }));
  const calls = sources.flatMap(({ path, text }) =>
    toastArguments(text).map((argument) => ({ path, argument })),
  );
  const green = calls.filter(({ argument }) => argument.includes('"done"'));

  it("reads the calls it is meant to read", () => {
    expect(calls.length).toBeGreaterThan(20);
    const sample = [
      "toast.show({ message: `a $",
      '{b("x)")} c`, kind: "done", action: () => toast.show(out) }); toast.show(out);',
    ].join("");
    expect(toastArguments(sample)).toEqual([
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a sample of source text
      '{ message: `a ${b("x)")} c`, kind: "done", action: () => toast.show(out) }',
      "out",
      "out",
    ]);
  });

  it("is asked for by exactly the Take out sheet (one call) and Put away's closing pop-up and its 'Took back' (two)", () => {
    const perFile = new Map<string, number>();
    for (const { path } of green)
      perFile.set(path, (perFile.get(path) ?? 0) + 1);
    expect([...perFile.entries()].sort()).toEqual([
      ["src/components/scan/put-away-sheet.tsx", 2],
      ["src/components/scan/take-out-sheet.tsx", 1],
    ]);
  });

  it("carries only Undo as its action", () => {
    for (const { path, argument } of green) {
      if (argument.includes("action")) {
        expect(argument, path).toContain('label: "Undo"');
      }
    }
  });

  it("is, in the Undo module, only what the model's undoToast returned", () => {
    const text = read("src/components/scan/take-out-undo.ts");
    expect(text).toContain("undoToast(");
    expect(text).not.toContain('"done"');
    const shown = toastArguments(text);
    expect(shown.length).toBeGreaterThan(0);
    for (const argument of shown) expect(argument.trim()).toBe("out");
    expect(text).toMatch(/const out = undoToast\(/);
  });

  it("is written in the model only inside undoToast", () => {
    const text = read("src/components/scan/take-out-model.ts");
    const start = text.indexOf("export function undoToast");
    expect(start).toBeGreaterThan(0);
    const end = text.indexOf("\n}\n", start);
    expect(end).toBeGreaterThan(start);
    let at = text.indexOf('kind: "done"');
    expect(at).toBeGreaterThan(-1);
    while (at !== -1) {
      expect(at).toBeGreaterThan(start);
      expect(at).toBeLessThan(end);
      at = text.indexOf('kind: "done"', at + 1);
    }
  });

  it("is written as a kind nowhere else outside the shared components and the tests", () => {
    const allowed = new Set([
      "src/components/scan/put-away-sheet.tsx",
      "src/components/scan/take-out-sheet.tsx",
      "src/components/scan/take-out-model.ts",
    ]);
    const files = sources
      .filter(({ text }) => text.includes('kind: "done"'))
      .map(({ path }) => path);
    for (const path of files) expect(allowed.has(path), path).toBe(true);
  });
});
