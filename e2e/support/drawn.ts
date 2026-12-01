import { randomInt } from "node:crypto";
import { join } from "node:path";
import type { APIRequestContext } from "@playwright/test";
import sharp from "sharp";

/**
 * A drawn picture of a drawer, for the specs that give a place a photo
 * (flows 91 to 93 and the README picture). Never a photograph: it is an SVG of
 * printed bins seen from above with a few simple shapes, rendered with sharp,
 * and it carries the word "illustration".
 *
 * The background shade is random on every call unless `shade` is given, so no
 * two runs share bytes: the server refuses one picture for two places (a 409),
 * and a spec that gives two places a photo needs two different pictures.
 * `variant` 2 moves the shapes, for a retake.
 */
export type DrawnOptions = {
  /** The background, as a CSS colour such as "#d9d6cf". Random when omitted. */
  shade?: string;
  /** 1 (the default) or 2, which moves the shapes about. */
  variant?: 1 | 2;
};

function randomShade(): string {
  // Light, warm greys with a random tint: every call gives other bytes.
  const channel = () => 190 + randomInt(50);
  return `rgb(${channel()},${channel()},${channel()})`;
}

let counter = 0;

/** The SVG of the drawing, 1200 x 900. */
export function drawerSvg(options: DrawnOptions = {}): string {
  const shade = options.shade ?? randomShade();
  const second = options.variant === 2;
  // A drawer seen from above: three printed bins, and what lies in them.
  const bin = (x: number, y: number, w: number, h: number) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18" fill="#f3f4f6" stroke="#8d96a1" stroke-width="5"/>
<rect x="${x + 14}" y="${y + 14}" width="${w - 28}" height="${h - 28}" rx="10" fill="#e4e7eb"/>`;
  const shapes = second
    ? `<rect x="640" y="190" width="340" height="150" rx="26" fill="#3a4350"/>
<rect x="670" y="215" width="120" height="16" rx="8" fill="#9fb0c4"/>
<rect x="250" y="520" width="90" height="40" rx="6" fill="#5b6572"/>
<rect x="370" y="560" width="90" height="40" rx="6" fill="#5b6572"/>
<rect x="500" y="520" width="90" height="40" rx="6" fill="#5b6572"/>
<rect x="760" y="560" width="64" height="64" rx="6" fill="#2f6f9f"/>
<circle cx="300" cy="260" r="64" fill="#c98f6b"/>`
    : `<rect x="210" y="200" width="340" height="150" rx="26" fill="#3a4350"/>
<rect x="240" y="225" width="120" height="16" rx="8" fill="#9fb0c4"/>
<rect x="690" y="210" width="90" height="40" rx="6" fill="#5b6572"/>
<rect x="810" y="250" width="90" height="40" rx="6" fill="#5b6572"/>
<rect x="690" y="300" width="90" height="40" rx="6" fill="#5b6572"/>
<rect x="260" y="560" width="64" height="64" rx="6" fill="#2f6f9f"/>
<circle cx="860" cy="620" r="64" fill="#c98f6b"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
<rect width="1200" height="900" fill="${shade}"/>
<rect x="60" y="60" width="1080" height="780" rx="30" fill="#b6bcc4" stroke="#7d8691" stroke-width="6"/>
${bin(110, 110, 480, 340)}
${bin(630, 110, 460, 340)}
${bin(110, 490, 480, 300)}
${bin(630, 490, 460, 300)}
${shapes}
<text x="1130" y="880" font-family="Helvetica, Arial, sans-serif" font-size="30" fill="#4b525c" text-anchor="end">illustration</text>
</svg>`;
}

/** Writes a drawn drawer into `directory` and returns the file's path. */
export async function drawnDrawer(
  directory: string,
  options: DrawnOptions = {},
): Promise<string> {
  counter += 1;
  const file = join(directory, `drawer-${Date.now()}-${counter}.jpg`);
  await sharp(Buffer.from(drawerSvg(options)))
    .jpeg({ quality: 88 })
    .toFile(file);
  return file;
}

/** The same drawing as bytes, for an upload made without a file on disk. */
export async function drawnDrawerBytes(
  options: DrawnOptions = {},
): Promise<Buffer> {
  return sharp(Buffer.from(drawerSvg(options)))
    .jpeg({ quality: 88 })
    .toBuffer();
}

/**
 * A drawn picture of an open bag with what it holds, for the specs and the
 * README picture that give a bag (a place of kind `bag`) a photo (design-spec
 * amendment 44). Never a photograph: variant 1 is coiled cables, an SD card and
 * a card reader; variant 2 is two chargers and a cable. The two differ in
 * bytes, as the server refuses one picture for two places. It carries the word
 * "illustration". The shapes alone, without the `<svg>` around them, are
 * `bagInner` (the boards draw them as the stand-in of a photo).
 */
export function bagInner(variant: 1 | 2 = 1): string {
  const coil = (cx: number, cy: number, r: number, color: string) =>
    [r, r * 0.74, r * 0.48, r * 0.24]
      .map(
        (radius) =>
          `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="${color}" stroke-width="14"/>`,
      )
      .join("");
  const bag = `<rect width="1200" height="900" fill="${variant === 1 ? "#d9d6cf" : "#d2d6d9"}"/>
<path d="M170 150 H1030 L1070 800 Q600 850 130 800 Z" fill="#f4f6f8" stroke="#9aa3ad" stroke-width="6"/>
<path d="M170 215 H1030" stroke="#c4cad1" stroke-width="4" stroke-dasharray="18 12"/>
<rect x="210" y="160" width="780" height="34" fill="#e6eaee"/>`;
  const things =
    variant === 1
      ? `${coil(380, 470, 120, "#3a4350")}${coil(640, 560, 100, "#2f6f9f")}
<rect x="800" y="330" width="150" height="190" rx="12" fill="#2a2f36"/><rect x="822" y="350" width="106" height="14" fill="#c98f6b"/><rect x="830" y="380" width="22" height="40" fill="#e9c46a"/><rect x="866" y="380" width="22" height="40" fill="#e9c46a"/><rect x="902" y="380" width="22" height="40" fill="#e9c46a"/>
<path d="M740 620 h170 v110 h-120 l-50 -50 z" fill="#5b6572"/><rect x="765" y="650" width="120" height="24" fill="#9fb0c4"/>`
      : `<rect x="250" y="330" width="260" height="190" rx="22" fill="#3a4350"/><rect x="280" y="360" width="110" height="16" rx="8" fill="#9fb0c4"/><rect x="510" y="400" width="90" height="26" fill="#9fb0c4"/>
<rect x="640" y="400" width="300" height="220" rx="22" fill="#5b6572"/><rect x="680" y="440" width="150" height="16" rx="8" fill="#c9d3de"/><rect x="940" y="480" width="70" height="24" fill="#c9d3de"/>
<path d="M300 700 Q500 620 700 710 T980 690" fill="none" stroke="#2f6f9f" stroke-width="16"/>`;
  return `${bag}${things}<text x="1130" y="880" font-family="Helvetica, Arial, sans-serif" font-size="30" fill="#4b525c" text-anchor="end">illustration</text>`;
}

/** The drawing of an open bag as bytes (a JPEG, 1200 x 900). */
export async function drawnBagBytes(variant: 1 | 2 = 1): Promise<Buffer> {
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">${bagInner(variant)}</svg>`,
    ),
  )
    .jpeg({ quality: 88 })
    .toBuffer();
}

