import type { Page } from "@playwright/test";
import { cell, createBox, createItem } from "./support/data";
import {
  alertIn,
  blurEverything,
  codeField,
  expectNotGreen,
  ledgerOf,
  makeWorld,
  type PutWorld,
  readerScan,
  settled,
  typeCode,
  typeCodeEnter,
  withoutCamera,
} from "./support/put-away";
import {
  consumed,
  countActions,
  escapeTake,
  expectGreenToast,
  keyOf,
  makeBolt,
  openTakeOut,
  popupRegion,
  pressAt,
  presses,
  quantityAt,
  takeChips,
  takeConfirm,
  takeSheet,
  takeStatus,
  totalOf,
} from "./support/take-out";
import { expect, test } from "./support/test";

/**
 * Flow 63: Take out asks how many, on a phone (390 x 844) with typed codes and no camera. A reading of a label (here a
 * typed code or a hand-held reader's scan) only opens a sheet: the part, the place it comes from, and a number that
 * starts at 1. Nothing is removed until its one button is pressed; the press removes exactly the number shown from
 * exactly the place shown, the sheet closes at once, and a green pop-up with Undo says what was removed. The camera,
 * the tap on a marker and a photo open the same sheet (flows 17, 27 to 30 and 40 to 43). Every item, place and code is
 * made for its test; what was taken is read back from the API's ledger.
 */

test.beforeEach(async ({ page }) => {
  await withoutCamera(page);
});

/** Types the code of `item`, and waits until its Take out sheet has come in. */
async function openSheetFor(page: Page, code: string) {
  await typeCode(page, code);
  const sheet = takeSheet(page);
  await expect(sheet).toBeVisible();
  await settled(sheet);
  return sheet;
}

/** Holds the first POST that `matches` until `release()`; `seen()` says when it has come. */
async function holdPost(
  page: Page,
  matches: (body: string) => boolean,
  then: "continue" | "abort" = "continue",
) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = false;
  await page.route("**/scan**", async (route) => {
    const request = route.request();
    if (
      !held &&
      request.method() === "POST" &&
      matches(request.postData() ?? "")
    ) {
      held = true;
      await gate;
      if (then === "abort") await route.abort();
      else await route.continue();
      return;
    }
    await route.continue();
  });
  return { release, seen: () => held };
}

/**
 * Another sheet opens over the page, as the scanner's own sheets do (the pop-up is drawn beneath a sheet and may not be
 * seen): a native modal dialog is all the app looks for. Without a camera the scanner has no sheet of its own that
 * opens while a request is waiting (a lookup is queued behind it), so the test opens one.
 */
async function coverWithASheet(page: Page) {
  await page.evaluate(() => {
    const sheet = document.createElement("dialog");
    sheet.id = "test-cover";
    sheet.textContent = "Another sheet";
    document.body.append(sheet);
    sheet.showModal();
  });
}

/** The sheet that covered the page is closed. */
async function uncover(page: Page) {
  await page.evaluate(() => {
    const sheet = document.getElementById("test-cover");
    if (sheet instanceof HTMLDialogElement) sheet.close();
    sheet?.remove();
  });
}

/** A press of Take out: the request carries the press's key. */
const isPress = (body: string) => body.includes('"key"');
/** An Undo from a pop-up. */
const isUndo = (body: string) => body.includes('"movementId"');

/** A second place that holds some of the insert: Bag-like compartment A1 of a second box, with 40. */
async function insertAlsoIn(
  app: Parameters<typeof makeWorld>[0],
  world: PutWorld,
  quantity = 40,
) {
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
    delta: quantity,
    reason: "receive",
  });
  return { box: other, place, short: `Box2 ${world.id} / A1` };
}

test("a typed code opens the sheet at 1 and takes nothing; the press takes the number shown, the sheet closes, the green pop-up says it, and the field is empty and has focus", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);

  await expect(
    sheet.getByRole("link", { name: `Open ${world.insertName}` }),
  ).toHaveAttribute("href", `/i/${world.insert.code}?from=%2Fscan`);
  await expect(sheet.getByText("Comes from", { exact: true })).toBeVisible();
  await expect(sheet.getByText("in B2 now")).toBeVisible();
  await expect(sheet.locator(".type-qty", { hasText: "132" })).toBeVisible();
  const amount = sheet.getByRole("spinbutton", {
    name: "How many to take out",
  });
  await expect(amount).toHaveValue("1");
  await expect(
    sheet.getByRole("button", { name: "One fewer" }),
  ).toHaveAttribute("aria-disabled", "true");
  await expect(takeChips(sheet)).toHaveCount(0);
  await expect(takeConfirm(sheet)).toHaveText("Take out 1");
  // A reading wrote nothing.
  expect((await ledgerOf(app, world.insert)).map((m) => m.reason)).toEqual([
    "initial",
  ]);

  await sheet.getByRole("button", { name: "One more" }).click();
  await sheet.getByRole("button", { name: "One more" }).click();
  await expect(amount).toHaveValue("3");
  await expect(takeConfirm(sheet)).toHaveText("Take out 3");
  await takeConfirm(sheet).click();

  await expect(takeSheet(page)).toHaveCount(0);
  await expectGreenToast(page, `Removed 3 ${world.insertName}. 129 left.`, {
    undo: 44,
  });
  expect((await consumed(app, world.insert)).map((m) => m.delta)).toEqual([-3]);
  expect(await quantityAt(app, world.insert, cell(world.box, "B2").id)).toBe(
    129,
  );
  // The typed field is empty and has focus again, so the next code (or a reader's scan) goes into it whole.
  await expect(codeField(page)).toHaveValue("");
  await expect(codeField(page)).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Find", exact: true }),
  ).toBeDisabled();
});

