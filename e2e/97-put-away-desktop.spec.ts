import type { Page } from "@playwright/test";
import { cell, createItem, ean13, rememberBarcode } from "./support/data";
import { expectGutterShadow } from "./support/footer-focus";
import { fakePrinter } from "./support/printer-control";
import {
  codeField,
  copiesSent,
  escapeSheet,
  expectGreenNote,
  ledgerOf,
  makeWorld,
  openPutAway,
  printerOnline,
  putSheet,
  putStatus,
  settled,
  typeCode,
  withoutCamera,
} from "./support/put-away";
import { setAfterPrint } from "./support/settings";
import { expectGreenToast } from "./support/take-out";
import { expect, test } from "./support/test";
import { toast } from "./support/ui";

/**
 * Flow 97 on a desktop (1440 x 900, no camera): a hand-held barcode reader types
 * the characters of a barcode and presses Enter, with no field focused. The
 * reader's keys are sent one at a time, as it sends them, with a Shift before
 * each capital. The rule is src/components/scan/typed-scan.ts.
 */

test.beforeEach(async ({ page }) => {
  await withoutCamera(page);
});

/** A reader's scan: each character as its own key (a Shift before a capital), then Enter. */
async function readerScan(page: Page, text: string): Promise<void> {
  for (const character of text) {
    if (/[A-Z]/.test(character))
      await page.keyboard.press(`Shift+${character}`);
    else await page.keyboard.press(character);
  }
  await page.keyboard.press("Enter");
}

/** Nothing is focused: where a reader's keys land when the page has no field in use. */
async function blurEverything(page: Page): Promise<void> {
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  expect(
    await page.evaluate(() => document.activeElement === document.body),
  ).toBe(true);
}

test("a reader on a desktop: keys with nothing focused and an Enter open the sheet as a centred dialog; a second scan before Add says to add or close this one; Add with the mouse; the next scan opens the next item's sheet; the stock changes once per Add", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await setAfterPrint(page, "close");
  const world = await makeWorld(app);
  const bolt = await createItem(app.api, {
    name: `Bolt ${world.id}`,
    spec: "M6",
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 30 },
  });
  const first = ean13();
  const second = ean13();
  await rememberBarcode(app.api, world.insert, first);
  await rememberBarcode(app.api, bolt, second);
  await openPutAway(app);
  await blurEverything(page);

  // Typed with no field in use, then Enter: the sheet opens, centred, at most 440 px wide.
  await page.keyboard.type(first);
  await page.keyboard.press("Enter");
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await settled(sheet);
  await expect(sheet.getByText(`Found by its barcode ${first}`)).toBeVisible();
  const box = await sheet.boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(440.5);
  expect(box?.width ?? 0).toBeGreaterThan(300);
  expect(
    Math.abs((box?.x ?? 0) + (box?.width ?? 0) / 2 - 720),
    "the dialog is centred",
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs((box?.y ?? 0) + (box?.height ?? 0) / 2 - 450),
    "and sits in the middle of the screen",
  ).toBeLessThanOrEqual(2);
  // The typed field of the scanner stays empty: the reader's keys never went into it.
  await expect(codeField(page)).toHaveValue("");

  // A second scan before Add: the sheet says so and nothing else happens.
  await readerScan(page, second);
  await expect(putStatus(sheet)).toHaveText(
    `Scanned ${second}. Add or close this one first.`,
  );
  await expect(sheet.getByText(`Found by its barcode ${first}`)).toBeVisible();
  expect((await ledgerOf(app, bolt)).map((m) => m.reason)).toEqual(["initial"]);

  // Add with the mouse: one receive of 20. A label is still wanted, so the sheet stays with Done and Print.
  await sheet
    .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
    .click();
  // The success is the green note in the centred dialog too, with its Undo inside at the footer's 52 px.
  await expectGreenNote(
    putStatus(sheet),
    `Added 20 to Box ${world.id} / B2. 152 there now.`,
    { undo: 52 },
  );
  expect(
    (await ledgerOf(app, world.insert)).filter((m) => m.reason === "receive"),
  ).toHaveLength(1);

  // The next scan after Add: the sheet closes with its toast, and the scan is handled.
  await blurEverything(page);
  await readerScan(page, second);
  const next = sheet;
  await expect(next.getByText(`Found by its barcode ${second}`)).toBeVisible();
  await expect(
    toast(
      page,
      `Added 20 ${world.insertName} to Box ${world.id} / B2. 152 there now.`,
    ),
  ).toBeVisible();
  await expectGreenToast(
    page,
    `Added 20 ${world.insertName} to Box ${world.id} / B2. 152 there now.`,
    { undo: 44 },
  );
  await expect(
    next.getByRole("link", { name: `Open Bolt ${world.id} M6` }),
  ).toBeVisible();
  // Each Add changed the stock once: the bolt has had no Add yet.
  expect(
    (await ledgerOf(app, world.insert)).filter((m) => m.reason === "receive"),
  ).toHaveLength(1);
  expect((await ledgerOf(app, bolt)).map((m) => m.reason)).toEqual(["initial"]);
  await next.getByRole("button", { name: /^Add 1 to Box .* \/ A1$/ }).click();
  await expect(putStatus(next)).toContainText(
    `Added 1 to Box ${world.id} / A1. 31 there now.`,
  );
  expect(
    (await ledgerOf(app, bolt)).filter((m) => m.reason === "receive"),
  ).toHaveLength(1);
});

