import { barcodesOf, rememberBarcode } from "./support/data";
import { fakePrinter } from "./support/printer-control";
import {
  copiesSent,
  ledgerOf,
  makeWorld,
  printerOnline,
  putSheet,
  putStatus,
  settled,
} from "./support/put-away";
import { type App, expect, test } from "./support/test";
import { toast } from "./support/ui";

/**
 * Flow 98: the camera reads a real product barcode. The scene "barcode" of
 * e2e/fixtures/scan-scenes.json is one still EAN-13, 5012345678900, drawn with
 * zxing-wasm's writer into e2e/fixtures/scan-barcode.mjpeg (made by
 * `node e2e/fixtures/make-scan-video.mjs barcode`; needs ffmpeg). Like the other
 * camera specs it runs in its own Playwright project (see playwright.config.ts),
 * whose Chrome plays the clip as its webcam.
 *
 * The number is drawn into the clip, so it is remembered by this spec alone
 * (section 21, L5): no other spec may use it, and every other spec makes its own
 * with `ean13()`.
 */

/** The number the clip carries. */
const CLIP_BARCODE = "5012345678900";

/** Takes the clip's number off any item that carries it (a run on a database that was not emptied), so this test's item is the one. */
async function freeTheClipNumber(app: App): Promise<void> {
  const { items } = await app.api.get<{ items: { id: string }[] }>(
    `/api/v1/items?q=${CLIP_BARCODE}&includeArchived=true`,
  );
  for (const item of items) {
    for (const barcode of await barcodesOf(app.api, item)) {
      if (barcode.text === CLIP_BARCODE) {
        await app.api.delete(`/api/v1/items/${item.id}/barcodes/${barcode.id}`);
      }
    }
  }
}

test("the camera reads a product barcode and Put away opens the sheet of the item that carries it", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await fakePrinter.clearJobs();
  const world = await makeWorld(app);
  await freeTheClipNumber(app);
  await rememberBarcode(app.api, world.insert, CLIP_BARCODE);
  expect((await barcodesOf(app.api, world.insert)).map((b) => b.text)).toEqual([
    CLIP_BARCODE,
  ]);

  await app.visit("/scan?mode=put-away");
  await expect(
    page.getByRole("button", { name: "Put away", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  // The camera is the clip: no "no camera" notice, and no typed field.
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "No camera was found on this device." }),
  ).toHaveCount(0);
  await expect(page.getByLabel(/^(Or t|T)ype the code$/)).toHaveCount(0);
  const before = await page.evaluate(
    () => document.activeElement?.tagName ?? null,
  );

  // One long wait for the sheet: the decoder reads the bars, the one barcode in the square is taken once it has been
  // steady, and the server finds the item by the remembered number. No timing is asserted.
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible({ timeout: 60_000 });
  await settled(sheet);
  await expect(sheet).toContainText(world.insert.name);
  await expect(
    sheet.getByText(`Found by its barcode ${CLIP_BARCODE}`),
  ).toBeVisible();
  await expect(
    sheet.getByRole("link", { name: `Open ${world.insertName}` }),
  ).toHaveAttribute("href", `/i/${world.insert.code}?from=%2Fscan`);
  await expect(
    sheet.getByRole("button", { name: `Add 20 to Box ${world.id} / B2` }),
  ).toBeVisible();

  // A scan wrote nothing: not a movement, not a label.
  expect((await ledgerOf(app, world.insert)).map((m) => m.reason)).toEqual([
    "initial",
  ]);
  expect(await copiesSent()).toBe(0);

  // Add, and Done: one receive, the toast, and focus is not moved to a field (the camera opened this sheet, D3).
  await sheet
    .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
    .click();
  await expect(putStatus(sheet)).toContainText(
    `Added 20 to Box ${world.id} / B2. 152 there now.`,
  );
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();
  await expect(
    toast(
      page,
      `Added 20 ${world.insertName} to Box ${world.id} / B2. 152 there now.`,
    ),
  ).toBeVisible();
  expect(
    (await ledgerOf(app, world.insert)).filter((m) => m.reason === "receive"),
  ).toEqual([expect.objectContaining({ delta: 20 })]);
  expect(
    await page.evaluate(() => document.activeElement?.tagName ?? null),
  ).toBe(before);
  await app.check();
});

test("the packet's barcode still in view while Put away waits for the item's Bindex label: the caption says what is waited for, and Cancel is never under it, at 390 and at 320", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await freeTheClipNumber(app);
  await app.visit("/scan?mode=put-away");
  // Nothing carries the clip's number: "Which item is this?" opens by itself.
  const which = page.getByRole("dialog", { name: "Which item is this?" });
  await expect(which).toBeVisible({ timeout: 60_000 });
  await settled(which);
  await which.getByRole("button", { name: "Scan its Bindex label" }).click();
  await expect(which).toBeHidden();

  const cancel = page.getByRole("button", { name: "Cancel scanning a label" });
  await expect(cancel).toBeVisible();
  const caption = page.locator("[data-scan-caption]");
  for (const [width, height] of [
    [390, 844],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    // The packet stays in view, and the reading goes on: the caption must not turn into "was looked up, tap it",
    // which would send the packet's barcode as the label. It is the wait's sentence, however long it is looked at.
    await expect(caption).toHaveText(
      "Scan the Bindex label of the item, or of the place it lives in.",
    );
    await expect(caption).not.toContainText("tap it");
    const boxes = await page.evaluate(() => {
      const rect = (el: Element | null) => {
        const r = el?.getBoundingClientRect();
        return r
          ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right }
          : null;
      };
      return {
        cancel: rect(document.querySelector("[data-scan-wait] button")),
        caption: rect(document.querySelector("[data-scan-caption] > span")),
      };
    });
    const at = `at ${width} px`;
    expect(boxes.cancel, `Cancel ${at}`).not.toBeNull();
    expect(boxes.caption, `the caption ${at}`).not.toBeNull();
    // Cancel is above the caption: its bottom is not below the caption's top.
    expect(boxes.cancel?.bottom ?? 0).toBeLessThanOrEqual(
      (boxes.caption?.top ?? 0) + 0.5,
    );
    expect(boxes.cancel?.top ?? -1).toBeGreaterThanOrEqual(0);
    expect(boxes.cancel ? boxes.cancel.bottom - boxes.cancel.top : 0).toBe(44);
  }
  await cancel.click();
  await expect(cancel).toHaveCount(0);
  await app.check();
});