test("the pop-up's Undo puts all of them back and says so in green without an Undo; the part is as it was", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  await sheet
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("3");
  await takeConfirm(sheet).click();
  await expectGreenToast(page, `Removed 3 ${world.insertName}. 129 left.`, {
    undo: 44,
  });

  await popupRegion(page).getByRole("button", { name: "Undo" }).click();
  await expectGreenToast(page, `Put back 3 ${world.insertName}. 132 left.`, {
    undo: false,
  });
  // The pop-up's button went with the pop-up: focus is back in the typed field, where a reader's next scan goes.
  await expect(codeField(page)).toBeFocused();
  expect((await ledgerOf(app, world.insert)).map((m) => m.delta)).toEqual([
    3, -3, 132,
  ]);
  expect(await totalOf(app, world.insert)).toBe(132);

  const again = await openSheetFor(page, world.insert.code);
  await expect(again.getByText("in B2 now")).toBeVisible();
  await expect(again.locator(".type-qty", { hasText: "132" })).toBeVisible();
});

test("a bagged part steps by one piece, not by the bag", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  await sheet.getByRole("button", { name: "One more" }).click();
  await expect(
    sheet.getByRole("spinbutton", { name: "How many to take out" }),
  ).toHaveValue("2");
  await expect(takeConfirm(sheet)).toHaveText("Take out 2");
});

test("a tap in the number field selects the number, in WebKit too: the first digit typed replaces it; a later tap in the focused field places the caret", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  const amount = sheet.getByRole("spinbutton", {
    name: "How many to take out",
  });
  await expect(amount).toHaveValue("1");
  await amount.tap();
  await expect
    .poll(() =>
      amount.evaluate((el: HTMLInputElement) => [
        el.selectionStart,
        el.selectionEnd,
      ]),
    )
    .toEqual([0, 1]);
  await page.keyboard.type("5");
  await expect(amount).toHaveValue("5");
  await expect(takeConfirm(sheet)).toHaveText("Take out 5");

  // The field has focus now: a second tap places the caret, so a digit typed joins the number.
  await amount.tap();
  await page.keyboard.type("3");
  await expect(amount).toHaveValue(/^(53|35)$/);
  await expect(takeConfirm(sheet)).toHaveText(/^Take out (53|35)$/);
});

test("a typed number is the number taken; one out of range stays as typed, also when the field is left, and a press on the unavailable button sends nothing", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const posts = countActions(page);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  const amount = sheet.getByRole("spinbutton", {
    name: "How many to take out",
  });

  await amount.fill("5");
  await expect(takeConfirm(sheet)).toHaveText("Take out 5");

  await amount.fill("999");
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(alertIn(sheet, "Enter an amount from 1 to 132.")).toBeVisible();
  await expect(takeConfirm(sheet)).toHaveText("Take out");
  await expect(takeConfirm(sheet)).toHaveAttribute("aria-disabled", "true");
  // A person's press: the pointer goes down on the button and the field loses focus before the click lands.
  await pressAt(takeConfirm(sheet));
  await page.waitForTimeout(1500);
  expect(presses(posts), "no request carried a number").toEqual([]);
  await expect(amount).toHaveValue("999");
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(alertIn(sheet, "Enter an amount from 1 to 132.")).toBeVisible();
  expect(await consumed(app, world.insert)).toEqual([]);

  // Leaving the field by Tab holds the number the same way.
  await amount.focus();
  await page.keyboard.press("Tab");
  await expect(amount).toHaveValue("999");
  await expect(amount).toHaveAttribute("aria-invalid", "true");

  await amount.fill("5");
  await expect(takeConfirm(sheet)).toHaveText("Take out 5");
  await takeConfirm(sheet).click();
  await expectGreenToast(page, `Removed 5 ${world.insertName}. 127 left.`, {
    undo: 44,
  });
  expect(presses(posts)).toHaveLength(1);
  expect(presses(posts)[0]?.body).toContain('"amount":5');
  expect((await consumed(app, world.insert)).map((m) => m.delta)).toEqual([-5]);
});

test("at what is there, one more is unavailable; at one, one fewer is", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const pair = await createItem(app.api, {
    name: `Washer ${world.id}`,
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 2 },
  });
  await openTakeOut(app);
  const sheet = await openSheetFor(page, pair.code);
  const more = sheet.getByRole("button", { name: "One more" });
  const fewer = sheet.getByRole("button", { name: "One fewer" });
  await expect(fewer).toHaveAttribute("aria-disabled", "true");
  await expect(more).not.toHaveAttribute("aria-disabled", "true");
  await more.click();
  await expect(
    sheet.getByRole("spinbutton", { name: "How many to take out" }),
  ).toHaveValue("2");
  await expect(more).toHaveAttribute("aria-disabled", "true");
  await expect(fewer).not.toHaveAttribute("aria-disabled", "true");
  await expect(takeConfirm(sheet)).toHaveText("Take out 2");
});

