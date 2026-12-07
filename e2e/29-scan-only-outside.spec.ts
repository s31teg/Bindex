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
 * Flow 29: the only label in view is outside the scanner's square (scene
 * "only-outside"). Nothing is taken by itself; its marker is there, more
 * quietly than a found one, and a tap opens it. Phone and desktop sizes.
 */

test("a label outside the square is not taken by itself, and a tap on its marker opens it (d)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  const violations = await trackCspViolations(page);
  await app.signIn("/inventory");
  const [only] = await arrangeScene(app, scene);
  if (!only) throw new Error("an item is needed");

  await app.visit("/scan");
  await expect(markerOf(page, "SCAND1")).toBeVisible({ timeout: 30_000 });
  await expect(markerOf(page, "SCAND1")).toHaveAttribute(
    "data-marker-role",
    "outside",
  );
  await expect(caption(page)).toContainText(
    "Label SCAND1 is outside the square. Move it into the square, or tap it.",
  );
  await shot(page, "only-outside");
  await page.waitForTimeout(3000);
  await expect(page.getByRole("dialog", { name: "Found it" })).toHaveCount(0);

  await markerOf(page, "SCAND1").click();
  const sheet = page.getByRole("dialog", { name: "Found it" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText(only.name);
  await expect(sheet.getByRole("link", { name: "Open item" })).toHaveAttribute(
    "href",
    "/i/SCAND1?from=%2Fscan",
  );
  await app.check();
  expect(violations, "Content-Security-Policy violations").toEqual([]);
});

test("in Take out a label outside the square removes nothing until it is tapped and the sheet's button is pressed (d, g)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  await app.signIn("/inventory");
  const [only] = await arrangeScene(app, scene);
  if (!only) throw new Error("an item is needed");

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  await expect(markerOf(page, "SCAND1")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(3000);
  await expect(takeSheet(page)).toHaveCount(0);
  expect(await quantityOf(app, only.item)).toBe(5);
  // A tap opens its sheet and takes nothing; the sheet's button removes one.
  await markerOf(page, "SCAND1").click();
  const sheet = takeSheet(page);
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText(only.name);
  expect(await quantityOf(app, only.item)).toBe(5);
  await takeConfirm(sheet).click();
  await expectGreenToast(page, `Removed 1 ${only.name} M3×5. 4 left.`, {
    undo: 44,
  });
  expect(await quantityOf(app, only.item)).toBe(4);
  await app.check();
});

test("the marker sits on the code and its target is at least 44 x 44 px (e, f)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  await app.signIn("/inventory");
  await arrangeScene(app, scene);
  await app.visit("/scan");
  await expectMarkersOnCodes(page, scene, scene.codes);
  await expectTargets(page, scene, scene.codes);
  await app.check();
});