/** Makes the drawing of an open bag the photo of a place (as `putDrawnPhoto` does for a drawer). */
export async function putDrawnBagPhoto(
  page: PageApi,
  baseURL: string,
  locationId: string,
  variant: 1 | 2 = 1,
): Promise<string> {
  const response = await page.request.post("/api/v1/photos", {
    multipart: {
      file: {
        name: "bag.jpg",
        mimeType: "image/jpeg",
        buffer: await drawnBagBytes(variant),
      },
      kind: "location",
      locationId,
      replace: "true",
    },
    headers: { origin: baseURL },
  });
  if (!response.ok()) {
    throw new Error(
      `POST /api/v1/photos: ${response.status()} ${await response.text()}`,
    );
  }
  return ((await response.json()) as { id: string }).id;
}

// -- giving a place its loose contents through the API -------------------------------------

/**
 * `page.request` and the address it signs in on, as the specs that arrange
 * loose contents have them (`app.page` and `baseURL`).
 */
export type PageApi = {
  request: APIRequestContext;
};

/**
 * Makes a drawn picture the place's photo (`POST /api/v1/photos` with
 * `replace=true`), signed in as the page is. Returns the photo's id.
 */
export async function putDrawnPhoto(
  page: PageApi,
  baseURL: string,
  locationId: string,
  options: DrawnOptions = {},
): Promise<string> {
  const response = await page.request.post("/api/v1/photos", {
    multipart: {
      file: {
        name: "drawer.jpg",
        mimeType: "image/jpeg",
        buffer: await drawnDrawerBytes(options),
      },
      kind: "location",
      locationId,
      replace: "true",
    },
    headers: { origin: baseURL },
  });
  if (!response.ok()) {
    throw new Error(
      `POST /api/v1/photos: ${response.status()} ${await response.text()}`,
    );
  }
  return ((await response.json()) as { id: string }).id;
}

/**
 * Saves a place's list of loose contents (`PUT .../loose-contents`) from its
 * current revision, and returns the answer's `rev`.
 */
export async function putLooseList(
  page: PageApi,
  baseURL: string,
  locationId: string,
  lines: string[],
): Promise<number> {
  const path = `/api/v1/locations/${locationId}/loose-contents`;
  const current = await page.request.get(path);
  if (!current.ok()) {
    throw new Error(`GET ${path}: ${current.status()} ${await current.text()}`);
  }
  const { rev } = (await current.json()) as { rev: number };
  const saved = await page.request.put(path, {
    data: { lines, rev },
    headers: { origin: baseURL },
  });
  if (!saved.ok()) {
    throw new Error(`PUT ${path}: ${saved.status()} ${await saved.text()}`);
  }
  return ((await saved.json()) as { rev: number }).rev;
}
