import { readFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize, resolve, sep } from "node:path";
import { crc32 } from "node:zlib";
import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test,
} from "@playwright/test";

/**
 * Flow 70: the scoop insert generator, the static site in site/.
 *
 * The spec serves the site folder itself from a small node:http server on a
 * free port, under the sub-path /Bindex/ the way GitHub Pages serves a project
 * site, so that an address that starts with a slash would fail here. The app
 * and its database are not used.
 *
 * At a phone size (390 px, touch) and at a desktop size (1280 px):
 * - the page loads with no console error, no page error and no request to any
 *   other origin;
 * - the preview canvas is not blank (its pixels are read) and changes when a
 *   value changes;
 * - a bad value shows its sentence beside the field and above the downloads,
 *   greys the preview and turns the downloads off;
 * - a link with values in the address reproduces them, and typing writes them
 *   back to the address;
 * - the fixed-view buttons turn the view;
 * - both downloads arrive with the right names; the STL has the size its
 *   triangle count says; the 3MF is a zip holding its three files, each with
 *   the right CRC-32;
 * - every control is at least 44 px, and nothing overflows sideways at 320 px;
 * - with no WebGL the page says so and the downloads still work.
 */

const SITE = resolve(__dirname, "..", "site");
const BASE_PATH = "/Bindex/";
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

let server: Server;
let origin = "";

function serve(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (!url.pathname.startsWith(BASE_PATH)) {
    response.writeHead(404, { "content-type": "text/plain" });
    response.end("Not found");
    return;
  }
  let file = normalize(
    join(SITE, decodeURIComponent(url.pathname.slice(BASE_PATH.length))),
  );
  if (file !== SITE && !file.startsWith(SITE + sep)) {
    response.writeHead(403);
    response.end();
    return;
  }
  if (url.pathname.endsWith("/")) file = join(file, "index.html");
  try {
    const body = readFileSync(file);
    response.writeHead(200, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    });
    response.end(body);
  } catch {
    response.writeHead(404, { "content-type": "text/plain" });
    response.end("Not found");
  }
}

test.beforeAll(async () => {
  server = createServer(serve);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
});

const INSERT = () => `${origin}${BASE_PATH}insert/`;

type Profile = {
  name: string;
  options: Parameters<Browser["newContext"]>[0];
};

const PROFILES: Profile[] = [
  {
    name: "phone",
    options: {
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      acceptDownloads: true,
    },
  },
  {
    name: "desktop",
    options: {
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 1,
      acceptDownloads: true,
    },
  },
];

type Watched = {
  problems: string[];
  requests: string[];
};

/** Opens a page in a fresh context and records its errors and its requests. */
async function open(
  browser: Browser,
  options: Profile["options"],
  path = "",
  setUp?: (context: BrowserContext) => Promise<void>,
): Promise<{ page: Page; context: BrowserContext; watched: Watched }> {
  const context = await browser.newContext(options);
  if (setUp) await setUp(context);
  const page = await context.newPage();
  const watched: Watched = { problems: [], requests: [] };
  page.on("console", (message) => {
    if (message.type() === "error") watched.problems.push(message.text());
  });
  page.on("pageerror", (error) => watched.problems.push(String(error)));
  page.on("request", (request) => watched.requests.push(request.url()));
  await page.goto(`${INSERT()}${path}`);
  await expect(page.locator("#status")).toContainText(/\S/);
  return { page, context, watched };
}

type Pixels = {
  drawn: number;
  colours: number;
  hash: number;
  width: number;
  height: number;
};

/** Reads the preview canvas's pixels: how many are drawn, how many colours, a hash. */
async function pixels(page: Page): Promise<Pixels> {
  return page.evaluate(() => {
    const canvas = document.getElementById("preview") as HTMLCanvasElement;
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const context = copy.getContext("2d") as CanvasRenderingContext2D;
    context.drawImage(canvas, 0, 0);
    const data = context.getImageData(0, 0, copy.width, copy.height).data;
    const colours = new Set<number>();
    let drawn = 0;
    let hash = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 0) {
        drawn += 1;
        colours.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      }
      hash =
        (Math.imul(hash, 31) +
          data[i] +
          data[i + 1] * 3 +
          data[i + 2] * 7 +
          data[i + 3] * 13) >>>
        0;
    }
    return {
      drawn,
      colours: colours.size,
      hash,
      width: copy.width,
      height: copy.height,
    };
  });
}

/** Waits for the preview to draw something and to stop changing. */
async function settled(page: Page): Promise<Pixels> {
  let last = -1;
  let stable = 0;
  let now = await pixels(page);
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    await page.waitForTimeout(150);
    now = await pixels(page);
    if (now.drawn > 0 && now.hash === last) stable += 1;
    else stable = 0;
    last = now.hash;
    if (stable >= 2) break;
  }
  return now;
}