test("none there: the reason is beside the button from the start, a press makes it the alert, and nothing is sent", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const empty = await createItem(app.api, {
    name: `Empty ${world.id}`,
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 0 },
  });
  const posts = countActions(page);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, empty.code);
  const reason = `There are none in Box ${world.id} / A1 to take out.`;
  await expect(takeStatus(sheet)).toHaveText(reason);
  await expect(takeStatus(sheet)).toHaveAttribute("role", "status");
  await expectNotGreen(takeStatus(sheet));
  await expect(sheet.getByRole("spinbutton")).toHaveCount(0);
  await expect(takeConfirm(sheet)).toHaveText("Take out");
  await expect(takeConfirm(sheet)).toHaveAttribute("aria-disabled", "true");

  const before = presses(posts).length;
  await pressAt(takeConfirm(sheet));
  await expect(alertIn(sheet, reason)).toBeVisible();
  await expect(takeStatus(sheet)).toBeFocused();
  await page.waitForTimeout(1000);
  expect(presses(posts)).toHaveLength(before);
});

test("an archived part: the sheet says so, keeps its button, has no chips, and a press only says it again", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const old = await createItem(app.api, {
    name: `Old washer ${world.id}`,
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 4 },
  });
  await app.api.post(`/api/v1/items/${old.id}/archive`);
  const posts = countActions(page);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, old.code);
  const reason = `Old washer ${world.id} is archived. Restore it from its page to take stock out.`;
  await expect(takeStatus(sheet)).toHaveText(reason);
  await expect(takeChips(sheet)).toHaveCount(0);
  await expect(sheet.getByRole("spinbutton")).toHaveCount(0);
  await expect(takeConfirm(sheet)).toHaveAttribute("aria-disabled", "true");
  const before = presses(posts).length;
  await pressAt(takeConfirm(sheet));
  await expect(alertIn(sheet, reason)).toBeVisible();
  await page.waitForTimeout(1000);
  expect(presses(posts)).toHaveLength(before);
  expect(await consumed(app, old)).toEqual([]);
});

test("the answer of a press is lost: the sheet says it may or may not have been taken, locks the number, and the second press sends the same key and takes it once", async ({
  app,
  page,
}) => {
  // The first answer is thrown away on purpose, and the browser logs that.
  app.allowConsoleError(/Failed to load resource|net::ERR/);
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const posts = countActions(page);
  let lost = false;
  await page.route("**/scan**", async (route) => {
    const request = route.request();
    if (
      request.method() === "POST" &&
      isPress(request.postData() ?? "") &&
      !lost
    ) {
      lost = true;
      // The server does it, and the phone never hears.
      await route.fetch();
      await route.abort();
      return;
    }
    await route.continue();
  });
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  await takeConfirm(sheet).click();

  const words =
    "Could not reach Bindex. It may or may not have been taken. Press Take out again: within two minutes it is not taken twice.";
  await expect(alertIn(sheet, words)).toBeVisible();
  await expect(
    sheet.getByRole("spinbutton", { name: "How many to take out" }),
  ).toBeDisabled();
  await expect(
    sheet.getByText(
      "Kept as it was until Bindex answers, so it is not taken twice.",
    ),
  ).toBeVisible();
  expect(await totalOf(app, world.insert), "it was already taken").toBe(131);

  await takeConfirm(sheet).click();
  await expect(takeSheet(page)).toHaveCount(0);
  await expectGreenToast(page, `Removed 1 ${world.insertName}. 131 left.`, {
    undo: 44,
  });
  expect(await totalOf(app, world.insert), "taken once, not twice").toBe(131);
  expect(presses(posts)).toHaveLength(2);
  expect(keyOf(presses(posts)[1]?.body ?? "")).toBe(
    keyOf(presses(posts)[0]?.body ?? ""),
  );
  expect((await consumed(app, world.insert)).map((m) => m.delta)).toEqual([-1]);
});

test("the answer of a press is lost and the take is put back meanwhile: the same press is refused in words and writes nothing, and the press after it takes again", async ({
  app,
  page,
}) => {
  app.allowConsoleError(/Failed to load resource|net::ERR/);
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const posts = countActions(page);
  let lost = false;
  await page.route("**/scan**", async (route) => {
    const request = route.request();
    if (
      request.method() === "POST" &&
      isPress(request.postData() ?? "") &&
      !lost
    ) {
      lost = true;
      // The server does it, and the phone never hears.
      await route.fetch();
      await route.abort();
      return;
    }
    await route.continue();
  });
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  const amount = sheet.getByRole("spinbutton", {
    name: "How many to take out",
  });
  await amount.fill("2");
  await takeConfirm(sheet).click();
  await expect(
    alertIn(sheet, /It may or may not have been taken/),
  ).toBeVisible();
  expect(await totalOf(app, world.insert), "it was taken").toBe(130);

  // Someone puts it back (the part's page, here the API) before the press is made again.
  const movement = (
    await app.api.get<{ items: { id: number; reason: string }[] }>(
      `/api/v1/items/${world.insert.id}/movements?limit=5`,
    )
  ).items.find((m) => m.reason === "consume");
  await app.api.post(`/api/v1/stock/movements/${movement?.id}/undo`);
  expect(await totalOf(app, world.insert)).toBe(132);

  // The same press, with the same key: it is not answered as taken, and nothing is written.
  await takeConfirm(sheet).click();
  await expect(
    alertIn(
      sheet,
      "Those were put back since. Press Take out again to take them.",
    ),
  ).toBeVisible();
  await expect(takeSheet(page)).toBeVisible();
  await expect(amount).toHaveValue("2");
  await expect(amount).toBeEnabled();
  await expect(popupRegion(page)).not.toContainText("Removed");
  expect(presses(posts)).toHaveLength(2);
  expect(keyOf(presses(posts)[1]?.body ?? "")).toBe(
    keyOf(presses(posts)[0]?.body ?? ""),
  );
  expect(
    (await ledgerOf(app, world.insert)).map((m) => m.delta),
    "nothing was written",
  ).toEqual([2, -2, 132]);

  // The next press is a new take with a new key.
  await takeConfirm(sheet).click();
  await expectGreenToast(page, `Removed 2 ${world.insertName}. 130 left.`, {
    undo: 44,
  });
  expect(presses(posts)).toHaveLength(3);
  expect(keyOf(presses(posts)[2]?.body ?? "")).not.toBe(
    keyOf(presses(posts)[0]?.body ?? ""),
  );
  expect(
    (await ledgerOf(app, world.insert)).map((m) => m.delta),
    "taken, put back, taken",
  ).toEqual([-2, 2, -2, 132]);
  expect(await totalOf(app, world.insert)).toBe(130);
});

