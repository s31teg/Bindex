import { Client } from "pg";
import { cell, createBox, createItem, tag } from "./support/data";
import { expect, test } from "./support/test";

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
 * The scanner decodes with a WebAssembly module on the page's main thread (no
 * worker is started: see src/components/scan/decode.ts), and the CSP must
 * allow exactly that and nothing more: a "securitypolicyviolation" event
 * anywhere in the test fails it.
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
    `/i/${SCAN_CODE}`,
  );
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "No camera was found on this device." }),
  ).toHaveCount(0);

  await app.check();
  expect(violations, "Content-Security-Policy violations").toEqual([]);
});
