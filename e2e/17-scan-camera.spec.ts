import { Client } from "pg";
import { cell, createBox, createItem, tag } from "./support/data";
import {
  giveCode as giveCodeFreeingIt,
  markerOf,
  quantityOf,
} from "./support/scan-scene";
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
  return { item, name: `Take insert ${id}` };
}

/** The server actions the page posts (each take is one), counted as they go out. */
function countActions(page: App["page"]) {
  const posts: { at: number; body: string }[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.headers()["next-action"]) {
      posts.push({ at: Date.now(), body: request.postData() ?? "" });
    }
  });
  return posts;
}

test("after a take by itself the caption says so, a tap in the moment after it takes nothing, and a tap after the moment takes another (T2, T8a)", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const { item, name } = await takeOutWith(app, 5);
  await app.visit("/scan?mode=take-out");
  await app.hydrated();

  // The label is in view all the time: it is taken once, by itself.
  await expect(page.getByText(`Removed 1 ${name}`)).toBeVisible({
    timeout: 30_000,
  });
  expect(await quantityOf(app, item)).toBe(4);
  await expect(page.locator("[data-scan-caption]")).toContainText(
    `One taken from label ${SCAN_CODE}. To take another, tap it after a moment, or take it out of the picture for 4 seconds and bring it back.`,
  );

  // The person reached for the marker while the scan took it: the tap lands in the moment after, and takes nothing.
  await markerOf(page, SCAN_CODE).click();
  await page.waitForTimeout(1200);
  expect(await quantityOf(app, item)).toBe(4);
  await expect(page.getByText(/Removed 1/)).toHaveCount(1);

  // After the moment (2 s after the request finished) a tap takes another.
  await page.waitForTimeout(1500);
  await markerOf(page, SCAN_CODE).click();
  await expect.poll(() => quantityOf(app, item), { timeout: 10_000 }).toBe(3);
  // And the label that stays in view is not taken again by itself.
  await page.waitForTimeout(2500);
  expect(await quantityOf(app, item)).toBe(3);
  await app.check();
});

test("a take the server refused is not retried by itself while the label stays in view, and the caption says nothing was taken (T1)", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const { item } = await takeOutWith(app, 0);
  const posts = countActions(page);
  await app.visit("/scan?mode=take-out");
  await app.hydrated();

  await expect(page.locator("[data-scan-caption]")).toContainText(
    `Nothing was taken from label ${SCAN_CODE}. To try again, tap it after a moment, or take it out of the picture for 4 seconds and bring it back.`,
    { timeout: 30_000 },
  );
  expect(posts, "the one take that was refused").toHaveLength(1);
  // The label stays in view for as long as it takes to retry a few times if it were retried.
  await page.waitForTimeout(7000);
  expect(posts, "no retry by itself").toHaveLength(1);
  expect(await quantityOf(app, item)).toBe(0);

  // A tap is the way to try again.
  await markerOf(page, SCAN_CODE).click();
  await expect.poll(() => posts.length, { timeout: 10_000 }).toBe(2);
  await app.check();
});

test("when the answer is lost after the server did the work, nothing is retried by itself and a tap reuses the same key, so the part is removed once (T1)", async ({
  app,
  page,
}) => {
  // The first answer is thrown away on purpose, and the browser logs that.
  app.allowConsoleError(/Failed to load resource|net::ERR/);
  await app.signIn("/inventory");
  const { item, name } = await takeOutWith(app, 5);
  const posts = countActions(page);
  let lost = false;
  await page.route("**/scan**", async (route) => {
    if (route.request().method() === "POST" && !lost) {
      lost = true;
      // The server does it, and the phone never hears.
      await route.fetch();
      await route.abort();
      return;
    }
    await route.continue();
  });
  await app.visit("/scan?mode=take-out");
  await app.hydrated();

  await expect(page.locator("[data-scan-caption]")).toContainText(
    `Not sure that one was taken from label ${SCAN_CODE}.`,
    { timeout: 30_000 },
  );
  expect(await quantityOf(app, item)).toBe(4);
  expect(posts, "the one take whose answer was lost").toHaveLength(1);
  // It stays in view for several seconds: no second try by itself.
  await page.waitForTimeout(6000);
  expect(posts, "no retry by itself").toHaveLength(1);
  expect(await quantityOf(app, item)).toBe(4);

  // The tap tries again with the same key: the server answers the take it already did.
  await markerOf(page, SCAN_CODE).click();
  await expect(page.getByText(`Removed 1 ${name}`)).toBeVisible({
    timeout: 10_000,
  });
  expect(posts).toHaveLength(2);
  const keyOf = (body: string) => /"key":"([^"]+)"/.exec(body)?.[1];
  expect(keyOf(posts[0]?.body ?? "")).toBeTruthy();
  expect(keyOf(posts[1]?.body ?? "")).toBe(keyOf(posts[0]?.body ?? ""));
  expect(await quantityOf(app, item), "removed once, not twice").toBe(4);
  await app.check();
});