test("fewer there than asked: the press is refused with the count, the sheet draws itself again at what is there, and the next press takes that", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  await sheet
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("3");
  await expect(takeConfirm(sheet)).toHaveText("Take out 3");
  // Another device takes 130 while the sheet is open.
  await app.api.post("/api/v1/stock/adjust", {
    itemId: world.insert.id,
    locationId: cell(world.box, "B2").id,
    delta: -130,
    reason: "consume",
  });

  await takeConfirm(sheet).click();
  await expect(
    alertIn(sheet, `Only 2 in Shop ${world.id} / Box ${world.id} / B2`),
  ).toBeVisible();
  await expect(sheet.locator(".type-qty", { hasText: /^2$/ })).toBeVisible();
  await expect(sheet.getByText("in B2 now")).toBeVisible();
  await expect(takeConfirm(sheet)).toHaveText("Take out 2");
  expect(await totalOf(app, world.insert)).toBe(2);

  await takeConfirm(sheet).click();
  await expectGreenToast(page, `Removed 2 ${world.insertName}. None left.`, {
    undo: 44,
  });
  expect(await totalOf(app, world.insert)).toBe(0);
});

test("a hand-held reader: its scan while the sheet is open is a notice and no lookup; after a take the emptied field takes the next scan whole and opens that part's sheet; with nothing focused and no sheet it does nothing", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const bolt = await makeBolt(app, world);
  const posts = countActions(page);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);

  // (a) With the sheet open and focus on its title: a notice in ink, and no request.
  await sheet.locator("h2").focus();
  const lookups = posts.length;
  await readerScan(page, bolt.item.code);
  await expect(takeStatus(sheet)).toHaveText(
    `Scanned ${bolt.item.code}. Take out or close this one first.`,
  );
  await expectNotGreen(takeStatus(sheet));
  await page.waitForTimeout(800);
  expect(posts.length, "a scan while the sheet is open sends nothing").toBe(
    lookups,
  );
  expect(await consumed(app, bolt.item)).toEqual([]);

  // (b) The press: the sheet closes and the field is empty and focused; the reader's scan goes into it whole.
  await takeConfirm(sheet).click();
  await expectGreenToast(page, `Removed 1 ${world.insertName}. 131 left.`, {
    undo: 44,
  });
  await expect(codeField(page)).toBeFocused();
  await expect(codeField(page)).toHaveValue("");
  await readerScan(page, bolt.item.code);
  const next = takeSheet(page);
  await expect(next).toBeVisible();
  await expect(
    next.getByRole("link", { name: `Open ${bolt.name}` }),
  ).toBeVisible();
  // Opening it took nothing.
  expect(await consumed(app, bolt.item)).toEqual([]);
  await takeConfirm(next).click();
  await expectGreenToast(page, `Removed 1 ${bolt.name}. 9 left.`, { undo: 44 });
  expect((await consumed(app, world.insert)).map((m) => m.delta)).toEqual([-1]);
  expect((await consumed(app, bolt.item)).map((m) => m.delta)).toEqual([-1]);
  await expect(codeField(page)).toBeFocused();
  await expect(codeField(page)).toHaveValue("");

  // (c) Nothing focused and no sheet open: Take out has no reader hook, so nothing is sent and no sheet opens.
  await blurEverything(page);
  const before = posts.length;
  await readerScan(page, world.insert.code);
  await page.waitForTimeout(1000);
  expect(posts.length).toBe(before);
  await expect(takeSheet(page)).toHaveCount(0);
});

test("focus: the title when the sheet opens, the button when it is pressed, the status line after a refusal, and the emptied typed field after a take or Escape; the pop-up never takes it", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  await expect(sheet.locator("h2")).toBeFocused();

  // After a refusal the status line holds focus: take more than there is by emptying the place first.
  await sheet
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("3");
  await app.api.post("/api/v1/stock/adjust", {
    itemId: world.insert.id,
    locationId: cell(world.box, "B2").id,
    delta: -131,
    reason: "consume",
  });
  await takeConfirm(sheet).click();
  await expect(alertIn(sheet, /^Only 1 in /)).toBeVisible();
  await expect(takeStatus(sheet)).toBeFocused();

  // The press lands focus on the button, and the pop-up never takes it.
  const hold = await holdPost(page, isPress);
  await expect(takeConfirm(sheet)).toHaveText("Take out 1");
  await takeConfirm(sheet).click();
  await expect(takeConfirm(sheet)).toContainText("Taking out");
  await expect(takeConfirm(sheet)).toBeFocused();
  hold.release();
  await expectGreenToast(page, `Removed 1 ${world.insertName}. None left.`, {
    undo: 44,
  });
  await expect(codeField(page)).toBeFocused();
  expect(
    await page.evaluate(
      () => !!document.activeElement?.closest("[data-toast-box]"),
    ),
    "the pop-up is not focused",
  ).toBe(false);

  // Escape closes a sheet and focus goes to the emptied typed field as well.
  const other = await openSheetFor(page, world.insert.code);
  await expect(other).toBeVisible();
  await escapeTake(page);
  await expect(codeField(page)).toBeFocused();
  await expect(codeField(page)).toHaveValue("");
});

