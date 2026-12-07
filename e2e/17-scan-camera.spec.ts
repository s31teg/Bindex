import { Client } from "pg";
import { cell, createBox, createItem, tag } from "./support/data";
import {
  giveCode as giveCodeFreeingIt,
  markerOf,
  quantityOf,
} from "./support/scan-scene";
import {
  countActions,
  escapeTake,
  expectGreenToast,
  pressAt,
  takeConfirm,
  takeSheet,
  takeStatus,
} from "./support/take-out";
import { type App, expect, test } from "./support/test";

/**
 * Flow 17: the live scanner, with a camera, under the production
 * Content-Security-Policy.
 *
 * Headless Chrome has no webcam, so this spec runs in its own Playwright
 * project ("scan-camera", see playwright.config.ts) whose Chrome is started
 * with a file as the camera (--use-fake-device-for-media-stream,
 * --use-fake-ui-for-media-stream and --use-file-for-fake-video-capture) and
 * the camera permission granted. The other specs run without it; flow 10 tells
 * its page there is no camera, whatever the machine has.
 *
 * The file is e2e/fixtures/scan-label.mjpeg: a short clip of a label's QR code
 * for SCAN_CODE. Regenerate it with `node e2e/fixtures/make-scan-video.mjs`
 * (needs ffmpeg); the code and the address in it must match SCAN_CODE and
 * PUBLIC_BASE_URL.
 *
 * The scanner decodes with a WebAssembly module on the page's main thread (it
 * starts no worker, although the policy allows same-origin workers: see
 * src/components/scan/decode.ts), and the CSP must allow that: a
 * "securitypolicyviolation" event anywhere in the test fails it.
 */

/** The code the clip shows. The item gets it in the database below. */
const SCAN_CODE = "SCAN7K";

/** Puts a known code on an item: the clip is a fixed picture, and codes are random. */
async function giveCode(itemId: string, code: string): Promise<void> {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is not set.");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const result = await client.query(
      "update public_codes set code = $1 where item_id = $2",
      [code, itemId],
    );
    expect(result.rowCount).toBe(1);
  } finally {
    await client.end();
  }
}

