import {
  arrangeScene,
  caption,
  currentScene,
  markerOf,
  quantityOf,
  shot,
  trackCspViolations,
} from "./support/scan-scene";
import { expect, test } from "./support/test";

/**
 * Flow 40: a label that goes away and comes back (scene "return" of
 * e2e/fixtures/scan-scenes.json, a loop of 3 s with the label in the middle of
 * the square and 5 s with nothing in view: the repeat filter's window is 3.75 s,
 * so a label is taken again only when it was out of the picture for 4 s or
 * more, and 5 s is enough). A clip that changes over time is what the first
 * live-scanner specs could not show: a label that was taken once could never
 * be taken again, because every sighting renewed the repeat filter. Phone size. Each test first waits for the label to leave and the
 * marker to go, which puts it at the start of the empty half of the loop; the
 * markers are buttons only while the latest reading shows their code.
 */

async function atStartOfAbsence(page: Parameters<typeof markerOf>[0]) {
  await expect(markerOf(page, "SCANR1")).toBeVisible({ timeout: 30_000 });
  await expect(markerOf(page, "SCANR1")).toBeHidden({ timeout: 10_000 });
}

test("in Take out a label that goes away and comes back is taken twice, and once each time it is in view (S1)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  const violations = await trackCspViolations(page);
  await app.signIn("/inventory");
  const [only] = await arrangeScene(app, scene);
  if (!only) throw new Error("an item is needed");

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  const changes: { at: number; quantity: number }[] = [];
  await expect
    .poll(
      async () => {
        const quantity = await quantityOf(app, only.item);
        if (changes.at(-1)?.quantity !== quantity) {
          changes.push({ at: Date.now(), quantity });
        }
        return quantity;
      },
      { timeout: 40_000, intervals: [150] },
    )
    .toBe(3);
  // One at a time: 5, 4, 3, never 5 to 3; and the second came from a new sighting, about a loop later.
  expect(changes.map((change) => change.quantity)).toEqual([5, 4, 3]);
  const gap = (changes[2]?.at ?? 0) - (changes[1]?.at ?? 0);
  expect(gap, "ms between the two removals").toBeGreaterThan(4000);
  await shot(page, "return-taken-twice");
  // Still in view or gone, it is not taken a third time for a moment.
  await page.waitForTimeout(2000);
  expect(await quantityOf(app, only.item)).toBe(3);
  await app.check();
  expect(violations, "Content-Security-Policy violations").toEqual([]);
});

test("after a take the caption says so, and a tap in the moment after it takes nothing (S1, T2, T8, S9h)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  await app.signIn("/inventory");
  const [only] = await arrangeScene(app, scene);
  if (!only) throw new Error("an item is needed");

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  await atStartOfAbsence(page);
  // Nothing is taken while it is away, so this is the stock the next sighting starts from.
  const before = await quantityOf(app, only.item);
  // The label comes back: it is taken by itself once, and stays in view for about three seconds.
  await expect(markerOf(page, "SCANR1")).toBeVisible({ timeout: 10_000 });
  // (An earlier toast may still be on the screen, so the stock says when it has been taken.)
  await expect
    .poll(() => quantityOf(app, only.item), { timeout: 10_000 })
    .toBe(before - 1);
  await expect(page.getByText(`Removed 1 ${only.name}`)).toBeVisible();

  // The toast rises above the caption on a phone instead of covering it.
  const toast = await page
    .locator("output div.bg-inverse")
    .first()
    .boundingBox();
  const sentence = await caption(page).locator("span").boundingBox();
  if (!toast || !sentence) throw new Error("no toast or caption");
  expect(
    toast.y + toast.height,
    "the toast's bottom is above the caption's top",
  ).toBeLessThanOrEqual(sentence.y + 0.5);
  // It no longer says "Found label": that one was taken, and how to take another.
  await expect(caption(page)).toContainText(
    "One taken from label SCANR1. To take another, tap it after a moment, or take it out of the picture for 4 seconds and bring it back.",
  );
  await shot(page, "return-toast-and-caption");

  // A tap that lands in the moment after the take (the person reached for the marker while the scan took it) takes nothing.
  await markerOf(page, "SCANR1").click({ timeout: 2000 });
  await page.waitForTimeout(1000);
  expect(await quantityOf(app, only.item)).toBe(before - 1);
  // And the label that stays in view is not taken again by itself.
  await app.check();
});

test("a label in view is not taken while the Type a code sheet is open, nor when it closes (S5)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  await app.signIn("/inventory");
  const [only] = await arrangeScene(app, scene);
  if (!only) throw new Error("an item is needed");

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  await atStartOfAbsence(page);
  const before = await quantityOf(app, only.item);

  // The sheet opens in the empty half of the loop and stays open while the label comes back.
  await page.getByRole("button", { name: "Type a code" }).click();
  const sheet = page.getByRole("dialog", { name: "Type a code" });
  await expect(sheet).toBeVisible();
  // 6.2 s later the label has been in the square for about 1.2 s (5 s absent): long enough to be taken if it were read.
  await page.waitForTimeout(6200);
  expect(await quantityOf(app, only.item)).toBe(before);

  // Closing the sheet with the label in view is not a new scan.
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(markerOf(page, "SCANR1")).toBeVisible();
  await page.waitForTimeout(1200);
  expect(await quantityOf(app, only.item)).toBe(before);

  // When it comes back later it counts again.
  await expect
    .poll(() => quantityOf(app, only.item), { timeout: 20_000 })
    .toBe(before - 1);
  await app.check();
});

test("the camera is not read behind the Type a code sheet: a label that was never taken is not taken while it is open (S5)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  await app.signIn("/inventory");
  const [only] = await arrangeScene(app, scene);
  if (!only) throw new Error("an item is needed");

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  // The sheet opens before the camera has read anything (the first label cannot be taken in under about a second and a half).
  await page.getByRole("button", { name: "Type a code" }).click();
  await expect(page.getByRole("dialog", { name: "Type a code" })).toBeVisible();
  // 9 s is longer than the 5 s the label is out of view in every loop of 8 s, so it is in the square for at least 4 s meanwhile.
  await page.waitForTimeout(9000);
  expect(await quantityOf(app, only.item)).toBe(5);
  await app.check();
});
