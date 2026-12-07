import { cell, createBox } from "./support/data";
import {
  codeField,
  makeWorld,
  readerScan,
  settled,
  typeCode,
  withoutCamera,
} from "./support/put-away";
import {
  consumed,
  escapeTake,
  expectGreenToast,
  openTakeOut,
  popupRegion,
  quantityAt,
  takeChips,
  takeConfirm,
  takeSheet,
} from "./support/take-out";
import { expect, test } from "./support/test";

/**
 * Flow 63 on a desktop (1440 x 900, no camera): Take out's sheet is a centred dialog of at most 440 px; its button is
 * 52 px; the chips wrap; a take closes it and the green pop-up stands 8 px above the bottom edge (there is no tab bar
 * from 1024 px) with its Undo; Escape closes it and focus goes to the emptied typed field.
 */

test.beforeEach(async ({ page }) => {
  await withoutCamera(page);
});

test("the sheet is a centred dialog of at most 440 px with a 52 px button; two places wrap as chips and the other can be chosen; the take closes it and the green pop-up stands 8 px above the bottom edge with a working Undo", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const other = await createBox(app.api, {
    name: `Box2 ${world.id}`,
    rows: 1,
    cols: 2,
    parentId: world.room.id,
  });
  const place = cell(other, "A1");
  await app.api.post("/api/v1/stock/adjust", {
    itemId: world.insert.id,
    locationId: place.id,
    delta: 40,
    reason: "receive",
  });
  await openTakeOut(app);
  await typeCode(page, world.insert.code);
  const sheet = takeSheet(page);
  await expect(sheet).toBeVisible();
  await settled(sheet);

  const box = await sheet.boundingBox();
  expect(box?.width, "the dialog's width").toBeLessThanOrEqual(440.5);
  expect(box?.width).toBeGreaterThan(300);
  const centre = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  expect(centre, "centred on the page").toBeCloseTo(720, -1);
  const button = await takeConfirm(sheet).boundingBox();
  expect(button?.height, "the button's height").toBeCloseTo(52, 0);
  const footer = await sheet.locator("[data-modal-footer]").boundingBox();
  // About 89 px: 12 + 52 + 24 and the rule (the footer is 8 px taller than on a phone from 768 px).
  expect(footer?.height, "the footer's height").toBeGreaterThan(86);
  expect(footer?.height).toBeLessThan(92);

  // Two places: the chips, and the other one chosen.
  const chips = sheet.getByRole("group", { name: "Where it comes from" });
  await expect(takeChips(sheet)).toBeVisible();
  await expect(
    chips.getByRole("button", { name: `Box ${world.id} / B2, 132` }),
  ).toHaveAttribute("aria-pressed", "true");
  const away = chips.getByRole("button", {
    name: `Box2 ${world.id} / A1, 40`,
  });
  await away.click();
  await expect(away).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.getByText("in A1 now")).toBeVisible();
  await sheet
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("2");
  await expect(takeConfirm(sheet)).toHaveText("Take out 2");
  await takeConfirm(sheet).click();

  await expect(takeSheet(page)).toHaveCount(0);
  const text = `Removed 2 ${world.insertName}. 170 left.`;
  await expectGreenToast(page, text, { undo: 44 });
  const bar = popupRegion(page).locator("> div");
  // The pop-up slides in for 200 ms: measure where it stays.
  await bar.evaluate((el) =>
    Promise.all(el.getAnimations().map((animation) => animation.finished)),
  );
  const popup = await bar.boundingBox();
  expect(popup?.width, "the pop-up's width").toBeLessThanOrEqual(448.5);
  expect((popup?.x ?? 0) + (popup?.width ?? 0) / 2, "centred").toBeCloseTo(
    720,
    -1,
  );
  expect(
    900 - ((popup?.y ?? 0) + (popup?.height ?? 0)),
    "8 px above the bottom edge",
  ).toBeCloseTo(8, 0);
  expect((await consumed(app, world.insert)).map((m) => m.delta)).toEqual([-2]);
  expect(await quantityAt(app, world.insert, place.id)).toBe(38);
  // The typed field is empty and has focus again.
  await expect(codeField(page)).toBeFocused();
  await expect(codeField(page)).toHaveValue("");

  await popupRegion(page).getByRole("button", { name: "Undo" }).click();
  await expectGreenToast(page, `Put back 2 ${world.insertName}. 172 left.`, {
    undo: false,
  });
  expect(await quantityAt(app, world.insert, place.id)).toBe(40);
});

test("Escape closes the sheet, takes nothing, and focus goes to the emptied typed field", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  await openTakeOut(app);
  await typeCode(page, world.insert.code);
  await expect(takeSheet(page)).toBeVisible();
  await escapeTake(page);
  await expect(codeField(page)).toBeFocused();
  await expect(codeField(page)).toHaveValue("");
  expect(await consumed(app, world.insert)).toEqual([]);
});

test("after Undo on the pop-up, focus is in the typed field: a hand-held reader's next code, with no click first, opens the sheet", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  await openTakeOut(app);
  await typeCode(page, world.insert.code);
  const sheet = takeSheet(page);
  await expect(sheet).toBeVisible();
  await settled(sheet);
  await takeConfirm(sheet).click();
  await expectGreenToast(page, `Removed 1 ${world.insertName}. 131 left.`, {
    undo: 44,
  });
  await popupRegion(page).getByRole("button", { name: "Undo" }).click();
  await expectGreenToast(page, `Put back 1 ${world.insertName}. 132 left.`, {
    undo: false,
  });
  await expect(codeField(page)).toBeFocused();

  // The reader's keys land in the typed field and its Enter opens the sheet again; nothing is taken by it.
  await readerScan(page, world.insert.code);
  await expect(takeSheet(page)).toBeVisible();
  await settled(takeSheet(page));
  expect((await consumed(app, world.insert)).map((m) => m.delta)).toEqual([-1]);
});
