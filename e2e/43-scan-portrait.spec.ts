import {
  arrangeScene,
  caption,
  currentScene,
  expectMarkersOnCodes,
  expectTargets,
  markerOf,
  quantityOf,
  shot,
} from "./support/scan-scene";
import { expectGreenToast, takeConfirm, takeSheet } from "./support/take-out";
import { expect, test } from "./support/test";

/**
 * Flow 43: a phone held upright (scene "portrait"). The clip is 720 x 1280;
 * with the app's request for a 1920 x 1080 picture Chrome centre-crops such a
 * file to 720 x 1080 (the top and bottom 100 px of the clip are never seen),
 * so the page gets a picture taller than wide, as an iPhone gives. One label is
 * near the top of the screen and one near the bottom, both outside the square.
 * Only the centred square of the picture used to be read, so the top and bottom
 * of the screen showed labels that never got a marker. Phone size, Take out.
 */

test("a label near the top and one near the bottom of the screen get markers, and a tap opens the one at the top, and its button takes it (S6)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  await app.signIn("/inventory");
  const [top, bottom] = await arrangeScene(app, scene);
  if (!top || !bottom) throw new Error("two items are needed");

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  await expectMarkersOnCodes(page, scene, scene.codes);
  await expectTargets(page, scene, scene.codes);
  await expect(caption(page)).toContainText(
    "2 labels outside the square. Move one into the square, or tap the one you want.",
  );
  await shot(page, "portrait");

  // They really are at the top and the bottom of the screen.
  const stage = await page.evaluate(() => {
    const rect = document.querySelector("video")?.getBoundingClientRect();
    return { top: rect?.top ?? 0, height: rect?.height ?? 0 };
  });
  const topBox = await markerOf(page, "SCANT1").boundingBox();
  const bottomBox = await markerOf(page, "SCANT2").boundingBox();
  if (!topBox || !bottomBox) throw new Error("no markers");
  expect(topBox.y + topBox.height / 2 - stage.top).toBeLessThan(
    stage.height * 0.2,
  );
  expect(bottomBox.y + bottomBox.height / 2 - stage.top).toBeGreaterThan(
    stage.height * 0.8,
  );

  // Neither is in the square: nothing is taken by itself.
  await page.waitForTimeout(2500);
  expect(await quantityOf(app, top.item)).toBe(5);
  expect(await quantityOf(app, bottom.item)).toBe(5);

  // A tap on the one at the top opens its sheet and not the other's; the sheet's button takes it.
  await markerOf(page, "SCANT1").click();
  const sheet = takeSheet(page);
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText(top.name);
  expect(await quantityOf(app, top.item)).toBe(5);
  expect(await quantityOf(app, bottom.item)).toBe(5);
  await takeConfirm(sheet).click();
  await expectGreenToast(page, `Removed 1 ${top.name} M3×5. 4 left.`, {
    undo: 44,
  });
  expect(await quantityOf(app, top.item)).toBe(4);
  expect(await quantityOf(app, bottom.item)).toBe(5);
  await app.check();
});

test("the empty parts of the controls row do not take a tap meant for a code under them (S9h)", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  // The headless camera has no torch, so the row ends in an empty spacer where the torch would be.
  await expect(
    page.locator("[data-scan-controls] > span.size-11"),
  ).toBeVisible();
  const answers = await page.evaluate(() => {
    const row = document.querySelector("[data-scan-controls]");
    if (!row) return null;
    const spacer = row.lastElementChild;
    const rect = spacer?.getBoundingClientRect();
    if (!rect) return null;
    const hit = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    return {
      insideRow: hit ? row.contains(hit) : false,
      width: rect.width,
    };
  });
  expect(answers, "the row and its spacer").not.toBeNull();
  expect(answers?.width).toBeGreaterThan(0);
  expect(answers?.insideRow, "the empty spacer takes the tap").toBe(false);
  await app.check();
});
