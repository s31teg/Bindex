import {
  arrangeScene,
  caption,
  currentScene,
  markerOf,
  quantityOf,
  shot,
  trackCspViolations,
} from "./support/scan-scene";
import {
  countActions,
  escapeTake,
  takeConfirm,
  takeSheet,
} from "./support/take-out";
import { expect, test } from "./support/test";

/**
 * Flow 40: a label that goes away and comes back (scene "return" of
 * e2e/fixtures/scan-scenes.json, a loop of 3 s with the label in the middle of
 * the square and 5 s with nothing in view: the repeat filter's window is 3.75 s,
 * so a label is read again only when it was out of the picture for 4 s or
 * more, and 5 s is enough). A clip that changes over time is what the first
 * live-scanner specs could not show: a label that was read once could never
 * be read again, because every sighting renewed the repeat filter. Phone size. Each test first waits for the label to leave and the
 * marker to go, which puts it at the start of the empty half of the loop; the
 * markers are buttons only while the latest reading shows their code.
 */

/** The label's first pass opens the Take out sheet by itself: it is closed, so the next pass is the one a test looks at. */
async function closeFirstSheet(page: Parameters<typeof markerOf>[0]) {
  await expect(takeSheet(page)).toBeVisible({ timeout: 30_000 });
  await escapeTake(page);
}

async function atStartOfAbsence(page: Parameters<typeof markerOf>[0]) {
  await expect(markerOf(page, "SCANR1")).toBeVisible({ timeout: 30_000 });
  await expect(markerOf(page, "SCANR1")).toBeHidden({ timeout: 10_000 });
}