test("leaving: the item's link from the sheet goes to the item, and Back does not bring the sheet back", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  await sheet.getByRole("link", { name: `Open ${world.insertName}` }).click();
  await expect(page).toHaveURL(new RegExp(`/i/${world.insert.code}`));
  await page.goBack();
  await expect(codeField(page)).toBeVisible();
  await expect(takeSheet(page)).toHaveCount(0);
});

test("two places: the chips offer each place with its count, the other place can be chosen, the number follows it, and the press takes that number from that place only", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const second = await insertAlsoIn(app, world, 40);
  const bolt = await makeBolt(app, world);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);

  const chips = sheet.getByRole("group", { name: "Where it comes from" });
  await expect(takeChips(sheet)).toBeVisible();
  const home = chips.getByRole("button", {
    name: `Box ${world.id} / B2, 132`,
  });
  const away = chips.getByRole("button", { name: `${second.short}, 40` });
  await expect(home).toHaveAttribute("aria-pressed", "true");
  await expect(away).toHaveAttribute("aria-pressed", "false");
  await expect(
    sheet.getByRole("button", { name: "Another place…" }),
  ).toHaveCount(0);

  await away.click();
  await expect(away).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.getByText("in A1 now")).toBeVisible();
  const amount = sheet.getByRole("spinbutton", {
    name: "How many to take out",
  });
  await amount.fill("40");
  await expect(takeConfirm(sheet)).toHaveText("Take out 40");
  await expect(sheet.getByRole("button", { name: "One more" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await amount.fill("50");
  await expect(alertIn(sheet, "Enter an amount from 1 to 40.")).toBeVisible();
  await amount.fill("3");
  await expect(takeConfirm(sheet)).toHaveText("Take out 3");
  await takeConfirm(sheet).click();

  await expectGreenToast(page, `Removed 3 ${world.insertName}. 169 left.`, {
    undo: 44,
  });
  const taken = await consumed(app, world.insert);
  expect(taken.map((m) => m.delta)).toEqual([-3]);
  expect(taken[0]?.locationPath).toContain(`Box2 ${world.id} / A1`);
  expect(await quantityAt(app, world.insert, second.place.id)).toBe(37);
  expect(await quantityAt(app, world.insert, cell(world.box, "B2").id)).toBe(
    132,
  );

  // A part in one place shows no chips.
  const boltSheet = await openSheetFor(page, bolt.item.code);
  await expect(takeChips(boltSheet)).toHaveCount(0);
});

test("taking all of them says none left; Undo puts them back; the part's sheet then offers one again", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const three = await createItem(app.api, {
    name: `Spacer ${world.id}`,
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 3 },
  });
  const name = `Spacer ${world.id}`;
  await openTakeOut(app);
  const sheet = await openSheetFor(page, three.code);
  await sheet
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("3");
  await takeConfirm(sheet).click();
  await expectGreenToast(page, `Removed 3 ${name}. None left.`, { undo: 44 });
  await popupRegion(page).getByRole("button", { name: "Undo" }).click();
  await expectGreenToast(page, `Put back 3 ${name}. 3 left.`, { undo: false });

  const again = await openSheetFor(page, three.code);
  await expect(again.getByText("in A1 now")).toBeVisible();
  await expect(again.locator(".type-qty", { hasText: "3" })).toBeVisible();
  await expect(takeConfirm(again)).toHaveText("Take out 1");
  await expect(takeConfirm(again)).not.toHaveAttribute("aria-disabled", "true");
});

test("a double click on the button sends one request and takes the number once", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const posts = countActions(page);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  await sheet
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("3");
  await expect(takeConfirm(sheet)).toHaveText("Take out 3");
  await takeConfirm(sheet).dblclick();
  await expectGreenToast(page, `Removed 3 ${world.insertName}. 129 left.`, {
    undo: 44,
  });
  await page.waitForTimeout(800);
  expect(presses(posts)).toHaveLength(1);
  expect((await consumed(app, world.insert)).map((m) => m.delta)).toEqual([-3]);
});

test("a reader's thirteen digits in the focused number field are refused in words and held; nothing is sent", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const posts = countActions(page);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  const amount = sheet.getByRole("spinbutton", {
    name: "How many to take out",
  });
  await amount.click();
  await amount.press("Control+A");
  await readerScan(page, "5012345678900");
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(alertIn(sheet, "Enter an amount from 1 to 132.")).toBeVisible();
  await expect(takeConfirm(sheet)).toHaveText("Take out");
  await expect(takeConfirm(sheet)).toHaveAttribute("aria-disabled", "true");
  await pressAt(takeConfirm(sheet));
  await page.waitForTimeout(1000);
  expect(presses(posts)).toEqual([]);
  expect(await consumed(app, world.insert)).toEqual([]);
  await expect(amount).toHaveAttribute("aria-invalid", "true");
});