test("T2: in the desktop dialog the footer paints the sheet's surface colour into each gutter and leaves its rounded corner alone, in both schemes", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  const world = await makeWorld(app);
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await settled(sheet);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expectGutterShadow(sheet, `the desktop dialog, ${scheme}`, {
      corner: 10,
    });
  }
});

test("a reader sends a Shift before each capital: BX-style codes with capitals, hyphens and digits are one scan and open their item's sheet", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  const world = await makeWorld(app);
  // Made up, with capitals, hyphens and digits, and not six characters long (so not read as a Bindex code).
  const text = `BX-${Math.floor(1000 + Math.random() * 9000)}-M3`;
  await rememberBarcode(app.api, world.insert, text);
  await openPutAway(app);
  await blurEverything(page);
  const sheet = putSheet(page);
  await readerScan(page, text);
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(`Found by its barcode ${text}`)).toBeVisible();
  await expect(
    sheet.getByRole("link", { name: `Open ${world.insertName}` }),
  ).toBeVisible();
  await escapeSheet(page);
});

test("a reader's burst while Add has focus presses nothing: the digits and the Enter never reach the button, and the sheet says to add or close this one; a person's Space still presses a focused Add", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await fakePrinter.clearJobs();
  const world = await makeWorld(app);
  const code = ean13();
  const burst = ean13();
  await rememberBarcode(app.api, world.insert, code);
  await openPutAway(app);
  await blurEverything(page);
  await page.keyboard.type(code);
  await page.keyboard.press("Enter");
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await settled(sheet);
  const add = sheet.getByRole("button", {
    name: `Add 20 to Box ${world.id} / B2`,
  });
  await add.focus();
  await expect(add).toBeFocused();

  // The burst: its characters and its Enter. Enter would press a focused button; here it must not.
  await readerScan(page, burst);
  await expect(putStatus(sheet)).toHaveText(
    `Scanned ${burst}. Add or close this one first.`,
  );
  expect((await ledgerOf(app, world.insert)).map((m) => m.reason)).toEqual([
    "initial",
  ]);
  expect(await copiesSent()).toBe(0);
  await expect(add).toBeFocused();
  // Focus has not been moved by the sheet, and the sheet is still the one that was open.
  await expect(sheet.getByText(`Found by its barcode ${code}`)).toBeVisible();

  // A person's Space (nothing buffered) still presses the focused button.
  await page.keyboard.press("Space");
  await expect(putStatus(sheet)).toContainText(
    `Added 20 to Box ${world.id} / B2. 152 there now.`,
  );
  expect(
    (await ledgerOf(app, world.insert)).filter((m) => m.reason === "receive"),
  ).toHaveLength(1);
});

