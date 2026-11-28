import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { cell, createBox, createItem, type ItemMade, tag } from "./data";
import { type App, expect, test } from "./test";

/**
 * What the live-scanner specs (flows 27 to 29) share: the scene a project
 * plays, the items that carry the scene's codes, and the checks of where a
 * marker is. Where the clip draws each code comes from
 * e2e/fixtures/scan-scenes.json, which make-scan-video.mjs draws from too.
 */

type Page = App["page"];

export type SceneCode = { code: string; cx: number; cy: number };

export type Scene = {
  name: string;
  /** The clip's size. */
  frame: { width: number; height: number };
  /** What Chrome delivers of it (it centre-crops a 720 x 1280 clip to 720 x 1080). */
  video: { width: number; height: number };
  /** Side of a code's symbol (quiet zone not counted), in pixels of the clip. */
  symbol: number;
  codes: SceneCode[];
};

type ScenesFile = {
  frame: { width: number; height: number };
  modules: number;
  scale: number;
  scenes: Record<
    string,
    {
      frame?: { width: number; height: number };
      video?: { width: number; height: number };
      codes: SceneCode[];
    }
  >;
};

/** The scene the current project plays (its `metadata.scene`). */
export function currentScene(): Scene {
  const name = test.info().project.metadata.scene as string | null;
  if (!name) throw new Error("this project has no scene");
  const file = JSON.parse(
    readFileSync(join(__dirname, "../fixtures/scan-scenes.json"), "utf8"),
  ) as ScenesFile;
  const scene = file.scenes[name];
  if (!scene) throw new Error(`no scene ${name}`);
  const frame = scene.frame ?? file.frame;
  return {
    name,
    frame,
    video: scene.video ?? frame,
    symbol: file.modules * file.scale,
    codes: scene.codes,
  };
}

/** Puts a known code on an item: a clip is a fixed picture, and codes are random. */
export async function giveCode(itemId: string, code: string): Promise<void> {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is not set.");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    // The same scene runs at a phone and at a desktop size: free the code first.
    const spare = Array.from(
      { length: 6 },
      () => "0123456789ABCDEFGHJKMNPQRSTVWXYZ"[Math.floor(Math.random() * 32)],
    ).join("");
    await client.query(
      "update public_codes set code = $1 where code = $2 and item_id is distinct from $3",
      [spare, code, itemId],
    );
    const result = await client.query(
      "update public_codes set code = $1 where item_id = $2",
      [code, itemId],
    );
    expect(result.rowCount).toBe(1);
  } finally {
    await client.end();
  }
}

export type SceneItem = { code: string; item: ItemMade; name: string };

/** One item, five in stock, for every code of the scene. */
export async function arrangeScene(
  app: App,
  scene: Scene,
): Promise<SceneItem[]> {
  const id = tag();
  const box = await createBox(app.api, {
    name: `Scene box ${id}`,
    rows: 2,
    cols: 3,
  });
  const names = ["A1", "A2", "A3", "B1", "B2", "B3"];
  const made: SceneItem[] = [];
  for (const [index, entry] of scene.codes.entries()) {
    const name = `Scene part ${index + 1} ${id}`;
    const item = await createItem(app.api, {
      name,
      spec: "M3 x 5",
      placement: {
        locationId: cell(box, names[index] ?? "B3").id,
        quantity: 5,
      },
    });
    await giveCode(item.id, entry.code);
    made.push({ code: entry.code, item, name });
  }
  return made;
}

/** Fails the test on any Content-Security-Policy violation (read the array at the end). */
export async function trackCspViolations(page: Page): Promise<string[]> {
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
  return violations;
}

export async function quantityOf(app: App, item: ItemMade): Promise<number> {
  return (await app.api.get<{ quantity: number }>(`/api/v1/items/${item.id}`))
    .quantity;
}

/** The marker button of a code. */
export const markerOf = (page: Page, code: string) =>
  page.locator(`button[data-marker="${code}"]`);

/** The caption: the one live status region on the scanner. */
export const caption = (page: Page) => page.locator("[data-scan-caption]");

/**
 * Where the clip draws a code on the screen, worked out in the browser from
 * the video element as it is really laid out, independently of the app's own
 * mapping: the picture is scaled by the larger of the two ratios (object-fit:
 * cover) and centred in the video's box.
 */
export async function onScreen(page: Page, scene: Scene, entry: SceneCode) {
  const box = await page.evaluate(() => {
    const video = document.querySelector("video");
    if (!video) throw new Error("no video");
    const rect = video.getBoundingClientRect();
    return {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      videoWidth: video.videoWidth,
      videoHeight: video.videoHeight,
    };
  });
  // The video is the clip as Chrome delivers it (a clip that is taller than 16:9 is centre-cut), at whatever size it plays.
  const scale = Math.max(
    box.width / box.videoWidth,
    box.height / box.videoHeight,
  );
  const perClipPixel = (box.videoWidth / scene.video.width) * scale;
  const cutX = (scene.frame.width - scene.video.width) / 2;
  const cutY = (scene.frame.height - scene.video.height) / 2;
  return {
    x:
      box.left +
      (box.width - box.videoWidth * scale) / 2 +
      (entry.cx - cutX) * perClipPixel,
    y:
      box.top +
      (box.height - box.videoHeight * scale) / 2 +
      (entry.cy - cutY) * perClipPixel,
    size: scene.symbol * perClipPixel,
    video: { width: box.videoWidth, height: box.videoHeight },
  };
}