test("the live scanner reads a label from the camera under the production CSP", async ({
  app,
  page,
}) => {
  const id = tag();
  const violations: string[] = [];
  await page.exposeFunction("__reportCspViolation", (text: string) => {
    violations.push(text);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (
        window as unknown as {
          __reportCspViolation: (text: string) => void;
        }
      ).__reportCspViolation(
        `${event.effectiveDirective} blocked ${event.blockedURI || "(inline)"} at ${event.sourceFile || location.href}:${event.lineNumber}`,
      );
    });
  });

  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Camera box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Camera insert ${id}`,
    spec: "M3 x 5",
    placement: { locationId: cell(box, "A1").id, quantity: 7 },
  });
  await giveCode(item.id, SCAN_CODE);

  const response = await app.visit("/scan");
  // The policy is really in force: without it the test would pass for nothing.
  const policy = response?.headers()["content-security-policy"] ?? "";
  expect(policy).toContain("script-src");

  // The camera is the file, so the "no camera" notice is not shown, and the
  // sheet opens by itself once the decoder has read the QR code.
  const sheet = page.getByRole("dialog", { name: "Found it" });
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  await expect(sheet).toContainText(`Camera insert ${id}`);
  await expect(sheet.getByRole("link", { name: "Open item" })).toHaveAttribute(
    "href",
    `/i/${SCAN_CODE}?from=%2Fscan`,
  );
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "No camera was found on this device." }),
  ).toHaveCount(0);

  await app.check();
  expect(violations, "Content-Security-Policy violations").toEqual([]);
});

test("when the decoder cannot be loaded the screen says so, leads with the typed code (a photo needs the same decoder), and stops trying (S9f, T8c)", async ({
  app,
  page,
}) => {
  // The reader's file is refused on purpose, and the browser logs that.
  app.allowConsoleError(
    /Failed to load resource|wasm|Aborted|falling back to ArrayBuffer/,
  );
  const requests: number[] = [];
  await page.route("**/wasm/zxing_reader.wasm", (route) => {
    requests.push(Date.now());
    return route.abort();
  });
  await app.signIn("/inventory");
  await app.visit("/scan");
  const status = page.getByText(
    "The code reader could not be loaded, so type the code printed on the label, or try again.",
  );
  await expect(status).toBeVisible({ timeout: 30_000 });
  // The typed code comes first; the photo, which needs the same decoder, is only a try.
  const typed = page.getByLabel("Type the code");
  const photo = page.getByRole("button", { name: "Try a photo of the label" });
  await expect(typed).toBeVisible();
  await expect(photo).toBeVisible();
  const typedBox = await typed.boundingBox();
  const photoBox = await photo.boundingBox();
  expect(typedBox?.y ?? 0, "the typed code is above the photo").toBeLessThan(
    photoBox?.y ?? 0,
  );
  await expect(
    page.getByRole("button", { name: "Try the camera again" }),
  ).toBeVisible();
  // A few tries with a pause between them, then none: not eight a second.
  const asked = requests.length;
  expect(asked).toBeGreaterThanOrEqual(2);
  expect(asked).toBeLessThanOrEqual(8);
  await page.waitForTimeout(3000);
  expect(requests.length).toBe(asked);
  // It no longer claims to be pointing at a label.
  await expect(page.getByText("Point at a Bindex label")).toHaveCount(0);
});

/** One part with five in stock that carries the code the clip shows, and the page open in Take out. */
async function takeOutWith(app: App, quantity: number) {
  const id = tag();
  const box = await createBox(app.api, {
    name: `Take box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Take insert ${id}`,
    spec: "M3 x 5",
    placement: { locationId: cell(box, "A1").id, quantity },
  });
  await giveCodeFreeingIt(item.id, SCAN_CODE);
  // The name as the sheet and the pop-up say it: the size is drawn with the multiplication sign.
  return { item, name: `Take insert ${id}`, shown: `Take insert ${id} M3×5` };
}

const LOOKED_UP = `Label ${SCAN_CODE} was looked up. To look again, tap it after a moment, or take it out of the picture for 4 seconds and bring it back.`;

test("the label in view opens the Take out sheet by itself once, and nothing is removed until Take out; the camera reads on after it, the caption says it was looked up, and a tap opens the sheet again (T2, T8a)", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const { item, name, shown } = await takeOutWith(app, 5);
  const posts = countActions(page);
  await app.visit("/scan?mode=take-out");
  await app.hydrated();

  // The label is in view all the time: it opens the sheet once, by itself, and takes nothing.
  const sheet = takeSheet(page);
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  await expect(sheet).toContainText(name);
  expect(await quantityOf(app, item)).toBe(5);
  await page.waitForTimeout(1500);
  expect(await quantityOf(app, item), "a reading takes nothing").toBe(5);
  expect(posts, "one lookup, no retry while the sheet is open").toHaveLength(1);

  await takeConfirm(sheet).click();
  await expect(takeSheet(page)).toHaveCount(0);
  await expectGreenToast(page, `Removed 1 ${shown}. 4 left.`, { undo: 44 });
  expect(await quantityOf(app, item)).toBe(4);
  await expect(page.locator("[data-scan-caption]")).toContainText(LOOKED_UP);

  // The label stays in view and is not opened again by itself.
  await page.waitForTimeout(2500);
  await expect(takeSheet(page)).toHaveCount(0);
  expect(await quantityOf(app, item)).toBe(4);

  // A tap on the marker (after the moment) is the way to open it again; it still takes nothing.
  await markerOf(page, SCAN_CODE).click();
  await expect(takeSheet(page)).toBeVisible({ timeout: 10_000 });
  expect(await quantityOf(app, item)).toBe(4);
  await app.check();
});

test("a part with none there opens the sheet, which says so; nothing is retried while it is open (T1)", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const { item } = await takeOutWith(app, 0);
  const posts = countActions(page);
  await app.visit("/scan?mode=take-out");
  await app.hydrated();

  const sheet = takeSheet(page);
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  await expect(takeStatus(sheet)).toContainText("There are none in");
  await expect(takeStatus(sheet)).toContainText("to take out.");
  await expect(takeConfirm(sheet)).toHaveText("Take out");
  expect(posts, "the one lookup").toHaveLength(1);
  // A press of the button that says why it cannot act adds no request.
  await pressAt(takeConfirm(sheet));
  await page.waitForTimeout(1000);
  expect(posts).toHaveLength(1);
  expect(await quantityOf(app, item)).toBe(0);

  // The label stays in view for as long as it takes to retry a few times if it were retried.
  await escapeTake(page);
  await page.waitForTimeout(7000);
  expect(posts, "no retry by itself").toHaveLength(1);
  await expect(takeSheet(page)).toHaveCount(0);
  await app.check();
});

test("when the lookup's answer is lost, nothing is retried by itself and nothing is taken; a tap tries again and opens the sheet (T1, T8a)", async ({
  app,
  page,
}) => {
  // The first answer is thrown away on purpose, and the browser logs that.
  app.allowConsoleError(/Failed to load resource|net::ERR/);
  await app.signIn("/inventory");
  const { item } = await takeOutWith(app, 5);
  const posts = countActions(page);
  let lost = false;
  await page.route("**/scan**", async (route) => {
    if (route.request().method() === "POST" && !lost) {
      lost = true;
      await route.abort();
      return;
    }
    await route.continue();
  });
  await app.visit("/scan?mode=take-out");
  await app.hydrated();

  await expect(
    page.getByRole("alert").filter({
      hasText: "Could not reach Bindex. Check the connection and try again.",
    }),
  ).toBeVisible({ timeout: 30_000 });
  expect(await quantityOf(app, item)).toBe(5);
  expect(posts, "the one lookup whose answer was lost").toHaveLength(1);

  // The person reached for the marker as the lookup ended: a tap in the moment after it sends nothing.
  await markerOf(page, SCAN_CODE).click();
  await page.waitForTimeout(1200);
  expect(posts).toHaveLength(1);
  // It stays in view for several seconds: no second try by itself.
  await page.waitForTimeout(6000);
  expect(posts, "no retry by itself").toHaveLength(1);
  expect(await quantityOf(app, item)).toBe(5);

  // A tap is the way to try again: it looks the label up and the sheet opens.
  await markerOf(page, SCAN_CODE).click();
  await expect(takeSheet(page)).toBeVisible({ timeout: 10_000 });
  expect(posts).toHaveLength(2);
  expect(await quantityOf(app, item)).toBe(5);
  await app.check();
});
