import {
  arrangeScene,
  caption,
  currentScene,
  expectMarkersOnCodes,
  expectTargets,
  markerOf,
  quantityOf,
  shot,
  trackCspViolations,
} from "./support/scan-scene";
import { expectGreenToast, takeConfirm, takeSheet } from "./support/take-out";
import { expect, test } from "./support/test";

/**
 * Flow 27: two labels, side by side, both inside the scanner's square (scene
 * "two-inside" of e2e/fixtures/scan-scenes.json; make-scan-video.mjs draws
 * it). Runs at a phone size and at a desktop size, in its own projects, with
 * the clip as the camera (see playwright.config.ts).
 *
 * Nothing is taken by itself: the caption says why and what to do, and the
 * person taps the marker of the label they want (b). The markers sit on the
 * codes (e), every target is at least 44 x 44 px and a tap on a code reaches
 * that code (f), and Take out removes nothing until a marker is tapped and the sheet's button is pressed (g).
 */

test("two labels in the square: nothing is taken by itself, a tap on one marker opens that item (b)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  const violations = await trackCspViolations(page);
  await app.signIn("/inventory");
  const [first, second] = await arrangeScene(app, scene);
  if (!first || !second) throw new Error("two items are needed");

  await app.visit("/scan");
  await expect(markerOf(page, "SCANB1")).toBeVisible({ timeout: 30_000 });
  await expect(markerOf(page, "SCANB2")).toBeVisible();
  await expect(caption(page)).toContainText(
    "2 labels in the square. Move closer so that one is in the square, or tap the one you want.",
  );
  // Both are in the square, so neither is "the found one".
  await expect(page.locator('button[data-marker-role="square"]')).toHaveCount(
    2,
  );
  await expect(page.locator('button[data-marker-role="found"]')).toHaveCount(0);
  await shot(page, "two-inside");

  // The screen reader's live region repeats the sentence once it has been stable for about a second.
  await expect(page.locator("[data-scan-announce]")).toHaveText(
    "2 labels in the square. Move closer so that one is in the square, or tap the one you want.",
    { timeout: 5000 },
  );
  // Many readings go by (about eight a second) and still nothing is taken.
  await page.waitForTimeout(3000);
  await expect(page.getByRole("dialog", { name: "Found it" })).toHaveCount(0);

  // Tapping the second marker opens the second item and not the first.
  await markerOf(page, "SCANB2").click();
  const sheet = page.getByRole("dialog", { name: "Found it" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText(second.name);
  await expect(sheet).not.toContainText(first.name);
  await expect(sheet.getByRole("link", { name: "Open item" })).toHaveAttribute(
    "href",
    "/i/SCANB2?from=%2Fscan",
  );

  await app.check();
  expect(violations, "Content-Security-Policy violations").toEqual([]);
});

test("the markers sit on the codes (e)", async ({ app, page }) => {
  const scene = currentScene();
  await app.signIn("/inventory");
  await arrangeScene(app, scene);
  await app.visit("/scan");
  await expectMarkersOnCodes(page, scene, scene.codes);
  await app.check();
});

test("every marker target is at least 44 x 44 px, and a tap on a code reaches that code (f)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  await app.signIn("/inventory");
  await arrangeScene(app, scene);
  await app.visit("/scan");
  await expectTargets(page, scene, scene.codes);
  await app.check();
});

test("Take out with two labels in the square removes nothing until one is tapped (g)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  await app.signIn("/inventory");
  const [first, second] = await arrangeScene(app, scene);
  if (!first || !second) throw new Error("two items are needed");

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  await expect(page.getByRole("button", { name: "Take out" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(caption(page)).toContainText("2 labels in the square", {
    timeout: 30_000,
  });
  await page.waitForTimeout(3000);
  await expect(takeSheet(page)).toHaveCount(0);
  expect(await quantityOf(app, first.item)).toBe(5);
  expect(await quantityOf(app, second.item)).toBe(5);

  // One tap on a marker opens that label's sheet and takes nothing; its button removes one, and nothing of the other.
  await markerOf(page, "SCANB1").click();
  const sheet = takeSheet(page);
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText(first.name);
  expect(await quantityOf(app, first.item)).toBe(5);
  expect(await quantityOf(app, second.item)).toBe(5);
  await takeConfirm(sheet).click();
  await expect(takeSheet(page)).toHaveCount(0);
  await expectGreenToast(page, `Removed 1 ${first.name} M3×5. 4 left.`, {
    undo: 44,
  });
  expect(await quantityOf(app, first.item)).toBe(4);
  expect(await quantityOf(app, second.item)).toBe(5);

  // The two labels are still in the square: still nothing by itself.
  await page.waitForTimeout(2500);
  await expect(takeSheet(page)).toHaveCount(0);
  expect(await quantityOf(app, first.item)).toBe(4);
  expect(await quantityOf(app, second.item)).toBe(5);
  await app.check();
});