test("in the scanner's typed field two Finds in a row each open their own item's sheet: the field is cleared after each", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  const world = await makeWorld(app);
  const bolt = await createItem(app.api, {
    name: `Bolt ${world.id}`,
    spec: "M6",
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 30 },
  });
  const first = ean13();
  const second = ean13();
  await rememberBarcode(app.api, world.insert, first);
  await rememberBarcode(app.api, bolt, second);
  await openPutAway(app);
  const sheet = putSheet(page);

  await typeCode(page, first);
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(`Found by its barcode ${first}`)).toBeVisible();
  await expect(codeField(page)).toHaveValue("");
  await escapeSheet(page);
  await expect(codeField(page)).toBeFocused();
  await typeCode(page, second);
  await expect(sheet.getByText(`Found by its barcode ${second}`)).toBeVisible();
  await expect(codeField(page)).toHaveValue("");
  await expect(
    sheet.getByRole("link", { name: `Open Bolt ${world.id} M6` }),
  ).toBeVisible();
  // The typed field's help in Put away.
  await escapeSheet(page);
  await expect(
    page.getByText(
      "The six characters on a Bindex label, or the number under a barcode.",
    ),
  ).toBeVisible();
});

test("the item's panel in Inventory at 1440 px shows its Barcodes card, with its rows and Add a barcode", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const text = ean13();
  await rememberBarcode(app.api, world.insert, text);
  await app.visit(`/inventory?item=${world.insert.code}`);
  const card = page
    .locator("section", {
      has: page.getByRole("heading", { name: "Barcodes", level: 2 }),
    })
    .locator("visible=true");
  await expect(card.getByText(text, { exact: true })).toBeVisible();
  await expect(
    card.getByText(/^Added through the API, \d{1,2} [A-Z][a-z]{2} \d{4}$/),
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: `Remove barcode ${text}` }),
  ).toBeVisible();
  await card.getByRole("button", { name: "Add a barcode" }).click();
  await expect(card.getByLabel("Barcode", { exact: true })).toBeFocused();
  const more = ean13();
  await card.getByLabel("Barcode", { exact: true }).fill(more);
  await card.getByLabel("Barcode", { exact: true }).press("Enter");
  await expect(
    toast(page, `Remembered ${more} for ${world.insertName}.`),
  ).toBeVisible();
  await expect(card.getByText(more, { exact: true })).toBeVisible();
  // Remove and its Undo, in the panel: a removed row leaves at once, and Undo puts it back with its source.
  await card.getByRole("button", { name: `Remove barcode ${text}` }).click();
  const gone = toast(page, `Removed barcode ${text} from ${world.insertName}.`);
  await expect(gone).toBeVisible();
  await expect(card.getByText(text, { exact: true })).toHaveCount(0);
  await gone.getByRole("button", { name: "Undo" }).click();
  await expect(card.getByText(text, { exact: true })).toBeVisible();
  await expect(
    card.getByText(/^Added through the API, \d{1,2} [A-Z][a-z]{2} \d{4}$/),
  ).toBeVisible();
});

test("a reader's scan that ends in the moment after Escape closed the sheet is a new scan: its sheet opens, and no notice goes to a sheet that has gone", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  const world = await makeWorld(app);
  const bolt = await createItem(app.api, {
    name: `Bolt ${world.id}`,
    spec: "M6",
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 30 },
  });
  const first = ean13();
  const second = ean13();
  await rememberBarcode(app.api, world.insert, first);
  await rememberBarcode(app.api, bolt, second);
  await openPutAway(app);
  await blurEverything(page);
  await page.keyboard.type(first);
  await page.keyboard.press("Enter");
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await settled(sheet);

  // What Escape does, and the reader's keys in the same task: the dialog is closed at once, and the app is told of it
  // by the dialog's close event a task later. The whole moment is made to happen on purpose, with no waiting.
  await page.evaluate((text) => {
    const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
    dialog?.close();
    for (const key of [...text, "Enter"]) {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
        }),
      );
    }
  }, second);
  await expect(sheet.getByText(`Found by its barcode ${second}`)).toBeVisible();
  await expect(
    sheet.getByRole("link", { name: `Open Bolt ${world.id} M6` }),
  ).toBeVisible();
  // Nothing was added by either scan, and the first sheet's notice was never drawn.
  expect((await ledgerOf(app, world.insert)).map((m) => m.reason)).toEqual([
    "initial",
  ]);
  expect((await ledgerOf(app, bolt)).map((m) => m.reason)).toEqual(["initial"]);
  await expect(sheet.getByText(/Add or close this one first/)).toHaveCount(0);
});
