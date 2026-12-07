import {
  arrangeScene,
  currentScene,
  markerOf,
  quantityOf,
  shot,
} from "./support/scan-scene";
import { consumed } from "./support/take-out";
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
 * is not read, and holding it reads it once: the Take out sheet opens. The page
 * samples the marker's place every 30 ms and the moment each Take out sheet
 * appears, and presses its "Take out 1" at once, as a person does who takes one
 * each pass; the test holds each opening to a label that had stood still. At
 * 45 s the sampler stops pressing, and the ledger then has exactly one
 * movement of -1 per press: after a take the camera reads on, and the next pass
 * opens its own sheet with nothing pressed in between. Phone size, Take out.
 */

test("a sliding label opens no sheet, a held one opens it once per loop and is taken by the press, one movement per take (S4)", async ({
  app,
  page,
}) => {
  test.setTimeout(120_000);
  const scene = currentScene();
  await page.addInitScript(() => {
    const w = window as unknown as {
      __samples: { at: number; x: number; width: number }[];
      __takes: number[];
      __pressed: number;
      __stopPressing: boolean;
    };
    w.__samples = [];
    w.__takes = [];
    w.__pressed = 0;
    w.__stopPressing = false;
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
      for (const dialog of document.querySelectorAll("dialog[open]")) {
        if (seen.has(dialog)) continue;
        if (dialog.querySelector("h2")?.textContent?.trim() !== "Take out") {
          continue;
        }
        seen.add(dialog);
        if (w.__stopPressing) {
          // After the sampler stopped pressing a sheet is only closed, and not counted.
          dialog
            .querySelector<HTMLElement>('button[aria-label="Close"]')
            ?.click();
          continue;
        }
        w.__takes.push(performance.now());
        w.__pressed += 1;
        dialog.querySelector<HTMLElement>('[data-take="confirm"]')?.click();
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
  const { samples, takes, pressed } = await page.evaluate(() => {
    const w = window as unknown as {
      __samples: { at: number; x: number; width: number }[];
      __takes: number[];
      __pressed: number;
      __stopPressing: boolean;
    };
    w.__stopPressing = true;
    return { samples: w.__samples, takes: w.__takes, pressed: w.__pressed };
  });
  // The label really moved: the marker covered most of the square's width.
  const xs = samples.map((sample) => sample.x);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(120);
  // Held, it opens the sheet: at least twice in the three loops.
  expect(takes.length).toBeGreaterThanOrEqual(2);
  // Once per loop at the most (the loop is 14.7 s), however quickly each sheet was pressed and closed.
  for (const [index, at] of takes.entries()) {
    if (index > 0) {
      expect(
        at - (takes[index - 1] ?? 0),
        "ms between openings",
      ).toBeGreaterThan(5000);
    }
  }
  // Every opening followed a label that had stayed where it was: over the 500 ms that ended 100 ms
  // before the sheet (the request takes about that long) its marker moved less than about a fifth of
  // its own size (the rule's limit, with room for the sampling and the request), and it was where it stays: the
  // pan was over, or all but, when it was read, never in mid-pan.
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
      "px the marker moved in the half second before an opening",
    ).toBeLessThan(0.25 * width + 4);
    const after = samples.filter(
      (sample) => sample.at > at && sample.at <= at + 800,
    );
    expect(after.length, "samples after an opening").toBeGreaterThan(5);
    const staysAt =
      after.map((sample) => sample.x).sort((a, b) => a - b)[
        Math.floor(after.length / 2)
      ] ?? 0;
    expect(
      Math.abs(staysAt - (before.at(-1)?.x ?? 0)),
      "px between where the marker was when read and where it stays",
    ).toBeLessThan(0.25 * width);
  }
  // The sampler stopped pressing; once the last press has answered, the stock is 5 less one per press, and every
  // movement is one piece: one sheet, one press, one movement.
  expect(pressed).toBe(takes.length);
  await expect
    .poll(() => quantityOf(app, only.item), { timeout: 10_000 })
    .toBe(5 - pressed);
  expect(
    (await consumed(app, only.item)).map((movement) => movement.delta),
    "every consume is one piece",
  ).toEqual(Array.from({ length: pressed }, () => -1));
  await app.check();
});