test("a take that answers after its sheet was closed is still reported: the green pop-up with Undo comes, the ledger has the one movement, and Undo puts it back", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const hold = await holdPost(page, isPress);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  await sheet
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("2");
  await takeConfirm(sheet).click();
  await expect(takeConfirm(sheet)).toContainText("Taking out");
  expect(hold.seen()).toBe(true);

  await escapeTake(page);
  await expect(takeSheet(page)).toHaveCount(0);
  hold.release();

  await expectGreenToast(page, `Removed 2 ${world.insertName}. 130 left.`, {
    undo: 44,
  });
  expect((await consumed(app, world.insert)).map((m) => m.delta)).toEqual([-2]);
  const again = await openSheetFor(page, world.insert.code);
  await expect(again.locator(".type-qty", { hasText: "130" })).toBeVisible();
  await escapeTake(page);
  // Undo, from the pop-up of the late answer.
  await expectGreenToast(page, `Removed 2 ${world.insertName}. 130 left.`, {
    undo: 44,
  });
  await popupRegion(page).getByRole("button", { name: "Undo" }).click();
  await expectGreenToast(page, `Put back 2 ${world.insertName}. 132 left.`, {
    undo: false,
  });
  expect(await totalOf(app, world.insert)).toBe(132);
});

test("a late take that came while a sheet covered its pop-up keeps its key; Undo on the pop-up ends it: the same press afterwards takes again and the ledger reads minus 2, plus 2, minus 2", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const posts = countActions(page);
  const hold = await holdPost(page, isPress);
  await openTakeOut(app);
  const first = await openSheetFor(page, world.insert.code);
  await first
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("2");
  await takeConfirm(first).click();
  await expect(takeConfirm(first)).toContainText("Taking out");
  expect(hold.seen()).toBe(true);
  await escapeTake(page);
  await expect(takeSheet(page)).toHaveCount(0);
  await coverWithASheet(page);
  hold.release();
  await expect(popupRegion(page)).toContainText(
    `Removed 2 ${world.insertName}. 130 left.`,
  );
  await uncover(page);
  await expectGreenToast(page, `Removed 2 ${world.insertName}. 130 left.`, {
    undo: 44,
  });

  // The person saw it, and pressed Undo.
  await popupRegion(page).getByRole("button", { name: "Undo" }).click();
  await expectGreenToast(page, `Put back 2 ${world.insertName}. 132 left.`, {
    undo: false,
  });
  expect(await totalOf(app, world.insert)).toBe(132);

  // The same part, place and number again is a new take, not the first one answered again.
  const second = await openSheetFor(page, world.insert.code);
  await second
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("2");
  await expect(takeConfirm(second)).toHaveText("Take out 2");
  await takeConfirm(second).click();
  await expectGreenToast(page, `Removed 2 ${world.insertName}. 130 left.`, {
    undo: 44,
  });
  expect(presses(posts)).toHaveLength(2);
  expect(keyOf(presses(posts)[1]?.body ?? "")).not.toBe(
    keyOf(presses(posts)[0]?.body ?? ""),
  );
  expect(
    (await ledgerOf(app, world.insert)).map((m) => m.delta),
    "the ledger, newest first: taken, put back, taken",
  ).toEqual([-2, 2, -2, 132]);
  expect(await totalOf(app, world.insert)).toBe(130);
});

test("a late take that came with nothing over its pop-up spends its key: the person was told, so the same press afterwards is a take of its own", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const posts = countActions(page);
  const hold = await holdPost(page, isPress);
  await openTakeOut(app);
  const first = await openSheetFor(page, world.insert.code);
  await first
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("2");
  await takeConfirm(first).click();
  await expect(takeConfirm(first)).toContainText("Taking out");
  expect(hold.seen()).toBe(true);
  await escapeTake(page);
  await expect(takeSheet(page)).toHaveCount(0);
  hold.release();
  await expectGreenToast(page, `Removed 2 ${world.insertName}. 130 left.`, {
    undo: 44,
  });

  // The person read it and wants two more of the same part from the same place.
  const second = await openSheetFor(page, world.insert.code);
  await expect(second.locator(".type-qty", { hasText: "130" })).toBeVisible();
  await second
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("2");
  await expect(takeConfirm(second)).toHaveText("Take out 2");
  await takeConfirm(second).click();
  await expectGreenToast(page, `Removed 2 ${world.insertName}. 128 left.`, {
    undo: 44,
  });
  expect(presses(posts)).toHaveLength(2);
  expect(keyOf(presses(posts)[1]?.body ?? "")).not.toBe(
    keyOf(presses(posts)[0]?.body ?? ""),
  );
  expect(
    (await consumed(app, world.insert)).map((m) => m.delta),
    "both takes are in the ledger",
  ).toEqual([-2, -2]);
  expect(await totalOf(app, world.insert)).toBe(128);
});

test("closed after a lost answer: the next sheet for the same part, place and number sends the same key, and nothing more is taken", async ({
  app,
  page,
}) => {
  app.allowConsoleError(/Failed to load resource|net::ERR/);
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const posts = countActions(page);
  let lost = false;
  await page.route("**/scan**", async (route) => {
    const request = route.request();
    if (
      request.method() === "POST" &&
      isPress(request.postData() ?? "") &&
      !lost
    ) {
      lost = true;
      await route.fetch();
      await route.abort();
      return;
    }
    await route.continue();
  });
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  await takeConfirm(sheet).click();
  await expect(
    alertIn(sheet, /It may or may not have been taken/),
  ).toBeVisible();
  await escapeTake(page);

  const again = await openSheetFor(page, world.insert.code);
  await expect(again.locator(".type-qty", { hasText: "131" })).toBeVisible();
  await takeConfirm(again).click();
  await expectGreenToast(page, `Removed 1 ${world.insertName}. 131 left.`, {
    undo: 44,
  });
  expect(presses(posts)).toHaveLength(2);
  expect(keyOf(presses(posts)[1]?.body ?? "")).toBe(
    keyOf(presses(posts)[0]?.body ?? ""),
  );
  expect((await consumed(app, world.insert)).map((m) => m.delta)).toEqual([-1]);
});