/**
 * How far a marker may be from its code, in CSS pixels. Measured on the phone
 * (390 px) and the desktop (1440 px) projects the markers are within 0.6 px;
 * 3 px leaves room for a different Chrome without letting a wrong mapping through
 * (a missed crop offset or scale is tens of pixels).
 */
export const CENTRE_TOLERANCE = 3;

/**
 * Checks that the marker of each code is on it: the middle of the drawn
 * outline and of the tap target are within CENTRE_TOLERANCE px of the code's
 * middle on the screen, and the outline is about as large as the code (within
 * 15%). Waits for the markers to appear first.
 */
export async function expectMarkersOnCodes(
  page: Page,
  scene: Scene,
  codes: SceneCode[],
): Promise<void> {
  for (const entry of codes) {
    await expect(markerOf(page, entry.code)).toBeVisible({ timeout: 30_000 });
  }
  for (const entry of codes) {
    const want = await onScreen(page, scene, entry);
    expect(want.video.width, "the clip is playing at its size").toBe(
      scene.video.width,
    );
    expect(want.video.height, "the clip is playing at its size").toBe(
      scene.video.height,
    );
    const outline = await page
      .locator(`[data-marker-outline="${entry.code}"] polygon`)
      .last()
      .getAttribute("points");
    const points = (outline ?? "")
      .trim()
      .split(/\s+/)
      .map((pair) => pair.split(",").map(Number) as [number, number]);
    expect(points, `outline of ${entry.code}`).toHaveLength(4);
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    const drawn = {
      x: (Math.min(...xs) + Math.max(...xs)) / 2,
      y: (Math.min(...ys) + Math.max(...ys)) / 2,
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    };
    // The page's own coordinates are those of the video's box, which starts at the page's origin on this screen.
    const stage = await page.evaluate(() => {
      const rect = document.querySelector("video")?.getBoundingClientRect();
      return { left: rect?.left ?? 0, top: rect?.top ?? 0 };
    });
    const label = `marker ${entry.code}`;
    expect(
      Math.abs(stage.left + drawn.x - want.x),
      `${label}: outline centre x`,
    ).toBeLessThanOrEqual(CENTRE_TOLERANCE);
    expect(
      Math.abs(stage.top + drawn.y - want.y),
      `${label}: outline centre y`,
    ).toBeLessThanOrEqual(CENTRE_TOLERANCE);
    expect(drawn.width, `${label}: outline width`).toBeGreaterThan(
      want.size * 0.9,
    );
    expect(drawn.width, `${label}: outline width`).toBeLessThan(
      want.size * 1.1,
    );
    expect(drawn.height, `${label}: outline height`).toBeGreaterThan(
      want.size * 0.9,
    );
    expect(drawn.height, `${label}: outline height`).toBeLessThan(
      want.size * 1.1,
    );
    const button = await markerOf(page, entry.code).boundingBox();
    if (!button) throw new Error(`${label}: no tap target`);
    expect(
      Math.abs(button.x + button.width / 2 - want.x),
      `${label}: target centre x`,
    ).toBeLessThanOrEqual(CENTRE_TOLERANCE);
    expect(
      Math.abs(button.y + button.height / 2 - want.y),
      `${label}: target centre y`,
    ).toBeLessThanOrEqual(CENTRE_TOLERANCE);
  }
}

/** Every marker's tap target is at least 44 x 44 px, and a tap on a code's middle reaches that code. */
export async function expectTargets(
  page: Page,
  scene: Scene,
  codes: SceneCode[],
): Promise<void> {
  for (const entry of codes) {
    await expect(markerOf(page, entry.code)).toBeVisible({ timeout: 30_000 });
  }
  for (const entry of codes) {
    const box = await markerOf(page, entry.code).boundingBox();
    if (!box) throw new Error(`no tap target for ${entry.code}`);
    expect(box.width, `${entry.code} target width`).toBeGreaterThanOrEqual(44);
    expect(box.height, `${entry.code} target height`).toBeGreaterThanOrEqual(
      44,
    );
    const want = await onScreen(page, scene, entry);
    const hit = await page.evaluate(
      ([x, y]) =>
        document
          .elementFromPoint(x as number, y as number)
          ?.getAttribute("data-marker") ?? null,
      [want.x, want.y],
    );
    expect(hit, `a tap on the middle of ${entry.code}`).toBe(entry.code);
  }
}

/** Saves a screenshot when SCAN_SHOTS_DIR is set (for looking at the scenes by eye). */
export async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.SCAN_SHOTS_DIR;
  if (!dir) return;
  const size = page.viewportSize();
  await page.screenshot({
    path: join(dir, `${name}-${size?.width ?? 0}x${size?.height ?? 0}.png`),
  });
}

/** Like `shot`, at the phone's size and again at the desktop's, for a page that is not tied to a project's size. */
export async function shotBothSizes(page: Page, name: string): Promise<void> {
  if (!process.env.SCAN_SHOTS_DIR) return;
  const before = page.viewportSize();
  for (const size of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(400);
    await shot(page, name);
  }
  if (before) await page.setViewportSize(before);
}
