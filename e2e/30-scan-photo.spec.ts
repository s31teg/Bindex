import { join } from "node:path";
import { cell, createBox, createItem, tag } from "./support/data";
import { giveCode, quantityOf, shotBothSizes } from "./support/scan-scene";
import { type App, expect, test } from "./support/test";

/**
 * Flow 30: the photo path. Without a secure address a phone cannot open the
 * live camera, so the owner takes a photo of the label. One label in the
 * photo is taken; two different ones are not guessed: a sheet lists them with
 * the part's name, and the person chooses. The page is told there is no
 * camera, as in flow 10, whatever the machine has.
 */

const fixture = (name: string) => join(__dirname, "fixtures", name);

async function noCamera(page: App["page"]) {
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    if (!devices) return;
    devices.getUserMedia = () =>
      Promise.reject(
        new DOMException("Requested device not found", "NotFoundError"),
      );
  });
}

async function twoItems(app: App) {
  const id = tag();
  const box = await createBox(app.api, {
    name: `Photo box ${id}`,
    rows: 2,
    cols: 2,
  });
  const one = await createItem(app.api, {
    name: `Photo part one ${id}`,
    spec: "M3 x 5",
    placement: { locationId: cell(box, "A1").id, quantity: 5 },
  });
  const two = await createItem(app.api, {
    name: `Photo part two ${id}`,
    spec: "M4 x 8",
    placement: { locationId: cell(box, "A2").id, quantity: 5 },
  });
  await giveCode(one.id, "SCANP1");
  await giveCode(two.id, "SCANP2");
  return { one, two };
}

test("a photo with two labels lists them by name and takes the one chosen", async ({
  app,
  page,
}) => {
  await noCamera(page);
  await app.signIn("/inventory");
  const { one, two } = await twoItems(app);

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  await page
    .locator('input[type="file"]')
    .setInputFiles(fixture("scan-photo-two.jpg"));

  const sheet = page.getByRole("dialog", { name: "Which label?" });
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  await expect(sheet).toContainText("The photo shows 2 different labels.");
  const first = sheet.getByRole("button", { name: /SCANP1/ });
  const second = sheet.getByRole("button", { name: /SCANP2/ });
  await expect(first).toContainText(one.name);
  await expect(second).toContainText(two.name);
  await shotBothSizes(page, "photo-two");
  // Nothing was guessed: nothing was taken out.
  expect(await quantityOf(app, one)).toBe(5);
  expect(await quantityOf(app, two)).toBe(5);

  const box = await second.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  await second.click();
  await expect(page.getByText(`Removed 1 ${two.name}`)).toBeVisible();
  expect(await quantityOf(app, one)).toBe(5);
  expect(await quantityOf(app, two)).toBe(4);
  await app.check();
});

test("a photo with one label is taken as it is", async ({ app, page }) => {
  await noCamera(page);
  await app.signIn("/inventory");
  const id = tag();
  const box = await createBox(app.api, {
    name: `Photo box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Photo single ${id}`,
    spec: "M3 x 5",
    placement: { locationId: cell(box, "A1").id, quantity: 5 },
  });
  await giveCode(item.id, "SCANP3");

  await app.visit("/scan");
  await app.hydrated();
  await page
    .locator('input[type="file"]')
    .setInputFiles(fixture("scan-photo-one.jpg"));
  const sheet = page.getByRole("dialog", { name: "Found it" });
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  await expect(sheet).toContainText(item.name);
  await app.check();
});