test("a blocked sheet and a reader's scan: the reason stays, the notice follows it in ink, and the button is still there", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const bolt = await makeBolt(app, world);
  const empty = await createItem(app.api, {
    name: `Empty ${world.id}`,
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 0 },
  });
  await openTakeOut(app);
  const sheet = await openSheetFor(page, empty.code);
  await sheet.locator("h2").focus();
  await readerScan(page, bolt.item.code);
  await expect(takeStatus(sheet)).toHaveText(
    `There are none in Box ${world.id} / A1 to take out. Scanned ${bolt.item.code}. Take out or close this one first.`,
  );
  await expectNotGreen(takeStatus(sheet));
  await expect(takeConfirm(sheet)).toHaveText("Take out");
});

test("none here any more, some elsewhere: the refusal redraws the sheet, the other place is offered, and the number is kept when it is chosen", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const second = await insertAlsoIn(app, world, 40);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  await sheet
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("3");
  await expect(takeConfirm(sheet)).toHaveText("Take out 3");
  // Another device empties the place the sheet shows.
  await app.api.post("/api/v1/stock/adjust", {
    itemId: world.insert.id,
    locationId: cell(world.box, "B2").id,
    delta: -132,
    reason: "consume",
  });

  await takeConfirm(sheet).click();
  await expect(
    alertIn(
      sheet,
      `There are none in Box ${world.id} / B2 to take out. Choose ${second.short} above: it has 40.`,
    ),
  ).toBeVisible();
  const chips = sheet.getByRole("group", { name: "Where it comes from" });
  await expect(
    chips.getByRole("button", { name: `Box ${world.id} / B2, 0` }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(takeConfirm(sheet)).toHaveText("Take out");

  await chips.getByRole("button", { name: `${second.short}, 40` }).click();
  await expect(takeConfirm(sheet)).toHaveText("Take out 3");
  await takeConfirm(sheet).click();
  await expectGreenToast(page, `Removed 3 ${world.insertName}. 37 left.`, {
    undo: 44,
  });
  const taken = (await consumed(app, world.insert)).filter(
    (m) => m.delta === -3,
  );
  expect(taken).toHaveLength(1);
  expect(taken[0]?.locationPath).toContain(`Box2 ${world.id} / A1`);
});

test("a second take while the first pop-up shows: one pop-up, the second part's, and both movements are in the ledger", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const bolt = await makeBolt(app, world);
  await openTakeOut(app);
  const first = await openSheetFor(page, world.insert.code);
  await takeConfirm(first).click();
  await expectGreenToast(page, `Removed 1 ${world.insertName}. 131 left.`, {
    undo: 44,
  });

  const second = await openSheetFor(page, bolt.item.code);
  await takeConfirm(second).click();
  await expectGreenToast(page, `Removed 1 ${bolt.name}. 9 left.`, { undo: 44 });
  await expect(popupRegion(page).locator("> div")).toHaveCount(1);
  expect((await consumed(app, world.insert)).map((m) => m.delta)).toEqual([-1]);
  expect((await consumed(app, bolt.item)).map((m) => m.delta)).toEqual([-1]);
});

test("Undo after the movement was undone elsewhere says it was put back, with the count read again", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  await openTakeOut(app);
  const sheet = await openSheetFor(page, world.insert.code);
  await takeConfirm(sheet).click();
  await expectGreenToast(page, `Removed 1 ${world.insertName}. 131 left.`, {
    undo: 44,
  });
  const movement = (
    await app.api.get<{ items: { id: number; reason: string }[] }>(
      `/api/v1/items/${world.insert.id}/movements?limit=5`,
    )
  ).items.find((m) => m.reason === "consume");
  await app.api.post(`/api/v1/stock/movements/${movement?.id}/undo`);

  await popupRegion(page).getByRole("button", { name: "Undo" }).click();
  await expectGreenToast(page, `Put back 1 ${world.insertName}. 132 left.`, {
    undo: false,
  });
  expect(await totalOf(app, world.insert)).toBe(132);
});

test("every other pop-up stays ink: a lookup that cannot reach Bindex says so in the error pop-up, not in green", async ({
  app,
  page,
}) => {
  app.allowConsoleError(/Failed to load resource|net::ERR/);
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  await page.route("**/scan**", async (route) => {
    const request = route.request();
    if (
      request.method() === "POST" &&
      (request.postData() ?? "").includes('"mode"')
    ) {
      await route.abort();
      return;
    }
    await route.continue();
  });
  await openTakeOut(app);
  await typeCode(page, world.insert.code);
  const bar = page
    .getByRole("alert")
    .filter({
      hasText: "Could not reach Bindex. Check the connection and try again.",
    })
    .locator("> div");
  await expect(bar).toBeVisible();
  await expectNotGreen(bar);
  await expect(bar).toHaveClass(/bg-inverse/);
  await expect(takeSheet(page)).toHaveCount(0);
});

