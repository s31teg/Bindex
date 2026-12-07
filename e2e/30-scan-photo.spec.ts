import { join } from "node:path";
import { Client } from "pg";
import { cell, createBox, createItem, tag } from "./support/data";
import { giveCode, quantityOf, shotBothSizes } from "./support/scan-scene";
import { expectGreenToast, takeConfirm, takeSheet } from "./support/take-out";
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

/**
 * Lets the app's database take connections or not, and drops those it holds:
 * "the database is briefly down" without stopping the server.
 */
async function allowDatabase(allow: boolean) {
  const url = new URL(process.env.E2E_DATABASE_URL ?? "");
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!name.endsWith("_e2e")) throw new Error("not an e2e database");
  url.pathname = "/postgres";
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  try {
    await client.query(
      `alter database "${name}" allow_connections ${allow ? "true" : "false"}`,
    );
    if (!allow) {
      await client.query(
        "select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()",
        [name],
      );
    }
  } finally {
    await client.end();
  }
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
  // The chosen label opens the Take out sheet; nothing is removed until its button is pressed.
  await second.click();
  const take = takeSheet(page);
  await expect(take).toBeVisible();
  await expect(take).toContainText(two.name);
  await page.waitForTimeout(1000);
  expect(await quantityOf(app, one)).toBe(5);
  expect(await quantityOf(app, two)).toBe(5);
  await takeConfirm(take).click();
  await expectGreenToast(page, `Removed 1 ${two.name}`, { undo: 44 });
  expect(await quantityOf(app, one)).toBe(5);
  expect(await quantityOf(app, two)).toBe(4);
  await app.check();
});

test("in Take out a photo with one label opens the Take out sheet for it and removes nothing until its button is pressed", async ({
  app,
  page,
}) => {
  await noCamera(page);
  await app.signIn("/inventory");
  const id = tag();
  const box = await createBox(app.api, {
    name: `Photo box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Photo take ${id}`,
    spec: "M3 x 5",
    placement: { locationId: cell(box, "A1").id, quantity: 5 },
  });
  await giveCode(item.id, "SCANP3");

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  await page
    .locator('input[type="file"]')
    .setInputFiles(fixture("scan-photo-one.jpg"));
  const take = takeSheet(page);
  await expect(take).toBeVisible({ timeout: 30_000 });
  await expect(take).toContainText(item.name);
  await page.waitForTimeout(1000);
  expect(await quantityOf(app, item)).toBe(5);
  await takeConfirm(take).click();
  await expectGreenToast(page, `Removed 1 ${item.name}`, { undo: 44 });
  expect(await quantityOf(app, item)).toBe(4);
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

test("when the names lookup fails the rows say the name is not available, not that the code is unknown (S8)", async ({
  app,
  page,
}) => {
  await noCamera(page);
  await app.signIn("/inventory");
  await twoItems(app);

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  // The request is refused on purpose, and the browser logs that.
  app.allowConsoleError(/Failed to load resource/);
  // The only request the page makes after the photo is read is the names lookup (a server action).
  await page.route("**/scan**", (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await page
    .locator('input[type="file"]')
    .setInputFiles(fixture("scan-photo-two.jpg"));

  const sheet = page.getByRole("dialog", { name: "Which label?" });
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  const first = sheet.getByRole("button", { name: /SCANP1/ });
  const second = sheet.getByRole("button", { name: /SCANP2/ });
  await expect(first).toContainText("Name not available");
  await expect(second).toContainText("Name not available");
  await expect(sheet).not.toContainText("Not in this inventory");
  await shotBothSizes(page, "photo-two-names-failed");
  await app.check();
});

test("with the database briefly down, a photo with several labels still lists them, as 'Name not available', and the screen stays (T8d)", async ({
  app,
  page,
}) => {
  await noCamera(page);
  await app.signIn("/inventory");
  const { one, two } = await twoItems(app);

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  // The server logs the failed lookup and the browser the failed connection; both are expected here.
  app.allowConsoleError(/Failed to load resource|500|503/);
  await allowDatabase(false);
  try {
    await page
      .locator('input[type="file"]')
      .setInputFiles(fixture("scan-photo-two.jpg"));
    const sheet = page.getByRole("dialog", { name: "Which label?" });
    await expect(sheet).toBeVisible({ timeout: 30_000 });
    await expect(sheet.getByRole("button", { name: /SCANP1/ })).toContainText(
      "Name not available",
    );
    await expect(sheet.getByRole("button", { name: /SCANP2/ })).toContainText(
      "Name not available",
    );
    await expect(sheet).not.toContainText("Not in this inventory");
    // The scan screen is still there: not replaced by the whole-page error.
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Scan" })).toBeAttached();
  } finally {
    await allowDatabase(true);
  }
  // The database is back: the names are found again, and nothing was taken meanwhile.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Which label?" })).toBeHidden();
  await page
    .locator('input[type="file"]')
    .setInputFiles(fixture("scan-photo-two.jpg"));
  const again = page.getByRole("dialog", { name: "Which label?" });
  await expect(again.getByRole("button", { name: /SCANP1/ })).toContainText(
    one.name,
    { timeout: 30_000 },
  );
  expect(await quantityOf(app, one)).toBe(5);
  expect(await quantityOf(app, two)).toBe(5);
  await app.check();
});