test("answer A with the camera: after a take the camera reads on, so a label that goes away and comes back opens its own sheet each time, and one press per take is all a person does (S1)", async ({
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
  const openings: number[] = [];
  let pressedThisOpening = false;
  let stop = false;
  // The sampler is a person who presses "Take out 1" each time the sheet comes up, and does nothing else.
  await expect
    .poll(
      async () => {
        const quantity = await quantityOf(app, only.item);
        if (changes.at(-1)?.quantity !== quantity) {
          changes.push({ at: Date.now(), quantity });
        }
        const sheet = takeSheet(page);
        if (await sheet.isVisible()) {
          if (!pressedThisOpening) {
            pressedThisOpening = true;
            openings.push(Date.now());
            if (!stop) {
              await takeConfirm(sheet)
                .click({ timeout: 3000 })
                .catch(() => undefined);
            }
          }
        } else {
          pressedThisOpening = false;
        }
        return quantity;
      },
      { timeout: 40_000, intervals: [150] },
    )
    .toBe(3);
  stop = true;
  // One at a time: 5, 4, 3, never 5 to 3; each from its own opening of the sheet, about a loop apart.
  expect(changes.map((change) => change.quantity)).toEqual([5, 4, 3]);
  expect(openings.length, "times the sheet opened by itself").toBe(2);
  const gap = (openings[1] ?? 0) - (openings[0] ?? 0);
  expect(gap, "ms between the two openings").toBeGreaterThan(4000);
  await shot(page, "return-taken-twice");
  // Still in view or gone, it does not open a third sheet for a moment, and nothing more is taken.
  await page.waitForTimeout(2000);
  await expect(takeSheet(page)).toHaveCount(0);
  expect(await quantityOf(app, only.item)).toBe(3);
  await app.check();
  expect(violations, "Content-Security-Policy violations").toEqual([]);
});

test("after a take the green pop-up rises above the caption, a lookup that is lost says so in an ink pop-up above it too, and a tap in the moment after sends nothing (S1, T2, T8, S9h)", async ({
  app,
  page,
}) => {
  // The lookup of the label's next pass is thrown away on purpose, and the browser logs that.
  app.allowConsoleError(/Failed to load resource|net::ERR/);
  const scene = currentScene();
  await app.signIn("/inventory");
  const [only] = await arrangeScene(app, scene);
  if (!only) throw new Error("an item is needed");
  const posts = countActions(page);
  let abortLookups = false;
  await page.route("**/scan**", async (route) => {
    const request = route.request();
    if (
      abortLookups &&
      request.method() === "POST" &&
      (request.postData() ?? "").includes('"mode"')
    ) {
      await route.abort();
      return;
    }
    await route.continue();
  });

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  await closeFirstSheet(page);
  await atStartOfAbsence(page);
  // Nothing is taken while it is away, so this is the stock the next sighting starts from.
  const before = await quantityOf(app, only.item);
  // The label comes back: it opens the sheet by itself, which takes nothing.
  const sheet = takeSheet(page);
  await expect(sheet).toBeVisible({ timeout: 15_000 });
  await expect(sheet).toContainText(only.name);
  expect(await quantityOf(app, only.item)).toBe(before);
  await takeConfirm(sheet).click();
  await expect(takeSheet(page)).toHaveCount(0);
  await expect
    .poll(() => quantityOf(app, only.item), { timeout: 10_000 })
    .toBe(before - 1);

  // The pop-up rises above the caption on a phone instead of covering it: once the sheet has closed, both are drawn
  // (the caption is drawn whether or not the label is still in view), and the bar's bottom is above the caption's top.
  // The caption's words are checked in flow 28, whose label stays still: here the label is in view for about 3 s.
  const bar = page.locator("output > div.bg-ok-fill");
  const sentence = caption(page).locator("span");
  await expect
    .poll(
      async () => {
        const barBox = await bar.first().boundingBox();
        const sentenceBox = await sentence.boundingBox();
        if (!barBox || !sentenceBox) return null;
        return barBox.y + barBox.height <= sentenceBox.y + 0.5;
      },
      {
        timeout: 5000,
        message: "the pop-up's bottom is above the caption's top",
      },
    )
    .toBe(true);
  await shot(page, "return-toast-and-caption");

  // On the label's next pass its lookup is lost: the ink error pop-up is above the caption too.
  abortLookups = true;
  await expect(markerOf(page, "SCANR1")).toBeHidden({ timeout: 10_000 });
  const error = page.locator('[role="alert"] > div.bg-inverse').filter({
    hasText: "Could not reach Bindex. Check the connection and try again.",
  });
  await expect(error).toBeVisible({ timeout: 20_000 });
  const errorBox = await error.boundingBox();
  const captionBox = await caption(page).locator("span").boundingBox();
  if (!errorBox || !captionBox) throw new Error("no pop-up or caption");
  expect(
    errorBox.y + errorBox.height,
    "the error pop-up's bottom is above the caption's top",
  ).toBeLessThanOrEqual(captionBox.y + 0.5);

  // A tap that lands in the moment after it sends nothing.
  const sent = posts.length;
  await markerOf(page, "SCANR1").click({ timeout: 2000 });
  await page.waitForTimeout(1000);
  expect(posts.length, "no request from a tap in the moment after").toBe(sent);
  expect(await quantityOf(app, only.item)).toBe(before - 1);
  await app.check();
});

test("a label in view does not open the Take out sheet while the Type a code sheet is open, nor when it closes (S5)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  await app.signIn("/inventory");
  const [only] = await arrangeScene(app, scene);
  if (!only) throw new Error("an item is needed");

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  await closeFirstSheet(page);
  await atStartOfAbsence(page);
  const before = await quantityOf(app, only.item);

  // The sheet opens in the empty half of the loop and stays open while the label comes back.
  await page.getByRole("button", { name: "Type a code" }).click();
  const sheet = page.getByRole("dialog", { name: "Type a code" });
  await expect(sheet).toBeVisible();
  // 6.2 s later the label has been in the square for about 1.2 s (5 s absent): long enough to be taken if it were read.
  await page.waitForTimeout(6200);
  await expect(takeSheet(page)).toHaveCount(0);
  expect(await quantityOf(app, only.item)).toBe(before);

  // Closing the sheet with the label in view is not a new scan.
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(markerOf(page, "SCANR1")).toBeVisible();
  await page.waitForTimeout(1200);
  await expect(takeSheet(page)).toHaveCount(0);
  expect(await quantityOf(app, only.item)).toBe(before);

  // When it comes back later it counts again: the Take out sheet opens for it, and nothing is taken until it is pressed.
  await expect(takeSheet(page)).toBeVisible({ timeout: 20_000 });
  expect(await quantityOf(app, only.item)).toBe(before);
  await app.check();
});

test("the camera is not read behind the Type a code sheet: a label that was never read opens no sheet while it is open (S5)", async ({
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
  await expect(takeSheet(page)).toHaveCount(0);
  expect(await quantityOf(app, only.item)).toBe(5);
  await app.check();
});