async function setValue(page: Page, name: string, value: string) {
  await page.locator(`#f-${name}`).fill(value);
}

/** The zip's entries, read from its central directory (the 3MF is store-only). */
function readZip(bytes: Buffer) {
  let end = bytes.length - 22;
  while (end >= 0 && bytes.readUInt32LE(end) !== 0x06054b50) end -= 1;
  expect(end, "end of central directory").toBeGreaterThanOrEqual(0);
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  const entries: { name: string; data: Buffer; crc: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    expect(bytes.readUInt32LE(at)).toBe(0x02014b50);
    const method = bytes.readUInt16LE(at + 10);
    const crc = bytes.readUInt32LE(at + 16);
    const size = bytes.readUInt32LE(at + 24);
    const nameLength = bytes.readUInt16LE(at + 28);
    const extraLength = bytes.readUInt16LE(at + 30);
    const commentLength = bytes.readUInt16LE(at + 32);
    const local = bytes.readUInt32LE(at + 42);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    expect(method, `${name} is stored`).toBe(0);
    expect(bytes.readUInt32LE(local)).toBe(0x04034b50);
    const start =
      local +
      30 +
      bytes.readUInt16LE(local + 26) +
      bytes.readUInt16LE(local + 28);
    entries.push({ name, data: bytes.subarray(start, start + size), crc });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function download(page: Page, button: string) {
  const [saved] = await Promise.all([
    page.waitForEvent("download"),
    page.locator(button).click(),
  ]);
  const path = await saved.path();
  return {
    name: saved.suggestedFilename(),
    bytes: readFileSync(path),
  };
}

for (const profile of PROFILES) {
  test.describe(`insert generator at a ${profile.name} size`, () => {
    test("loads with no console error and no request to another origin", async ({
      browser,
    }) => {
      const { page, context, watched } = await open(browser, profile.options);
      await expect(page).toHaveTitle(/scoop insert/i);
      await expect(page.locator("h1")).toBeVisible();
      await settled(page);
      for (const url of watched.requests) {
        expect(new URL(url).origin, url).toBe(origin);
      }
      expect(
        watched.requests.some((url) => url.endsWith("/insert/page.js")),
      ).toBe(true);
      expect(watched.problems).toEqual([]);
      // The default values and the derived sizes.
      await expect(page.locator("#f-box_in_w")).toHaveValue("54");
      await expect(page.locator('[data-derived="ins_w"]').first()).toHaveText(
        "53.4",
      );
      await expect(page.locator('[data-derived="ins_h"]').first()).toHaveText(
        "39.5",
      );
      await expect(page.locator("#caption")).toContainText(
        "53.4 x 36.6 x 39.5 mm",
      );
      await expect(page.locator("#download-stl")).toBeEnabled();
      await context.close();
    });

    test("the landing page links to the generator and the repository", async ({
      browser,
    }) => {
      const context = await browser.newContext(profile.options);
      const page = await context.newPage();
      const problems: string[] = [];
      const requests: string[] = [];
      page.on(
        "console",
        (m) => m.type() === "error" && problems.push(m.text()),
      );
      page.on("request", (r) => requests.push(r.url()));
      await page.goto(`${origin}${BASE_PATH}`);
      await expect(page.locator("h1")).toHaveText("Bindex");
      const repository = page.getByRole("link", { name: /Bindex on GitHub/ });
      await expect(repository).toHaveAttribute(
        "href",
        /^https:\/\/github\.com\/[^/]+\/Bindex$/,
      );
      await page
        .getByRole("link", { name: /Open the insert generator/ })
        .click();
      await expect(page).toHaveURL(`${INSERT()}`);
      await expect(page.locator("canvas#preview")).toBeVisible();
      for (const url of requests) expect(new URL(url).origin, url).toBe(origin);
      expect(problems).toEqual([]);
      await context.close();
    });

    test("the preview is drawn, and changes when a value changes", async ({
      browser,
    }) => {
      const { page, context } = await open(browser, profile.options);
      const first = await settled(page);
      expect(first.width).toBeGreaterThan(100);
      expect(first.drawn).toBeGreaterThan(2000);
      expect(first.colours).toBeGreaterThan(4);
      await setValue(page, "scoop_r", "28");
      await expect
        .poll(async () => (await pixels(page)).hash, { timeout: 8000 })
        .not.toBe(first.hash);
      await expect(page.locator("#f-scoop_r")).toHaveValue("28");
      // The same values give the same picture.
      await setValue(page, "scoop_r", "18");
      await expect
        .poll(async () => (await settled(page)).hash, { timeout: 8000 })
        .toBe(first.hash);
      await context.close();
    });

    test("a bad value shows its sentence, greys the preview and turns the downloads off", async ({
      browser,
    }) => {
      const { page, context } = await open(browser, profile.options);
      const valid = await settled(page);
      await setValue(page, "scoop_r", "45");
      const error = page.locator("#error-scoop_r");
      await expect(error).toBeVisible();
      await expect(error).toContainText("scoop radius");
      await expect(error).toContainText("make scoop_r at most");
      await expect(page.locator("#f-scoop_r")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      // The summary above the downloads says the same, in words.
      await expect(page.locator("#status")).toContainText(
        "2 values need changing",
      );
      await expect(page.locator("#error-box_in_d")).toBeVisible();
      await expect(page.locator("#status")).toContainText("scoop radius");
      await expect(page.locator("#download-stl")).toBeDisabled();
      await expect(page.locator("#download-3mf")).toBeDisabled();
      await expect(page.locator("#download-note")).toContainText("off until");
      // The preview keeps the last valid insert, greyed.
      await expect(page.locator("#stage")).toHaveClass(/is-stale/);
      await expect(page.locator("#stage-stale")).toBeVisible();
      await expect(page.locator("#preview")).toHaveCSS("opacity", "0.4");
      const stale = await settled(page);
      expect(stale.drawn).toBeGreaterThan(2000);
      expect(stale.hash).toBe(valid.hash);
      // Text that is not a number, and an empty field.
      await setValue(page, "scoop_r", "");
      await expect(page.locator("#error-scoop_r")).toBeVisible();
      await expect(page.locator("#download-stl")).toBeDisabled();
      // Fixing it brings everything back.
      await setValue(page, "scoop_r", "18");
      await expect(page.locator("#error-scoop_r")).toBeHidden();
      await expect(page.locator("#download-stl")).toBeEnabled();
      await expect(page.locator("#stage")).not.toHaveClass(/is-stale/);
      await expect(page.locator("#preview")).toHaveCSS("opacity", "1");
      await context.close();
    });

    test("a link with values in the address reproduces them, and typing writes them back", async ({
      browser,
    }) => {
      const { page, context } = await open(
        browser,
        profile.options,
        "?box_in_w=70&box_in_d=80&box_in_h=45&label_w=40&scoop_r=22.5",
      );
      await expect(page.locator("#f-box_in_w")).toHaveValue("70");
      await expect(page.locator("#f-box_in_d")).toHaveValue("80");
      await expect(page.locator("#f-box_in_h")).toHaveValue("45");
      await expect(page.locator("#f-label_w")).toHaveValue("40");
      await expect(page.locator("#f-scoop_r")).toHaveValue("22.5");
      await expect(page.locator("#f-label_h")).toHaveValue("15");
      await expect(page.locator('[data-derived="ins_w"]').first()).toHaveText(
        "69.4",
      );
      await expect(page.locator('[data-derived="ins_h"]').first()).toHaveText(
        "44.5",
      );
      await expect(page.locator("#caption")).toContainText(
        "69.4 x 41.1 x 44.5 mm",
      );
      // Typing changes the address; a default value leaves it.
      await setValue(page, "top_drop", "1");
      await expect
        .poll(() => new URL(page.url()).searchParams.get("top_drop"))
        .toBe("1");
      await setValue(page, "box_in_w", "54");
      await expect
        .poll(() => new URL(page.url()).searchParams.has("box_in_w"))
        .toBe(false);
      expect(new URL(page.url()).pathname).toBe(`${BASE_PATH}insert/`);
      // Reload: the same insert.
      await page.reload();
      await expect(page.locator("#f-top_drop")).toHaveValue("1");
      await expect(page.locator("#f-label_w")).toHaveValue("40");
      // Reset to the defaults clears the address.
      await page.getByRole("button", { name: "Reset to the defaults" }).click();
      await expect(page.locator("#f-label_w")).toHaveValue("35");
      await expect.poll(() => new URL(page.url()).search).toBe("");
      await context.close();
    });

    test("a link that holds a bad value shows the problem straight away", async ({
      browser,
    }) => {
      const { page, context } = await open(
        browser,
        profile.options,
        "?scoop_r=45",
      );
      await expect(page.locator("#error-scoop_r")).toBeVisible();
      await expect(page.locator("#download-stl")).toBeDisabled();
      await expect(page.locator("#stage-empty")).toBeVisible();
      await setValue(page, "scoop_r", "18");
      await expect(page.locator("#download-stl")).toBeEnabled();
      const drawn = await settled(page);
      expect(drawn.drawn).toBeGreaterThan(2000);
      await context.close();
    });

    test("the fixed-view buttons turn the view", async ({ browser }) => {
      const { page, context } = await open(browser, profile.options);
      const seen = new Map<string, number>();
      for (const view of ["front", "top", "side", "back"]) {
        await page.locator(`#views button[data-view="${view}"]`).click();
        await expect(page.locator("#preview")).toHaveAttribute(
          "data-view",
          view,
        );
        await expect(
          page.locator(`#views button[data-view="${view}"]`),
        ).toHaveAttribute("aria-pressed", "true");
        const now = await settled(page);
        expect(now.drawn, view).toBeGreaterThan(1000);
        seen.set(view, now.hash);
      }
      expect(new Set(seen.values()).size).toBe(4);
      // The zoom buttons change the picture too.
      const before = await pixels(page);
      await page.locator("#zoom-in").click();
      await expect
        .poll(async () => (await pixels(page)).hash, { timeout: 8000 })
        .not.toBe(before.hash);
      // The outline of the bin can be turned off.
      const withBin = await settled(page);
      await page.locator("label.check").click();
      await expect(page.locator("#show-bin")).not.toBeChecked();
      await expect
        .poll(async () => (await pixels(page)).hash, { timeout: 8000 })
        .not.toBe(withBin.hash);
      await context.close();
    });

    test("the STL and the 3MF arrive with the right names and contents", async ({
      browser,
    }) => {
      const { page, context } = await open(browser, profile.options);
      await settled(page);

      const stl = await download(page, "#download-stl");
      expect(stl.name).toBe("bindex-scoop-insert-54x54x40.stl");
      const triangles = stl.bytes.readUInt32LE(80);
      expect(triangles).toBeGreaterThan(1000);
      expect(stl.bytes.length).toBe(84 + 50 * triangles);
      expect(stl.bytes.subarray(0, 5).toString("latin1")).not.toBe("solid");
      await expect(page.locator("#download-done")).toContainText(stl.name);

      const threeMf = await download(page, "#download-3mf");
      expect(threeMf.name).toBe("bindex-scoop-insert-54x54x40.3mf");
      const entries = readZip(threeMf.bytes);
      expect(entries.map((entry) => entry.name).sort()).toEqual([
        "3D/3dmodel.model",
        "[Content_Types].xml",
        "_rels/.rels",
      ]);
      for (const entry of entries) {
        expect(entry.crc, entry.name).toBe(crc32(entry.data));
      }
      const model = entries
        .find((entry) => entry.name === "3D/3dmodel.model")
        ?.data.toString("utf8");
      expect(model).toContain('unit="millimeter"');
      expect(model).toContain("Scoop insert 53.4 x 36.6 x 39.5 mm");
      expect(model?.match(/<triangle /g)).toHaveLength(triangles);

      // Other values give other names and another size.
      await page.goto(`${INSERT()}?box_in_w=70.5&box_in_d=80&box_in_h=45`);
      await expect(page.locator("#download-stl")).toBeEnabled();
      const other = await download(page, "#download-stl");
      expect(other.name).toBe("bindex-scoop-insert-70.5x80x45.stl");
      expect(other.bytes.length).toBe(84 + 50 * other.bytes.readUInt32LE(80));
      await context.close();
    });

    test("every control is at least 44 px", async ({ browser }) => {
      for (const path of ["", "?scoop_r=45"]) {
        const { page, context } = await open(browser, profile.options, path);
        await settled(page);
        const small = await page.evaluate(() => {
          const found: string[] = [];
          const controls = document.querySelectorAll(
            "button, input:not([type=checkbox]), select, textarea, header a, a.button-link, label.check",
          );
          for (const element of controls) {
            const box = element.getBoundingClientRect();
            if (box.width === 0 || box.height === 0) continue;
            if (box.width < 44 - 0.5 || box.height < 44 - 0.5) {
              found.push(
                `${element.tagName.toLowerCase()}#${element.id} ${element.textContent?.trim().slice(0, 30)} ${Math.round(box.width)}x${Math.round(box.height)}`,
              );
            }
          }
          const box = document.getElementById("show-bin")?.closest("label");
          if (box && box.getBoundingClientRect().height < 43.5) {
            found.push("the bin outline switch");
          }
          return found;
        });
        expect(small, path || "defaults").toEqual([]);
        // Text typed into a field is 16 px, so a phone does not zoom in.
        const sizes = await page.evaluate(() =>
          [...document.querySelectorAll("#groups input")].map(
            (input) => getComputedStyle(input).fontSize,
          ),
        );
        expect(sizes).toHaveLength(16);
        expect(new Set(sizes)).toEqual(new Set(["16px"]));
        await context.close();
      }
    });

    test("Tab reaches the preview, shows where the focus is, and the arrow keys turn the insert", async ({
      browser,
    }) => {
      const { page, context } = await open(browser, profile.options);
      const before = await settled(page);
      let reached = false;
      for (let i = 0; i < 40 && !reached; i++) {
        await page.keyboard.press("Tab");
        reached = await page.evaluate(
          () => document.activeElement?.id === "preview",
        );
      }
      expect(reached, "Tab never reached the preview").toBe(true);
      // The ring is drawn inside the canvas: the stage clips anything outside it.
      const ring = await page.evaluate(() => {
        const canvas = document.getElementById("preview") as HTMLElement;
        const style = getComputedStyle(canvas);
        return {
          style: style.outlineStyle,
          width: Number.parseFloat(style.outlineWidth),
          offset: Number.parseFloat(style.outlineOffset),
          clipped: getComputedStyle(canvas.parentElement as HTMLElement)
            .overflow,
        };
      });
      expect(ring.style).toBe("solid");
      expect(ring.width).toBeGreaterThanOrEqual(2);
      if (ring.clipped !== "visible") expect(ring.offset).toBeLessThan(0);
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      await expect
        .poll(async () => (await pixels(page)).hash, { timeout: 8000 })
        .not.toBe(before.hash);
      await context.close();
    });

    test("a decimal comma is read as a decimal point, typed or in a link", async ({
      browser,
    }) => {
      const { page, context } = await open(browser, profile.options);
      // The fields take text, so the comma reaches the checker.
      await expect(page.locator("#f-top_drop")).toHaveAttribute("type", "text");
      await setValue(page, "top_drop", "1,5");
      await expect(page.locator("#f-top_drop")).toHaveValue("1,5");
      await expect(page.locator("#error-top_drop")).toBeHidden();
      await expect(page.locator('[data-derived="ins_h"]').first()).toHaveText(
        "38.5",
      );
      await setValue(page, "fit_clear", "0,5");
      await expect(page.locator('[data-derived="ins_w"]').first()).toHaveText(
        "53",
      );
      await expect(page.locator("#status")).toContainText(
        "The values fit together.",
      );
      // Not "15" or "05": a value only a comma could make is refused for its size.
      await setValue(page, "scoop_r", "4,5");
      await expect(page.locator("#error-scoop_r")).toBeVisible();
      await expect(page.locator("#error-scoop_r")).toContainText("4.5 mm");
      await context.close();

      const linked = await open(browser, profile.options, "?label_w=40,5");
      await expect(linked.page.locator("#f-label_w")).toHaveValue("40,5");
      await expect(linked.page.locator("#status")).toContainText(
        "The values fit together.",
      );
      await expect
        .poll(() => new URL(linked.page.url()).searchParams.get("label_w"))
        .toBe("40,5");
      await linked.context.close();
    });
  });
}

test.describe("insert generator at 320 px", () => {
  const narrow: Profile["options"] = {
    viewport: { width: 320, height: 700 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    acceptDownloads: true,
  };

  for (const path of [
    "",
    "?scoop_r=45&label_w=80",
    "?box_in_w=30&box_in_d=120&box_in_h=60&label_w=20&scoop_r=40",
    "?box_in_w=300&box_in_d=300&box_in_h=200",
  ]) {
    test(`nothing overflows sideways: ${path || "the defaults"}`, async ({
      browser,
    }) => {
      const { page, context, watched } = await open(browser, narrow, path);
      await settled(page);
      const overflow = await page.evaluate(() => {
        const wide: string[] = [];
        const limit = document.documentElement.clientWidth;
        for (const element of document.querySelectorAll("body *")) {
          const box = element.getBoundingClientRect();
          if (box.width > 0 && (box.right > limit + 0.5 || box.left < -0.5)) {
            wide.push(
              `${element.tagName.toLowerCase()}.${element.className} ${Math.round(box.left)}..${Math.round(box.right)}`,
            );
          }
        }
        return {
          scroll: document.documentElement.scrollWidth,
          client: limit,
          wide,
        };
      });
      expect(overflow.scroll).toBeLessThanOrEqual(overflow.client);
      expect(overflow.wide).toEqual([]);
      expect(watched.problems).toEqual([]);
      await context.close();
    });
  }

  test("the landing page does not overflow either", async ({ browser }) => {
    const context = await browser.newContext(narrow);
    const page = await context.newPage();
    await page.goto(`${origin}${BASE_PATH}`);
    const scroll = await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    );
    expect(scroll).toBe(true);
    await context.close();
  });
});

test("without WebGL the page says so and the downloads still work", async ({
  browser,
}) => {
  const { page, context, watched } = await open(
    browser,
    PROFILES[1].options,
    "",
    async (c) => {
      await c.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (
          this: HTMLCanvasElement,
          kind: string,
          ...rest: unknown[]
        ) {
          if (/webgl/i.test(kind)) return null;
          return (original as (...a: unknown[]) => unknown).call(
            this,
            kind,
            ...rest,
          );
        } as typeof original;
      });
    },
  );
  await expect(page.locator("#stage-nogl")).toBeVisible();
  await expect(page.locator("#stage-nogl")).toContainText("WebGL");
  await expect(page.locator("#views")).toBeHidden();
  // The outline switch does nothing without a picture, so it is not shown.
  await expect(page.locator("#show-bin")).toBeHidden();
  await expect(page.locator("label.check")).toBeHidden();
  // The form, the checks and the downloads work.
  await expect(page.locator("#download-stl")).toBeEnabled();
  await setValue(page, "scoop_r", "45");
  await expect(page.locator("#error-scoop_r")).toBeVisible();
  await expect(page.locator("#download-stl")).toBeDisabled();
  await setValue(page, "scoop_r", "18");
  const saved = await download(page, "#download-stl");
  expect(saved.name).toBe("bindex-scoop-insert-54x54x40.stl");
  expect(saved.bytes.length).toBe(84 + 50 * saved.bytes.readUInt32LE(80));
  expect(watched.problems).toEqual([]);
  await context.close();
});

test("in the dark colour scheme the page is dark and the picture still draws", async ({
  browser,
}) => {
  const { page, context, watched } = await open(browser, {
    ...PROFILES[1].options,
    colorScheme: "dark",
  });
  const drawn = await settled(page);
  expect(drawn.drawn).toBeGreaterThan(2000);
  const background = await page.evaluate(() => {
    const [r, g, b] = getComputedStyle(document.body)
      .backgroundColor.match(/[\d.]+/g)
      ?.map(Number) ?? [255, 255, 255];
    return (r + g + b) / 3;
  });
  expect(background).toBeLessThan(80);
  // The light scheme draws the same shape in other colours.
  const light = await open(browser, {
    ...PROFILES[1].options,
    colorScheme: "light",
  });
  const lightDrawn = await settled(light.page);
  expect(lightDrawn.hash).not.toBe(drawn.hash);
  expect(watched.problems).toEqual([]);
  await light.context.close();
  await context.close();
});

test("the picture keeps clear of the zoom buttons in every view, even in a short stage", async ({
  browser,
}) => {
  const { page, context } = await open(browser, {
    viewport: { width: 320, height: 700 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  for (const view of ["front", "back", "top", "side"]) {
    await page.locator(`#views button[data-view="${view}"]`).click();
    await expect(page.locator("#preview")).toHaveAttribute("data-view", view);
    const now = await settled(page);
    expect(now.drawn, view).toBeGreaterThan(1000);
    // Pixels drawn in the bottom 52 CSS px, where the buttons sit.
    const under = await page.evaluate(() => {
      const canvas = document.getElementById("preview") as HTMLCanvasElement;
      const ratio = canvas.height / canvas.clientHeight;
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const context = copy.getContext("2d") as CanvasRenderingContext2D;
      context.drawImage(canvas, 0, 0);
      const top = Math.round(canvas.height - 52 * ratio);
      const data = context.getImageData(
        0,
        top,
        copy.width,
        canvas.height - top,
      ).data;
      let count = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) count += 1;
      return count;
    });
    expect(under, `${view}: pixels under the zoom buttons`).toBe(0);
  }
  await context.close();
});

test("the site asks for nothing outside its own folder", async ({
  browser,
}) => {
  const { page, context, watched } = await open(browser, PROFILES[1].options);
  await settled(page);
  // Every request went to the test's own server and stayed under /Bindex/.
  for (const url of watched.requests) {
    const parsed = new URL(url);
    expect(parsed.origin).toBe(origin);
    expect(parsed.pathname.startsWith(BASE_PATH), url).toBe(true);
  }
  await context.close();
});

/**
 * The second page of the site: the Gridfinity bin with a label shelf. It
 * shares the insert page's stylesheet, viewer and file writers, so these
 * tests cover what is its own: the choices, its checks, its files.
 */
const GRIDFINITY = "../gridfinity/";

for (const profile of PROFILES) {
  test.describe(`Gridfinity bin generator at a ${profile.name} size`, () => {
    test("loads with no error, asks nothing of another origin, and draws the bin", async ({
      browser,
    }) => {
      const { page, context, watched } = await open(
        browser,
        profile.options,
        GRIDFINITY,
      );
      await expect(page.locator("h1")).toHaveText(
        "Gridfinity bin with a shelf for a label",
      );
      const first = await settled(page);
      expect(first.drawn).toBeGreaterThan(2000);
      expect(first.colours).toBeGreaterThan(8);
      await expect(page.locator("#status")).toHaveText(
        "The values fit together.",
      );
      await expect(page.locator("#caption")).toHaveText(
        "Bin 2 x 1 x 6 units, 83.5 x 41.5 x 46.4 mm (width x depth x height)",
      );
      await expect(page.locator('[data-derived="shelf_d"]')).toHaveText(
        "18.65",
      );

      // The grid size changes the picture and the sizes.
      await setValue(page, "grid_y", "2");
      await expect(page.locator('[data-derived="out_d"]')).toHaveText("83.5");
      const second = await settled(page);
      expect(second.hash).not.toBe(first.hash);

      expect(watched.problems).toEqual([]);
      for (const url of watched.requests) {
        const parsed = new URL(url);
        expect(parsed.origin).toBe(origin);
        expect(parsed.pathname.startsWith(BASE_PATH), url).toBe(true);
      }
      await context.close();
    });

    test("the label's edge and what is under it are choices, kept in the address and in the file's name", async ({
      browser,
    }) => {
      const { page, context } = await open(
        browser,
        profile.options,
        GRIDFINITY,
      );
      await settled(page);
      await expect(page.locator("#f-label_edge")).toHaveValue("front");
      await expect(page.locator("#f-label_style")).toHaveValue("slope");

      const slope = await download(page, "#download-stl");
      expect(slope.name).toBe(
        "bindex-gridfinity-bin-2x1x6-label-front-slope-pocket.stl",
      );
      const slopeTriangles = slope.bytes.readUInt32LE(80);
      expect(slope.bytes.length).toBe(84 + 50 * slopeTriangles);

      await page.locator("#f-label_edge").selectOption("back");
      await page.locator("#f-label_style").selectOption("overhang");
      await expect(page).toHaveURL(/\?label_edge=back&label_style=overhang$/);
      const overhang = await download(page, "#download-stl");
      expect(overhang.name).toBe(
        "bindex-gridfinity-bin-2x1x6-label-back-overhang-pocket.stl",
      );
      expect(overhang.bytes.length).toBe(
        84 + 50 * overhang.bytes.readUInt32LE(80),
      );
      expect(overhang.bytes.readUInt32LE(80)).not.toBe(slopeTriangles);
      await expect(page.locator("#download-done")).toContainText(overhang.name);

      const threeMf = await download(page, "#download-3mf");
      expect(threeMf.name).toBe(
        "bindex-gridfinity-bin-2x1x6-label-back-overhang-pocket.3mf",
      );
      const entries = readZip(threeMf.bytes);
      for (const entry of entries) {
        expect(entry.crc, entry.name).toBe(crc32(entry.data));
      }
      expect(
        entries
          .find((entry) => entry.name === "3D/3dmodel.model")
          ?.data.toString("utf8"),
      ).toContain("Gridfinity bin 2 x 1 x 6 units");

      // The scoop and the flat shelf are choices too, each a different shape.
      await page.locator("#f-label_style").selectOption("scoop");
      const scoop = await download(page, "#download-stl");
      expect(scoop.name).toBe(
        "bindex-gridfinity-bin-2x1x6-label-back-scoop-pocket.stl",
      );
      await page.locator("#f-label_pocket").selectOption("no");
      await expect(page).toHaveURL(
        /\?label_edge=back&label_style=scoop&label_pocket=no$/,
      );
      const flat = await download(page, "#download-stl");
      expect(flat.name).toBe(
        "bindex-gridfinity-bin-2x1x6-label-back-scoop.stl",
      );
      expect(flat.bytes.readUInt32LE(80)).toBeLessThan(
        scoop.bytes.readUInt32LE(80),
      );
      // A scoop too large for the bin says how large it can be.
      await setValue(page, "scoop_r", "30");
      await expect(page.locator("#error-scoop_r")).toContainText(
        "Its radius can be 10.95 mm here.",
      );
      await expect(page.locator("#download-stl")).toBeDisabled();
      await setValue(page, "scoop_r", "8");
      await expect(page.locator("#download-stl")).toBeEnabled();
      await page.locator("#f-label_pocket").selectOption("yes");
      await page.locator("#f-label_style").selectOption("overhang");

      // A shelf only as wide as the label, at the left: another shape, another name.
      await page.locator("#f-shelf_width").selectOption("label");
      await page.locator("#f-label_align").selectOption("left");
      const tab = await download(page, "#download-stl");
      expect(tab.name).toBe(
        "bindex-gridfinity-bin-2x1x6-label-back-overhang-tab-left-pocket.stl",
      );
      expect(tab.bytes.length).toBe(84 + 50 * tab.bytes.readUInt32LE(80));
      await expect(page.locator("#preview")).toHaveAttribute(
        "aria-label",
        /a flat shelf only as wide as the label, at the left of the back edge, with the bin open beside it/,
      );

      // Grooves: the file grows by the divider, and the page says so.
      await page.locator("#f-grooves").selectOption("yes");
      const grooved = await download(page, "#download-stl");
      expect(grooved.name).toBe(
        "bindex-gridfinity-bin-2x1x6-label-back-overhang-tab-left-pocket-grooves.stl",
      );
      expect(grooved.bytes.readUInt32LE(80)).toBeGreaterThan(
        tab.bytes.readUInt32LE(80),
      );
      await expect(page.locator("#download-done")).toContainText(
        "with 1 divider",
      );
      await expect(page.locator("#download-note")).toContainText(
        "The files hold the bin and its divider",
      );
      await expect(page.locator("#preview")).toHaveAttribute(
        "aria-label",
        /1 divider stands in grooves on the grid lines, making 2 compartments\./,
      );
      // A shelf along the whole edge covers the only line.
      await page.locator("#f-shelf_width").selectOption("full");
      await expect(page.locator("#download-note")).toContainText(
        "No grid line is clear of the label",
      );
      await expect(page.locator("#download-stl")).toBeEnabled();
      await page.locator("#f-grooves").selectOption("no");
      await page.locator("#f-label_align").selectOption("middle");

      // The link reproduces the choices.
      const reopened = await context.newPage();
      await reopened.goto(page.url());
      await expect(reopened.locator("#f-label_edge")).toHaveValue("back");
      await expect(reopened.locator("#f-label_style")).toHaveValue("overhang");
      await context.close();
    });

    test("a label too wide for its edge is refused with its sentence, and a wider bin clears it", async ({
      browser,
    }) => {
      const { page, context } = await open(
        browser,
        profile.options,
        `${GRIDFINITY}?grid_x=1&label_w=60`,
      );
      const sentence =
        'The label is 60 mm wide, but the front edge has room for 35.6 mm. Make "Units wide" larger, or the label or its margin smaller.';
      await expect(page.locator("#error-label_w")).toHaveText(sentence);
      await expect(page.locator("#status")).toContainText(sentence);
      await expect(page.locator("#f-label_w")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      await expect(page.locator("#download-stl")).toBeDisabled();
      await expect(page.locator("#download-3mf")).toBeDisabled();

      await setValue(page, "grid_x", "2");
      await expect(page.locator("#status")).toHaveText(
        "The values fit together.",
      );
      await expect(page.locator("#download-stl")).toBeEnabled();

      // An overhang in a bin too low for it names the way out.
      await setValue(page, "height_u", "2");
      await page.locator("#f-label_style").selectOption("overhang");
      await expect(page.locator("#error-height_u")).toContainText(
        "or choose the slope",
      );
      await page.locator("#f-label_style").selectOption("slope");
      await expect(page.locator("#status")).toHaveText(
        "The values fit together.",
      );
      await context.close();
    });

    test("every control is at least 44 px and typed text is 16 px", async ({
      browser,
    }) => {
      const { page, context } = await open(
        browser,
        profile.options,
        GRIDFINITY,
      );
      await settled(page);
      const small = await page.evaluate(() => {
        const found: string[] = [];
        for (const element of document.querySelectorAll(
          "button, input, select, header a",
        )) {
          const box = element.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) continue;
          if (box.width < 43.5 || box.height < 43.5) {
            found.push(
              `${element.tagName.toLowerCase()}#${element.id} ${Math.round(box.width)}x${Math.round(box.height)}`,
            );
          }
        }
        return found;
      });
      expect(small).toEqual([]);
      const sizes = await page.evaluate(() =>
        [...document.querySelectorAll("#groups input, #groups select")].map(
          (input) => getComputedStyle(input).fontSize,
        ),
      );
      expect(sizes).toHaveLength(21);
      expect(new Set(sizes)).toEqual(new Set(["16px"]));
      await context.close();
    });
  });
}

for (const path of [
  "",
  "?grid_x=8&grid_y=8&height_u=20&label_w=300&label_edge=left",
  "?grid_x=1&label_w=60&label_style=overhang&height_u=2",
  "?label_style=scoop&scoop_r=90&pocket_r=9&pocket_depth=2&label_margin=0",
]) {
  test(`the Gridfinity page does not overflow sideways at 320 px: ${path || "the defaults"}`, async ({
    browser,
  }) => {
    const { page, context, watched } = await open(
      browser,
      {
        viewport: { width: 320, height: 700 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
      `${GRIDFINITY}${path}`,
    );
    await settled(page);
    const overflow = await page.evaluate(() => {
      const wide: string[] = [];
      const limit = document.documentElement.clientWidth;
      for (const element of document.querySelectorAll("body *")) {
        const box = element.getBoundingClientRect();
        if (box.width > 0 && (box.right > limit + 0.5 || box.left < -0.5)) {
          wide.push(
            `${element.tagName.toLowerCase()}.${element.className} ${Math.round(box.left)}..${Math.round(box.right)}`,
          );
        }
      }
      return { scroll: document.documentElement.scrollWidth, limit, wide };
    });
    expect(overflow.scroll).toBeLessThanOrEqual(overflow.limit);
    expect(overflow.wide).toEqual([]);
    expect(watched.problems).toEqual([]);
    await context.close();
  });
}

test("the landing page links to the Gridfinity bin generator", async ({
  browser,
}) => {
  const context = await browser.newContext(PROFILES[1].options);
  const page = await context.newPage();
  await page.goto(`${origin}${BASE_PATH}`);
  await page
    .getByRole("link", { name: "Open the Gridfinity bin generator" })
    .click();
  await expect(page).toHaveURL(`${origin}${BASE_PATH}gridfinity/`);
  await expect(page.locator("h1")).toHaveText(
    "Gridfinity bin with a shelf for a label",
  );
  await context.close();
});
