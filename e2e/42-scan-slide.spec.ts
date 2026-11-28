import {
  arrangeScene,
  currentScene,
  markerOf,
  shot,
} from "./support/scan-scene";
import { expect, test } from "./support/test";

/**
 * Flow 42: a label slides across the scanner's square and is then held in it
 * (scene "slide", a loop of 14.7 s: nothing in view for 4.6 s (longer than the repeat
 * window of 3.75 s, so the label taken at the end of one loop is taken again in
 * the next), the label slides
 * fast from the left of the square to its right in 2 s, goes back out of the
 * square on the left in 1 s, pans slowly (about 0.65 label sizes a second) from
 * there into the square and across it in 3.8 s, and is held at its right for
 * 3.3 s). The old rule took
 * whatever the square passed over: two readings 125 ms apart were enough, and
 * a slow pan was taken in mid-slide. Now a label that is moving, fast or slow,
 * is not taken, and holding it takes it once. The page samples the
 * marker's place every 30 ms and the moment each "Removed 1" toast appears,
 * and the test holds each removal to a label that had stood still. Phone size,
 * Take out.
 */

test("a sliding label is not taken, a held one is, once per loop (S4)", async ({
  app,
  page,
}) => {
  test.setTimeout(120_000);
  const scene = currentScene();
  await page.addInitScript(() => {
    const w = window as unknown as {
      __samples: { at: number; x: number; width: number }[];
      __takes: number[];
    };
    w.__samples = [];
    w.__takes = [];
    const seen = new WeakSet<Element>();
    setInterval(() => {
      const polygon = [
        ...document.querySelectorAll(
          '[data-marker-outline="SCANS1"][data-marker-current] polygon',
        ),
      ].at(-1);
      if (polygon) {
        const xs = (polygon.getAttribute("points") ?? "")
          .trim()
          .split(/\s+/)
          .map((pair) => Number(pair.split(",")[0]));
        w.__samples.push({
          at: performance.now(),
          x: (Math.min(...xs) + Math.max(...xs)) / 2,
          width: Math.max(...xs) - Math.min(...xs),
        });
      }
      for (const toast of document.querySelectorAll("output div.bg-inverse")) {
        if (!seen.has(toast) && /Removed 1/.test(toast.textContent ?? "")) {
          seen.add(toast);
          w.__takes.push(performance.now());
        }
      }
    }, 30);
  });
  await app.signIn("/inventory");
  const [only] = await arrangeScene(app, scene);
  if (!only) throw new Error("an item is needed");

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  await expect(markerOf(page, "SCANS1")).toBeVisible({ timeout: 30_000 });
  await shot(page, "slide");

  // Three loops of the clip: the slow pan is crossed twice or more, and held twice.
  await page.waitForTimeout(45_000);
  const { samples, takes } = await page.evaluate(() => {
    const w = window as unknown as {
      __samples: { at: number; x: number; width: number }[];
      __takes: number[];
    };
    return { samples: w.__samples, takes: w.__takes };
  });
  // The label really moved: the marker covered most of the square's width.
  const xs = samples.map((sample) => sample.x);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(120);
  // Held, it is taken: at least twice in the three loops.
  expect(takes.length).toBeGreaterThanOrEqual(2);
  // Once per loop at the most (the loop is 14.7 s).
  for (const [index, at] of takes.entries()) {
    if (index > 0) {
      expect(
        at - (takes[index - 1] ?? 0),
        "ms between removals",
      ).toBeGreaterThan(5000);
    }
  }
  // Every removal followed a label that had stayed where it was: over the 500 ms that ended 100 ms
  // before the toast (the request takes about that long) its marker moved less than about a fifth of
  // its own size (the rule's limit, with room for the sampling and the request), and it was where it stays: the
  // pan was over, or all but, when it was taken, never in mid-pan.
  for (const at of takes) {
    const before = samples.filter(
      (sample) => sample.at >= at - 600 && sample.at <= at - 100,
    );
    expect(before.length, "samples before a removal").toBeGreaterThan(5);
    const width = before.at(-1)?.width ?? 0;
    const spread =
      Math.max(...before.map((sample) => sample.x)) -
      Math.min(...before.map((sample) => sample.x));
    expect(
      spread,
      "px the marker moved in the half second before a removal",
    ).toBeLessThan(0.25 * width + 4);
    const after = samples.filter(
      (sample) => sample.at > at && sample.at <= at + 800,
    );
    expect(after.length, "samples after a removal").toBeGreaterThan(5);
    const staysAt =
      after.map((sample) => sample.x).sort((a, b) => a - b)[
        Math.floor(after.length / 2)
      ] ?? 0;
    expect(
      Math.abs(staysAt - (before.at(-1)?.x ?? 0)),
      "px between where the marker was when taken and where it stays",
    ).toBeLessThan(0.25 * width);
  }
  await app.check();
});