test("the mode switched while the lookup is on its way: the answer still opens the Take out sheet, and a reader's scan is its notice, not a lookup in the new mode", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const bolt = await makeBolt(app, world);
  await openTakeOut(app);
  const hold = await holdPost(page, (body) => body.includes('"mode"'));
  await codeField(page).fill(world.insert.code);
  await page.getByRole("button", { name: "Find", exact: true }).click();
  await expect.poll(() => hold.seen()).toBe(true);
  await page.getByRole("button", { name: "Look up", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Look up", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  hold.release();

  const sheet = takeSheet(page);
  await expect(sheet).toBeVisible();
  await settled(sheet);
  await sheet.locator("h2").focus();
  await readerScan(page, bolt.item.code);
  await expect(takeStatus(sheet)).toHaveText(
    `Scanned ${bolt.item.code}. Take out or close this one first.`,
  );
  await page.waitForTimeout(2000);
  await expect(page.getByRole("dialog", { name: "Found it" })).toHaveCount(0);
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  expect(await consumed(app, world.insert)).toEqual([]);
});

test("while Undo's answer is on its way nothing else can be taken: the next code's lookup waits behind it, then the pop-up says it was put back and the next sheet opens", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const bolt = await makeBolt(app, world);
  await openTakeOut(app);
  const hold = await holdPost(page, isUndo);
  const first = await openSheetFor(page, world.insert.code);
  await takeConfirm(first).click();
  await expectGreenToast(page, `Removed 1 ${world.insertName}. 131 left.`, {
    undo: 44,
  });
  await popupRegion(page).getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => hold.seen()).toBe(true);

  // The app sends its server actions one at a time: the next label's lookup is queued behind Undo's request, so no
  // sheet can open, and nothing can be taken, until Undo has answered.
  await typeCode(page, bolt.item.code);
  await page.waitForTimeout(2000);
  await expect(takeSheet(page)).toHaveCount(0);
  hold.release();
  const second = takeSheet(page);
  await expect(second).toBeVisible();
  await expect(
    second.getByRole("link", { name: `Open ${bolt.name}` }),
  ).toBeVisible();
  await expect
    .poll(async () => (await ledgerOf(app, world.insert)).map((m) => m.delta))
    .toEqual([1, -1, 132]);
  await expect(popupRegion(page)).toContainText(
    `Put back 1 ${world.insertName}. 132 left.`,
  );
  expect(await consumed(app, bolt.item)).toEqual([]);
});

test("an Undo whose answer is lost says so in the ink error pop-up, which a newer sheet does not hide", async ({
  app,
  page,
}) => {
  app.allowConsoleError(/Failed to load resource|net::ERR/);
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  await openTakeOut(app);
  const hold = await holdPost(page, isUndo, "abort");
  const first = await openSheetFor(page, world.insert.code);
  await takeConfirm(first).click();
  await expectGreenToast(page, `Removed 1 ${world.insertName}. 131 left.`, {
    undo: 44,
  });
  await popupRegion(page).getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => hold.seen()).toBe(true);
  hold.release();
  const error = page
    .getByRole("alert")
    .filter({ hasText: "It may or may not have been put back." });
  await expect(error).toBeVisible();
  await expectNotGreen(error.locator("> div"));
  await expect(
    error.getByText(
      "Could not reach Bindex. It may or may not have been put back. Scan the label again to see how many are left.",
    ),
  ).toBeVisible();
  expect(await totalOf(app, world.insert)).toBe(131);
});

test("a take that answers after its sheet was closed, with the label typed again meanwhile: the late answer is reported, and pressing the same number at the same place takes nothing more and says the true count", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const posts = countActions(page);
  const hold = await holdPost(page, isPress);
  await openTakeOut(app);
  const first = await openSheetFor(page, world.insert.code);
  await first
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("2");
  await takeConfirm(first).click();
  await expect(takeConfirm(first)).toContainText("Taking out");
  await escapeTake(page);

  // The label again: its lookup is queued behind the take (the app sends its server actions one at a time).
  await typeCode(page, world.insert.code);
  await page.waitForTimeout(800);
  await expect(takeSheet(page)).toHaveCount(0);
  hold.release();
  // The first take's answer comes with no sheet open yet, and the waiting lookup's sheet opens over its pop-up a
  // moment later: the key is kept. Reported, with its Undo.
  await expectGreenToast(page, `Removed 2 ${world.insertName}. 130 left.`, {
    undo: 44,
  });
  expect((await consumed(app, world.insert)).map((m) => m.delta)).toEqual([-2]);

  // The second sheet shows the true count; the same number at the same place is answered as the first.
  const second = takeSheet(page);
  await expect(second).toBeVisible();
  await settled(second);
  await expect(second.locator(".type-qty", { hasText: "130" })).toBeVisible();
  await second
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("2");
  await expect(takeConfirm(second)).toHaveText("Take out 2");
  await takeConfirm(second).click();
  await expect(takeSheet(page)).toHaveCount(0);
  await expectGreenToast(page, `Removed 2 ${world.insertName}. 130 left.`, {
    undo: 44,
  });
  expect(presses(posts)).toHaveLength(2);
  expect(keyOf(presses(posts)[1]?.body ?? "")).toBe(
    keyOf(presses(posts)[0]?.body ?? ""),
  );
  expect(
    (await consumed(app, world.insert)).map((m) => m.delta),
    "still exactly one movement",
  ).toEqual([-2]);
  expect(await totalOf(app, world.insert)).toBe(130);
});

test("a typed code with Enter, as a reader's scan in the focused field ends, opens the sheet and takes nothing until the button is pressed", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  await openTakeOut(app);
  await typeCodeEnter(page, world.insert.code);
  const sheet = takeSheet(page);
  await expect(sheet).toBeVisible();
  await settled(sheet);
  await page.waitForTimeout(800);
  expect(await consumed(app, world.insert)).toEqual([]);
  await expect(sheet).toBeVisible();
  await takeConfirm(sheet).click();
  await expectGreenToast(page, `Removed 1 ${world.insertName}. 131 left.`, {
    undo: 44,
  });
  expect((await consumed(app, world.insert)).map((m) => m.delta)).toEqual([-1]);
});
