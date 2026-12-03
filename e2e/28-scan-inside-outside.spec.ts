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
import { expect, test } from "./support/test";

/**
 * Flow 28: one label inside the scanner's square and one outside it (scene
 * "inside-outside"). The one inside is taken by itself; the one outside is
 * marked, never taken by itself, and a tap takes it. Phone and desktop sizes.
 */

test("the label inside the square is taken, the one outside is not (c)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  const violations = await trackCspViolations(page);
  await app.signIn("/inventory");
  const [inside, outside] = await arrangeScene(app, scene);
  if (!inside || !outside) throw new Error("two items are needed");

  await app.visit("/scan");
  const sheet = page.getByRole("dialog", { name: "Found it" });
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  await expect(sheet).toContainText(inside.name);
  await expect(sheet).not.toContainText(outside.name);
  await expect(sheet.getByRole("link", { name: "Open item" })).toHaveAttribute(
    "href",
    "/i/SCANC1?from=%2Fscan",
  );
  await app.check();
  expect(violations, "Content-Security-Policy violations").toEqual([]);
});

test("in Take out only the label inside is removed, once, while both stay in view (c)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  await app.signIn("/inventory");
  const [inside, outside] = await arrangeScene(app, scene);
  if (!inside || !outside) throw new Error("two items are needed");

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  await expect(page.getByText(`Removed 1 ${inside.name}`)).toBeVisible({
    timeout: 30_000,
  });
  // The inside marker is the found one; the other is outside, and the caption says so.
  await expect(markerOf(page, "SCANC1")).toHaveAttribute(
    "data-marker-role",
    "found",
  );
  await expect(markerOf(page, "SCANC2")).toHaveAttribute(
    "data-marker-role",
    "outside",
  );
  // It was taken, so the caption says that and how to take another, not "Found label" again.
  await expect(caption(page)).toContainText(
    "One taken from label SCANC1. To take another, tap it after a moment, or take it out of the picture for 4 seconds and bring it back.",
  );
  // The found marker has a shape of its own (corner brackets), so colour is not the only difference.
  await expect(page.locator('[data-marker-brackets="SCANC1"]')).toHaveCount(1);
  await expect(page.locator('[data-marker-brackets="SCANC2"]')).toHaveCount(0);
  await shot(page, "inside-outside");

  // Both stay in view for a few seconds: no second removal, and none for the outside label.
  await page.waitForTimeout(3500);
  expect(await quantityOf(app, inside.item)).toBe(4);
  expect(await quantityOf(app, outside.item)).toBe(5);

  // A tap on the outside marker takes that label.
  await markerOf(page, "SCANC2").click();
  await expect(page.getByText(`Removed 1 ${outside.name}`)).toBeVisible();
  expect(await quantityOf(app, outside.item)).toBe(4);
  expect(await quantityOf(app, inside.item)).toBe(4);
  await app.check();
});

test("the markers sit on both codes and every target is at least 44 x 44 px (e, f)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  await app.signIn("/inventory");
  await arrangeScene(app, scene);
  // Take out keeps the page free of the sheet, so the markers stay.
  await app.visit("/scan?mode=take-out");
  await expectMarkersOnCodes(page, scene, scene.codes);
  await expectTargets(page, scene, scene.codes);
  await app.check();
});
