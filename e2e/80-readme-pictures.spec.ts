import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve, sep } from "node:path";
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Page,
} from "@playwright/test";
import { Client } from "pg";
import sharp from "sharp";
import {
  README_PICTURES,
  type ReadmePicture,
} from "../test/helpers/readme-pictures";
import {
  cell,
  createBox,
  createItem,
  createPlace,
  ensurePrinter,
} from "./support/data";
import { putDrawnBagPhoto, putDrawnPhoto, putLooseList } from "./support/drawn";
import { e2eEnv } from "./support/env";
import { fakePrinter } from "./support/printer-control";
import { type Api, expect, test } from "./support/test";

/**
 * Flow 80: renews the pictures of the README (docs/screenshots).
 *
 * This is not a test of the app. It makes the pictures, and it only does so
 * when asked, so a normal run of the suite never rewrites a file:
 *
 *   npm run build
 *   E2E_DATABASE_URL=postgres://.../bindex_e2e README_PICTURES=1 \
 *     npx playwright test e2e/80-readme-pictures.spec.ts
 *
 * The run uses the suite's own stack: the production build, the throw-away
 * database (global setup empties it first), the fake Zebra printer and, for
 * the scanner, a clip of a label played as the camera. It creates exactly the
 * sample data of design/screens.md and nothing else, so the same run gives the
 * same pictures. Pictures may show only that data, the placeholder address
 * bindex.example.com and the printer address 192.0.2.10; the page shows the
 * fake printer's own address, so the two printer fields are rewritten on the
 * page just before the picture is taken (as a placeholder is in a document).
 *
 * README_PICTURES_ONLY=name,name makes only those files (the data is still
 * made); README_PICTURES_DIR writes somewhere other than docs/screenshots.
 *
 * Gridfinity drawers (design-spec amendment 36): the data below is the data
 * of design/screens.md without the grid screens' sample data, so Drawer 2 has
 * no grid here and none of these pictures shows a drawer page with one. The
 * pictures that were made before drawers had grids and would look different
 * when renewed are the ones of Box 01's page (box-phone.png, place-desktop.png
 * and the box half of hero.png: the button "Merge or split compartments" sits
 * under the map's key since amendment 36). A picture of a drawer or shelf with
 * no grid offers Add here, then Grid; no picture here shows one. Every phone
 * picture of a place page is the viewport, so the fixed Add here bar above the
 * tab bar shows in it (design-spec amendment 50); the desktop picture shows
 * Add here beside the page's title.
 * Worth adding when the README is next given pictures: the drawer page with
 * its bins' map (screens M20, frame B3), Arrange bins with a bin chosen (B5),
 * the Add a grid sheet with the spare stated (U1) and a bin's page (M21, C3).
 * They need Drawer 2's grid and bins made first, through
 * POST /api/v1/locations/{id}/grid and /bins, and a name in
 * test/helpers/readme-pictures.ts and a use in README.md each. The one
 * picture that has them is loose-contents-phone.png (Bin 4's page, with its
 * drawn photo and its list of loose contents); it is made after every other
 * picture, because it gives Drawer 2 its grid and bins, which none of the
 * earlier ones may show. storage-box-phone.png is made just before it, on the
 * Wall rack of the sample: Box 07 (a storage box) with four bags, two with a
 * drawn photo and a list, in the dark theme. A storage box is in the Places
 * tree and its bags' lists are found by a search ("SD cards"), so no picture
 * made earlier may show it. put-away-phone.png is made after every other one:
 * it keeps the heat-set insert in bags of 20 (a bagged part, which the earlier
 * pictures of its page and label must not show) and remembers the made-up
 * barcode 5012345678900 for it, and a camera that plays a drawn packet with
 * that number (and the word "illustration") reads it in Put away, so the sheet
 * is the one a scan opens.
 *
 * Sizes: a phone picture is 780 px wide (a 390 px screen at 2x), a desktop one
 * 2880 px wide (1440 px at 2x), hero.png is 1600 x 800 and labels.png 1600 x
 * 260. The height of a phone or desktop picture is the viewport's height,
 * fixed below, so every run gives the same size.
 */

const REQUESTED = process.env.README_PICTURES === "1";
const ONLY = (process.env.README_PICTURES_ONLY ?? "")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);
const OUT = process.env.README_PICTURES_DIR
  ? resolve(process.env.README_PICTURES_DIR)
  : resolve(__dirname, "..", "docs", "screenshots");
const SITE = resolve(__dirname, "..", "site");

test.skip(
  !REQUESTED,
  "The README pictures are made only when README_PICTURES=1 is set.",
);

const DESKTOP_WIDTH = 1440;

/** The viewport heights, in CSS pixels. */
const HEIGHT = {
  inventoryPhone: 844,
  itemPhone: 748,
  itemLabelPhone: 844,
  boxPhone: 1085,
  scanPhone: 844,
  // 940 before the Picture field (design-spec amendment 48) and its 156 px and
  // the 16 px gap below it: the frame still ends where it ended, after Category.
  addPhone: 940 + 156 + 16,
  checkPhone: 880,
  cabinetPhone: 824,
  categoryPhone: 844,
  runSizesPhone: 980,
  runPlacesPhone: 844,
  loosePhone: 1000,
  storagePhone: 960,
  putAwayPhone: 960,
  inventoryDesktop: 1612,
  placeDesktop: 1135,
  printerDesktop: 1020,
  apiDesktop: 1176,
  heroItem: 1100,
  heroBox: 1154,
} as const;

const SECOND = 1000;

// -- encoding ---------------------------------------------------------------------

/** A palette PNG, which is how the pictures stay small. */
async function encode(png: Buffer): Promise<Buffer> {
  return sharp(png)
    .png({ palette: true, colours: 256, compressionLevel: 9, effort: 10 })
    .toBuffer();
}

const written: {
  name: string;
  width: number;
  height: number;
  bytes: number;
}[] = [];

async function save(
  name: ReadmePicture,
  png: Buffer,
  size: { width: number; height?: number },
): Promise<void> {
  const bytes = await encode(png);
  const meta = await sharp(bytes).metadata();
  expect(meta.width, `${name} width`).toBe(size.width);
  if (size.height !== undefined) {
    expect(meta.height, `${name} height`).toBe(size.height);
  }
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, name), bytes);
  written.push({
    name,
    width: meta.width ?? 0,
    height: meta.height ?? 0,
    bytes: bytes.length,
  });
}

const wanted = (name: ReadmePicture) =>
  ONLY.length === 0 || ONLY.includes(name);

// -- browser helpers ----------------------------------------------------------------

type Storage = Awaited<ReturnType<BrowserContext["storageState"]>>;

type Opened = {
  context: BrowserContext;
  page: Page;
  problems: string[];
};

async function openContext(
  browser: Browser,
  storageState: Storage | undefined,
  options: {
    width: number;
    height: number;
    phone: boolean;
    scheme?: "light" | "dark";
    camera?: boolean;
  },
): Promise<Opened> {
  const context = await browser.newContext({
    viewport: { width: options.width, height: options.height },
    deviceScaleFactor: 2,
    isMobile: options.phone,
    hasTouch: options.phone,
    colorScheme: options.scheme ?? "light",
    storageState,
    permissions: options.camera ? ["camera"] : [],
    baseURL: e2eEnv("E2E_APP_URL"),
  });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      problems.push(`console error on ${page.url()}: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => {
    problems.push(`page error on ${page.url()}: ${error.message}`);
  });
  return { context, page, problems };
}

async function hydrated(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    Object.keys(document).some((key) => key.startsWith("__reactContainer")),
  );
}

/** Opens a path and waits for the page to be live. */
async function go(page: Page, path: string): Promise<void> {
  const response = await page.goto(path, { waitUntil: "load" });
  expect(response?.status(), `status of ${path}`).toBeLessThan(400);
  await hydrated(page);
}

/**
 * Everything a picture must have before it is taken: the pictures of parts
 * loaded (a picture that failed to load is hidden by the app, and would leave
 * a hole), the fonts ready, nothing focused or selected, no toast.
 */
async function settle(page: Page, pictures = 0): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  // Only the pictures on the screen count: the app also holds copies of the
  // pictures for the other layout, hidden, and a hidden lazy one never loads.
  if (pictures > 0) {
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              [...document.images].filter(
                (image) =>
                  image.getBoundingClientRect().width > 0 &&
                  image.naturalWidth > 0 &&
                  image.src.includes("/api/v1/part-pictures"),
              ).length,
          ),
        { message: "pictures of parts on the screen", timeout: 30 * SECOND },
      )
      .toBeGreaterThanOrEqual(pictures);
  }
  await page.waitForFunction(
    () =>
      [...document.images]
        .filter((image) => image.getBoundingClientRect().width > 0)
        .every((image) => image.complete && image.naturalWidth > 0),
    undefined,
    { timeout: 30 * SECOND },
  );
  await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    active?.blur?.();
    window.getSelection()?.removeAllRanges();
  });
  // No toast: the toast area is the fixed block that holds an output and an alert.
  await expect(
    page.locator("div.fixed:has(> div > output) :is(output, [role=alert])", {
      hasText: /\S/,
    }),
  ).toHaveCount(0);
  await page.waitForTimeout(600);
}

async function shoot(page: Page): Promise<Buffer> {
  return page.screenshot({ type: "png", animations: "disabled" });
}

// -- the sample data of design/screens.md ---------------------------------------------

type Sample = {
  box01: { code: string; id: string };
  b2: { code: string; id: string };
  insert: { id: string; code: string };
  cabinet: { code: string };
  /** Drawer 2 of the tool cabinet, which gets its grid and bins in the last picture. */
  drawer2: { id: string; code: string };
  driver: { id: string };
  /** Compartment F1 of Box 02, which stays empty until the run sample. */
  box02F1: string;
  /** The shelf "Wall rack" in the Garage, where the storage box of the last pictures goes. */
  wallRack: { id: string };
};

const SHORT_CODE = "7K2Q9X";

async function withDatabase<T>(
  run: (client: Client) => Promise<T>,
): Promise<T> {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is not set.");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

/**
 * The date of the older movements: 2 and 12 November of last year. Always last
 * year's, so that they are more than a week old on any day of the year: a
 * movement under a week old is shown as a weekday and time ("Thu 10:15"), not
 * as a date ("12 Nov"), and the label card of the picture would change with the
 * day the generator runs.
 */
function movementDay(day: number, now: Date): Date {
  return new Date(now.getFullYear() - 1, 10, day, 10, 15);
}

async function createSample(api: Api): Promise<Sample> {
  const office = await createPlace(api, { kind: "room", name: "Office" });
  const shelfA = await createPlace(api, {
    kind: "shelf",
    name: "Shelf A",
    parentId: office.id,
  });
  const box01 = await createBox(api, {
    name: "Box 01",
    notes: "Inserts & nuts",
    rows: 4,
    cols: 6,
    parentId: shelfA.id,
  });
  const box02 = await createBox(api, {
    name: "Box 02",
    notes: "M3 screws",
    rows: 4,
    cols: 6,
    parentId: shelfA.id,
  });
  const box03 = await createBox(api, {
    name: "Box 03",
    notes: "Magnets & bearings",
    rows: 3,
    cols: 4,
    parentId: shelfA.id,
  });
  // E3-F4 of Box 01: the merged compartment.
  await api.post(`/api/v1/locations/${box01.box.id}/merge`, {
    rowIdx: 2,
    colIdx: 4,
    rowSpan: 2,
    colSpan: 2,
  });

  const garage = await createPlace(api, { kind: "room", name: "Garage" });
  const cabinet = await createPlace(api, {
    kind: "cabinet",
    name: "Tool cabinet",
    parentId: garage.id,
  });
  const drawers: Record<string, Awaited<ReturnType<typeof createPlace>>> = {};
  for (const [name, notes] of [
    ["Drawer 1", "Drivers"],
    ["Drawer 2", "Hex & Torx"],
    ["Drawer 3", "Pliers & cutters"],
    ["Drawer 4", "Measuring"],
  ] as const) {
    drawers[name] = await createPlace(api, {
      kind: "drawer",
      name,
      notes,
      parentId: cabinet.id,
    });
  }
  const wallRack = await createPlace(api, {
    kind: "shelf",
    name: "Wall rack",
    parentId: garage.id,
  });

  // design/screens.md gives only a code and a pack size for the two parts that
  // show no reorder block in a picture. The store address is required by the
  // API, and is a placeholder.
  const store = (code: string, pack: number) => ({
    url: `https://store.example.com/parts/${code.toLowerCase()}`,
    supplier: "Bambu Lab",
    productName: "Round Threaded Brass Heat-Insert Nut",
    productCode: code,
    packQty: pack,
  });

  // The heat-set insert starts empty: its history is written below.
  const insert = await createItem(api, {
    name: "Heat-set insert",
    spec: "M3×5×4",
    material: "Brass",
    category: "Inserts",
    minQty: 20,
    placement: { locationId: cell(box01, "B2").id, quantity: 0 },
    supplier: store("AB012", 20),
  });
  await createItem(api, {
    name: "Heat-set insert",
    spec: "M2×3.5×4",
    material: "Brass",
    minQty: 20,
    placement: { locationId: cell(box01, "B1").id, quantity: 20 },
    supplier: {
      url: "https://store.example.com/parts/ab009",
      productCode: "AB009",
      packQty: 20,
    },
  });
  await createItem(api, {
    name: "Socket cap screw",
    spec: "M3×23",
    material: "Steel",
    minQty: 10,
    placement: { locationId: cell(box02, "A1").id, quantity: 6 },
    supplier: {
      url: "https://store.example.com/parts/aa003",
      productCode: "AA003",
      packQty: 10,
    },
  });
  await createItem(api, {
    name: "Button head screw",
    spec: "M3×12",
    material: "Steel",
    minQty: 20,
    placement: { locationId: cell(box02, "C2").id, quantity: 0 },
  });
  await createItem(api, {
    name: "Hex nut",
    spec: "M3",
    material: "Steel",
    minQty: 50,
    placement: { locationId: cell(box01, "D1").id, quantity: 210 },
  });
  await createItem(api, {
    name: "Disc magnet",
    spec: "6×3 mm",
    material: "N52",
    minQty: 10,
    placement: { locationId: cell(box03, "A1").id, quantity: 38 },
  });
  await createItem(api, {
    name: "Ball bearing",
    spec: "608-2RS",
    material: "Steel",
    minQty: 4,
    placement: { locationId: cell(box03, "C2").id, quantity: 6 },
  });

  const tools: [string, string][] = [
    ["2.5 mm hex driver", "Drawer 2"],
    ["3 mm hex driver", "Drawer 2"],
    ["T10 Torx driver", "Drawer 2"],
    ["Flush cutters", "Drawer 3"],
    ["Digital calipers 150 mm", "Drawer 4"],
  ];
  let driver = "";
  for (const [name, drawer] of tools) {
    const made = await createItem(api, {
      kind: "tool",
      name,
      placement: {
        locationId: (drawers[drawer] as { id: string }).id,
        quantity: 1,
      },
    });
    if (!driver) driver = made.id;
  }

  // The insert's short code, and its history: counted 116 on
  // 2 Nov, 20 received on 12 Nov, 4 used today at 14:02 (so 132 now). Written
  // as ledger rows with their own dates: the ledger takes no other way.
  const now = new Date();
  const today = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    14,
    2,
  );
  await withDatabase(async (client) => {
    const renamed = await client.query(
      "update public_codes set code = $1 where item_id = $2",
      [SHORT_CODE, insert.id],
    );
    expect(renamed.rowCount).toBe(1);
    const place = cell(box01, "B2").id;
    for (const [delta, reason, at] of [
      [116, "count", movementDay(2, now)],
      [20, "receive", movementDay(12, now)],
      [-4, "consume", today],
    ] as const) {
      await client.query(
        "insert into stock_movements (item_id, location_id, delta, reason, actor, created_at) values ($1, $2, $3, $4, 'user:readme-pictures', $5)",
        [insert.id, place, delta, reason, at],
      );
    }
  });
  const check = await api.get<{ quantity: number }>(
    `/api/v1/items/${SHORT_CODE}`,
  );
  expect(check.quantity).toBe(132);

  return {
    box01: { code: box01.box.code as string, id: box01.box.id },
    b2: {
      code: cell(box01, "B2").code as string,
      id: cell(box01, "B2").id,
    },
    insert: { id: insert.id, code: SHORT_CODE },
    cabinet: { code: cabinet.code as string },
    drawer2: {
      id: (drawers["Drawer 2"] as { id: string }).id,
      code: (drawers["Drawer 2"] as { code: string }).code,
    },
    driver: { id: driver },
    box02F1: cell(box02, "F1").id,
    wallRack: { id: wallRack.id },
  };
}

/**
 * The data of the category and run screens (design/screens.md, "Sample data
 * for the category and run screens"): Box 05 with the M3 machine screws, the
 * one more screw in Box 02, and Box 06 with five compartments in use. It is
 * made after every other picture, because it adds eighteen "m3" matches
 * that the other pictures do not show.
 */
type RunSample = { box05: { code: string }; box06: { code: string } };

async function createRunSample(api: Api, box02F1: string): Promise<RunSample> {
  const workshop = await createPlace(api, { kind: "room", name: "Workshop" });
  const box05 = await createBox(api, {
    name: "Box 05",
    notes: "M3 hardware",
    rows: 4,
    cols: 6,
    parentId: workshop.id,
  });
  const box06 = await createBox(api, {
    name: "Box 06",
    notes: "M4 hardware",
    rows: 4,
    cols: 6,
    parentId: workshop.id,
  });

  // [length, quantity, compartment, minimum]
  const screws: [string, [number, number, string, number?][]][] = [
    [
      "BHCS",
      [
        [6, 48, "A1"],
        [8, 120, "B1"],
        [10, 60, "C1"],
        [12, 60, "D1"],
        [16, 25, "E1"],
        [20, 8, "F1", 10],
      ],
    ],
    [
      "SHCS",
      [
        [8, 35, "A2"],
        [10, 40, "B2"],
        [12, 80, "C2"],
        [16, 0, "D2"],
        [20, 22, "E2"],
        [25, 15, "F2"],
      ],
    ],
    [
      "FHCS",
      [
        [6, 20, "A3"],
        [10, 30, "B3"],
        [12, 40, "C3"],
        [16, 12, "D3"],
        [25, 10, "E3"],
        [30, 9, "F3"],
      ],
    ],
  ];
  for (const [head, sizes] of screws) {
    for (const [length, quantity, where, minQty] of sizes) {
      await createItem(api, {
        name: `${head} Machine Screw`,
        spec: `M3×${length}`,
        ...(minQty ? { minQty } : {}),
        placement: { locationId: cell(box05, where).id, quantity },
      });
    }
  }
  // The screw with no size, in Box 02: it is read as a machine screw but
  // belongs to no cell of a table.
  await createItem(api, {
    name: "BHCS Machine Screw",
    placement: {
      locationId: box02F1,
      quantity: 30,
    },
  });

  const inBox06: [
    string,
    string | undefined,
    string | undefined,
    string,
    number,
  ][] = [
    ["Hex Nut", "M4", undefined, "A1", 210],
    ["Flat Washer", "M4", undefined, "B1", 150],
    ["BHCS Machine Screw", "M4×10", undefined, "C1", 14],
    ["BHCS Machine Screw", "M4×12", undefined, "D1", 9],
    ["Round Threaded Brass Heat-Insert Nut", "M4×6×5", "Brass", "E1", 5],
  ];
  for (const [name, spec, material, where, quantity] of inBox06) {
    await createItem(api, {
      name,
      ...(spec ? { spec } : {}),
      ...(material ? { material } : {}),
      placement: { locationId: cell(box06, where).id, quantity },
    });
  }
  return {
    box05: { code: box05.box.code as string },
    box06: { code: box06.box.code as string },
  };
}

// -- the insert generator's pictures ----------------------------------------------------------

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

function serveSite(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? "/", "http://localhost");
  let file = normalize(join(SITE, decodeURIComponent(url.pathname)));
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
    response.writeHead(404);
    response.end();
  }
}

async function insertPicture(
  browser: Browser,
  scheme: "light" | "dark",
  name: ReadmePicture,
  path = "/insert/",
): Promise<void> {
  const server = createServer(serveSite);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const context = await browser.newContext({
    isMobile: false,
    hasTouch: false,
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: scheme,
  });
  try {
    const page = await context.newPage();
    const problems: string[] = [];
    page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
    page.on("pageerror", (e) => problems.push(String(e)));
    await page.goto(`${origin}${path}`);
    await expect(page.locator("#status")).toContainText(/\S/);
    await expect(page.locator("#views button[aria-pressed=true]")).toHaveText(
      "Back three-quarter",
    );
    // The preview draws, then stops changing.
    let last = "";
    let still = 0;
    for (let i = 0; i < 80 && still < 4; i += 1) {
      await page.waitForTimeout(150);
      const now = await page.evaluate(() => {
        const canvas = document.getElementById("preview") as HTMLCanvasElement;
        const copy = document.createElement("canvas");
        copy.width = canvas.width;
        copy.height = canvas.height;
        const c = copy.getContext("2d") as CanvasRenderingContext2D;
        c.drawImage(canvas, 0, 0);
        const data = c.getImageData(0, 0, copy.width, copy.height).data;
        let drawn = 0;
        let hash = 0;
        for (let k = 0; k < data.length; k += 4) {
          if (data[k + 3] > 0) drawn += 1;
          hash = (Math.imul(hash, 31) + data[k] + data[k + 1] * 3) >>> 0;
        }
        return `${drawn}:${hash}`;
      });
      still = now === last && !now.startsWith("0:") ? still + 1 : 0;
      last = now;
    }
    expect(still, "the preview settled").toBeGreaterThanOrEqual(4);
    await page.evaluate(() =>
      (document.activeElement as HTMLElement)?.blur?.(),
    );
    // The panel is the preview, its zoom buttons, the four views and the outline switch;
    // what follows it on the page (help, sizes, downloads) is left out of the picture.
    await page.addStyleTag({
      content:
        "#preview-help,#caption,.sizes,#status,.downloads,#download-note,#download-done{display:none !important}html,body{background:transparent !important}",
    });
    // The whole panel of the preview: its own rounded border is the edge.
    const panel = page.locator("aside.result");
    // The page behind the panel is made transparent, so the corners outside its
    // radius are transparent too and take the colour of the page the README is on.
    const png = await panel.screenshot({
      type: "png",
      animations: "disabled",
      omitBackground: true,
    });
    expect(problems).toEqual([]);
    const meta = await sharp(png).metadata();
    await save(name, png, { width: meta.width ?? 0 });
  } finally {
    await context.close();
    await new Promise<void>((done) => server.close(() => done()));
  }
}

// -- the camera clip for the scanner ----------------------------------------------------------------

/** One frame of a camera looking at a label, as a clip Chrome plays as its camera: the same frame repeated. */
async function cameraClip(
  browser: Browser,
  labelSvg: string,
  directory: string,
): Promise<string> {
  const frame = { width: 540, height: 1080 };
  const context = await browser.newContext({
    viewport: frame,
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
  });
  try {
    const page = await context.newPage();
    const svg = labelSvg
      .replace(/(<svg[^>]*?)\s(width|height)="[^"]*"/g, "$1")
      .replace(/(<svg[^>]*?)\s(width|height)="[^"]*"/g, "$1")
      .replace("<svg ", '<svg width="320" height="137" ');
    await page.setContent(
      `<body style="margin:0;background:#b9b5ab;overflow:hidden"><div style="position:absolute;left:150px;top:472px;width:320px;height:137px;border-radius:5px;overflow:hidden;transform:rotate(-2deg);transform-origin:58px 68px">${svg}</div></body>`,
    );
    const png = await page.screenshot({ type: "png" });
    // 4:2:0 JPEG frames: Chrome's fake camera shows a green frame for 4:4:4.
    const jpeg = await sharp(png)
      .jpeg({ quality: 92, chromaSubsampling: "4:2:0" })
      .toBuffer();
    const file = join(directory, "label.mjpeg");
    await writeFile(
      file,
      Buffer.concat(Array.from({ length: 12 }, () => jpeg)),
    );
    return file;
  } finally {
    await context.close();
  }
}

// -- the drawn packet of the Put away picture ------------------------------------------------------

/** The made-up barcode the Put away picture shows: an EAN-13 that stands for no product. */
const PACKET_BARCODE = "5012345678900";

/**
 * A short clip of a drawn packet, for the camera of the Put away picture: a bag on a bench with three copper
 * circles, an EAN-13 of PACKET_BARCODE drawn with zxing-wasm's writer, and the word "illustration". Never a
 * photograph.
 */
async function packetClip(directory: string): Promise<string> {
  const writer = await import("zxing-wasm/writer");
  const wasm = await readFile(
    join(
      process.cwd(),
      "node_modules/zxing-wasm/dist/writer/zxing_writer.wasm",
    ),
  );
  writer.prepareZXingModule({
    overrides: {
      wasmBinary: wasm.buffer.slice(
        wasm.byteOffset,
        wasm.byteOffset + wasm.byteLength,
      ) as ArrayBuffer,
      locateFile: (name: string, prefix: string) => prefix + name,
    },
  });
  const written = await writer.writeBarcode(PACKET_BARCODE, {
    format: "EAN13",
    scale: 3,
    addQuietZones: true,
  });
  if (!written.image) throw new Error(`could not draw ${PACKET_BARCODE}`);
  const symbol = await sharp(Buffer.from(await written.image.arrayBuffer()))
    .flatten({ background: "#fff" })
    .png()
    .toBuffer();
  const meta = await sharp(symbol).metadata();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="1080" viewBox="0 0 540 1080">
<defs><linearGradient id="bench" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3f47"/><stop offset="1" stop-color="#23262b"/></linearGradient></defs>
<rect width="540" height="1080" fill="url(#bench)"/>
<rect x="90" y="280" width="360" height="500" rx="20" fill="#d9d6cf" stroke="#9a9fa6" stroke-width="3"/>
<rect x="90" y="280" width="360" height="96" rx="20" fill="#4a5361"/>
<rect x="124" y="316" width="190" height="16" fill="#e8ebee"/><rect x="124" y="342" width="120" height="10" fill="#c3c8ce"/>
<circle cx="190" cy="440" r="28" fill="#c98f6b"/><circle cx="270" cy="440" r="28" fill="#c98f6b"/><circle cx="350" cy="440" r="28" fill="#c98f6b"/>
<text x="430" y="760" font-family="Helvetica, Arial, sans-serif" font-size="18" fill="#5b6168" text-anchor="end">illustration</text>
</svg>`;
  const left = Math.round((540 - (meta.width ?? 339)) / 2);
  const top = Math.round(540 - (meta.height ?? 165) / 2);
  const frame = await sharp(Buffer.from(svg))
    .composite([{ input: symbol, left, top }])
    .jpeg({ quality: 92, chromaSubsampling: "4:2:0" })
    .toBuffer();
  const file = join(directory, "packet.mjpeg");
  await writeFile(file, Buffer.concat(Array.from({ length: 12 }, () => frame)));
  return file;
}

// -- the packaging photo of the add-from-photo picture --------------------------------------------------

/** A drawn stand-in for a bag with its label: never a photograph of a real bag. */
async function drawnBag(directory: string): Promise<string> {
  const text = (y: number, size: number, body: string, weight = 700) =>
    `<text x="450" y="${y}" font-family="Helvetica, Arial, sans-serif" font-size="${size}" font-weight="${weight}" fill="#111" text-anchor="middle">${body}</text>`;
  const bars = Array.from(
    { length: 38 },
    (_, i) =>
      `<rect x="${250 + i * 10.5}" y="795" width="${i % 3 === 0 ? 6 : 3}" height="40" fill="#111"/>`,
  ).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200" viewBox="0 0 900 1200">
<rect width="900" height="1200" fill="#d9d6cf"/>
<path d="M120 140 H780 L810 1080 Q450 1120 90 1080 Z" fill="#f4f6f8" stroke="#9aa3ad" stroke-width="4"/>
<path d="M120 190 H780" stroke="#c4cad1" stroke-width="3" stroke-dasharray="14 10"/>
<rect x="150" y="150" width="600" height="24" fill="#e6eaee"/>
<rect x="190" y="300" width="520" height="560" rx="14" fill="#ffffff" stroke="#2a2f36" stroke-width="5"/>
<rect x="190" y="300" width="520" height="90" rx="14" fill="#2a2f36"/>
<text x="450" y="362" font-family="Helvetica, Arial, sans-serif" font-size="40" font-weight="700" fill="#fff" text-anchor="middle">SAMPLE PARTS CO.</text>
${text(470, 44, "Round Threaded Brass")}
${text(525, 44, "Heat-Insert Nut")}
${text(620, 64, "M3×5×4")}
${text(700, 48, "20 PCS", 400)}
<text x="450" y="770" font-family="Helvetica, Arial, sans-serif" font-size="34" fill="#333" text-anchor="middle">AB012</text>
${bars}
<text x="450" y="1000" font-family="Helvetica, Arial, sans-serif" font-size="26" fill="#8a929b" text-anchor="middle">illustration</text>
</svg>`;
  const file = join(directory, "bag.jpg");
  await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toFile(file);
  return file;
}

// -- the pictures -----------------------------------------------------------------------------------------

test("the README pictures are made from the sample data", async ({
  app,
  page,
  browser,
}) => {
  test.setTimeout(15 * 60 * SECOND);
  const scratch = await mkdtemp(join(tmpdir(), "bindex-readme-pictures-"));
  try {
    // --- arrange --------------------------------------------------------------------
    await app.signIn("/inventory");
    // The pictures show exactly the sample data, so the run starts from an empty
    // database: global setup empties it once per Playwright run, which is not
    // enough when another spec runs first in the same run.
    const existingItems = await app.api.get<{ items: unknown[] }>(
      "/api/v1/items?includeArchived=true&limit=1",
    );
    const existingPlaces = await app.api.get<{ items: unknown[] }>(
      "/api/v1/locations?includeArchived=true",
    );
    expect(
      existingItems.items.length + existingPlaces.items.length,
      "run the generator on its own: it needs an empty database",
    ).toBe(0);
    await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
    await fakePrinter.setMode("online");
    // The top bar's chip shows the last status that was written, and the Printer
    // card the model the printer last answered: test the connection once, which
    // reads the model, then ask for the status.
    const printers = await app.api.get<{ items: { id: string }[] }>(
      "/api/v1/printers",
    );
    const printerId = printers.items[0]?.id;
    await app.api.post(`/api/v1/printers/${printerId}/test-connection`, {});
    await app.api.get(`/api/v1/printers/${printerId}/status`);
    const sample = await createSample(app.api);
    const token = await app.api.post<{ token?: string }>("/api/v1/tokens", {
      name: "Claude Code",
      scopes: ["read", "write"],
    });
    expect(token).toBeTruthy();
    // The token list shows when a token was made and last used: fix both
    // (today at 14:02) so the picture is the same on every run.
    await withDatabase(async (client) => {
      const fixed = await client.query(
        "update api_tokens set created_at = $1, last_used_at = $1 where name = 'Claude Code'",
        [new Date(new Date().setHours(14, 2, 0, 0))],
      );
      expect(fixed.rowCount).toBe(1);
    });
    const session = await page.context().storageState();

    const shots = new Map<string, Buffer>();
    const run = async (
      name: ReadmePicture,
      options: Parameters<typeof openContext>[2],
      take: (opened: Opened) => Promise<void>,
      keep = false,
    ) => {
      if (!wanted(name) && !keep) return;
      const opened = await openContext(browser, session, options);
      try {
        await take(opened);
        expect(opened.problems, `${name}: errors on the page`).toEqual([]);
      } finally {
        await opened.context.close();
      }
    };

    const phoneShot = async (
      name: ReadmePicture,
      height: number,
      path: string,
      options: {
        scheme?: "light" | "dark";
        pictures?: number;
        before?: (page: Page) => Promise<void>;
        keep?: boolean;
      } = {},
    ) =>
      run(
        name,
        { width: 390, height, phone: true, scheme: options.scheme },
        async ({ page: shotPage }) => {
          await go(shotPage, path);
          if (options.before) await options.before(shotPage);
          await settle(shotPage, options.pictures ?? 0);
          const png = await shoot(shotPage);
          shots.set(name, png);
          if (wanted(name))
            await save(name, png, { width: 780, height: height * 2 });
        },
        options.keep,
      );

    // --- phone ---------------------------------------------------------------------------
    await phoneShot(
      "inventory-phone.png",
      HEIGHT.inventoryPhone,
      "/inventory?q=m3",
      {
        pictures: 4,
        keep: true,
      },
    );
    await phoneShot(
      "item-phone.png",
      HEIGHT.itemPhone,
      `/i/${sample.insert.code}`,
      {
        pictures: 1,
      },
    );
    await phoneShot(
      "item-label-phone.png",
      HEIGHT.itemLabelPhone,
      `/i/${sample.insert.code}`,
      {
        pictures: 1,
        before: async (shotPage) => {
          // The label card: the one whose small heading is "Label".
          // The label block streams in after the page: wait for it.
          await shotPage
            .getByText("Print in browser")
            .first()
            .waitFor({ timeout: 30 * SECOND });
          const found = await shotPage.evaluate(() => {
            const heading = [...document.querySelectorAll("*")].find(
              (element) =>
                element.children.length === 0 &&
                element.getBoundingClientRect().height > 0 &&
                element.textContent?.trim().toUpperCase() === "LABEL",
            );
            const card = heading?.closest(
              "section, article, div[class*=border]",
            );
            if (!card) return false;
            // The page scrolls inside its own container on a phone: find the one that scrolls.
            let scroller: HTMLElement | null = card.parentElement;
            while (
              scroller &&
              !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)
            ) {
              scroller = scroller.parentElement;
            }
            const top = card.getBoundingClientRect().top - 16;
            if (scroller && scroller !== document.body) {
              scroller.scrollTop += top;
            } else {
              window.scrollTo(0, window.scrollY + top);
            }
            return true;
          });
          expect(found, "the label card is on the page").toBe(true);
          await shotPage.waitForTimeout(300);
        },
      },
    );
    await phoneShot(
      "item-phone-dark.png",
      HEIGHT.itemPhone,
      `/i/${sample.insert.code}`,
      { scheme: "dark", pictures: 1 },
    );
    await phoneShot(
      "box-phone.png",
      HEIGHT.boxPhone,
      `/places/${sample.box01.code}?cell=${sample.b2.code}`,
      { pictures: 3 },
    );
    await phoneShot(
      "cabinet-phone.png",
      HEIGHT.cabinetPhone,
      `/places/${sample.cabinet.code}`,
    );

    // The scanner: a label in front of the camera, a result sheet over it.
    if (wanted("scan-phone.png")) {
      const preview = await app.api.get<{ svg: string }>(
        `/api/v1/labels/preview?itemId=${sample.insert.code}`,
      );
      expect(preview.svg).toContain("<svg");
      const clipBrowser = await chromium.launch({ channel: "chrome" });
      try {
        const clip = await cameraClip(clipBrowser, preview.svg, scratch);
        const cameraBrowser = await chromium.launch({
          channel: "chrome",
          args: [
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
            `--use-file-for-fake-video-capture=${clip}`,
          ],
        });
        try {
          const opened = await openContext(cameraBrowser, session, {
            width: 390,
            height: HEIGHT.scanPhone,
            phone: true,
            camera: true,
          });
          try {
            await go(opened.page, "/scan");
            const sheet = opened.page.getByRole("dialog", { name: "Found it" });
            await expect(sheet).toBeVisible({ timeout: 40 * SECOND });
            await expect(sheet).toContainText("Heat-set insert");
            await settle(opened.page, 1);
            await save("scan-phone.png", await shoot(opened.page), {
              width: 780,
              height: HEIGHT.scanPhone * 2,
            });
            expect(opened.problems).toEqual([]);
          } finally {
            await opened.context.close();
          }
        } finally {
          await cameraBrowser.close();
        }
      } finally {
        await clipBrowser.close();
      }
    }

    // The stock check of Box 01 with one compartment counted.
    if (wanted("check-phone.png")) {
      const started = await app.api.post<{ id: string }>(
        "/api/v1/stock-checks",
        {
          scopeLocationId: sample.box01.code,
        },
      );
      await phoneShot(
        "check-phone.png",
        HEIGHT.checkPhone,
        `/check/${started.id}`,
        {
          pictures: 1,
          before: async (shotPage) => {
            await shotPage.getByRole("button", { name: "Matches" }).click();
            await expect(shotPage.getByText("1 of 3 counted")).toBeVisible();
          },
        },
      );
    }

    // --- desktop ---------------------------------------------------------------------------
    const desktopShot = async (
      name: ReadmePicture,
      height: number,
      path: string,
      options: {
        pictures?: number;
        before?: (page: Page) => Promise<void>;
      } = {},
    ) =>
      run(
        name,
        { width: DESKTOP_WIDTH, height, phone: false },
        async ({ page: shotPage }) => {
          await go(shotPage, path);
          if (options.before) await options.before(shotPage);
          await settle(shotPage, options.pictures ?? 0);
          await save(name, await shoot(shotPage), {
            width: DESKTOP_WIDTH * 2,
            height: height * 2,
          });
        },
      );

    await desktopShot(
      "inventory-desktop.png",
      HEIGHT.inventoryDesktop,
      `/inventory?q=m3&item=${sample.insert.code}`,
      { pictures: 4 },
    );
    await desktopShot(
      "place-desktop.png",
      HEIGHT.placeDesktop,
      `/places/${sample.box01.code}`,
      {
        pictures: 3,
        before: async (shotPage) => {
          await shotPage.getByRole("button", { name: /^B2, / }).first().click();
          await expect(shotPage).toHaveURL(/cell=/);
        },
      },
    );
    await desktopShot(
      "printer-desktop.png",
      HEIGHT.printerDesktop,
      "/settings/printer",
      {
        before: async (shotPage) => {
          await expect(
            shotPage.getByRole("main").getByText("Ready").first(),
          ).toBeVisible({ timeout: 30 * SECOND });
          await showPlaceholderPrinter(shotPage);
        },
      },
    );
    await desktopShot("api-desktop.png", HEIGHT.apiDesktop, "/settings/api", {
      before: async (shotPage) => {
        await expect(shotPage.getByText("Claude Code").first()).toBeVisible();
        await hideTokenPrefix(shotPage);
      },
    });

    // --- the labels, as the app draws them ---------------------------------------------------------
    const labelSvgs = {
      loose: "",
      bag: "",
      place: "",
      tool: "",
    };
    const previewOf = async (query: string) =>
      (await app.api.get<{ svg: string }>(`/api/v1/labels/preview?${query}`))
        .svg;
    labelSvgs.loose = await previewOf(`itemId=${sample.insert.code}`);
    // The bagged label is the same part with the quantity of its bag switched on, then off again.
    const patched = await page.request.patch(
      `/api/v1/items/${sample.insert.id}`,
      {
        data: { labelQty: 20 },
        headers: { origin: e2eEnv("E2E_APP_URL") },
      },
    );
    expect(patched.ok()).toBe(true);
    try {
      labelSvgs.bag = await previewOf(`itemId=${sample.insert.code}`);
    } finally {
      const restored = await page.request.patch(
        `/api/v1/items/${sample.insert.id}`,
        {
          data: { labelQty: null },
          headers: { origin: e2eEnv("E2E_APP_URL") },
        },
      );
      expect(restored.ok()).toBe(true);
    }
    labelSvgs.place = await previewOf(`locationId=${sample.box01.code}`);
    labelSvgs.tool = await previewOf(`itemId=${sample.driver.id}`);

    if (wanted("labels.png")) {
      const context = await browser.newContext({
        isMobile: false,
        hasTouch: false,
        viewport: { width: 1600, height: 260 },
        deviceScaleFactor: 1,
        colorScheme: "light",
        baseURL: e2eEnv("E2E_APP_URL"),
      });
      try {
        const labelsPage = await context.newPage();
        await labelsPage.goto("/login", { waitUntil: "load" });
        await labelsPage.evaluate(
          (items) => {
            document.body.innerHTML = `<div style="box-sizing:border-box;width:1600px;height:260px;background:var(--bg);display:grid;grid-template-columns:repeat(4,356px);gap:32px;justify-content:center;align-content:center">${items
              .map(
                ([title, svg]) =>
                  `<figure style="margin:0;display:flex;flex-direction:column;gap:14px"><div style="width:356px;height:152px;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:#fff">${svg.replace("<svg ", '<svg width="356" height="152" style="display:block" ')}</div><figcaption style="font-family:var(--font-sans,system-ui);font-size:18px;color:var(--muted)">${title}</figcaption></figure>`,
              )
              .join("")}</div>`;
            document.body.style.margin = "0";
            document.body.style.background = "var(--bg)";
          },
          [
            ["Loose part", labelSvgs.loose],
            ["Bagged part", labelSvgs.bag],
            ["Place", labelSvgs.place],
            ["Tool", labelSvgs.tool],
          ] as [string, string][],
        );
        await labelsPage.evaluate(() => document.fonts.ready);
        await labelsPage.waitForTimeout(500);
        const png = await labelsPage.screenshot({
          type: "png",
          clip: { x: 0, y: 0, width: 1600, height: 260 },
        });
        await save("labels.png", png, { width: 1600, height: 260 });
      } finally {
        await context.close();
      }
    }

    // --- the hero: three phone screens side by side ------------------------------------------------
    if (wanted("hero.png")) {
      const inventory = shots.get("inventory-phone.png");
      expect(inventory, "the inventory picture for the hero").toBeTruthy();
      let item: Buffer | undefined;
      let box: Buffer | undefined;
      await run(
        "hero.png",
        { width: 390, height: HEIGHT.heroItem, phone: true },
        async ({ page: heroPage }) => {
          await go(heroPage, `/i/${sample.insert.code}`);
          await settle(heroPage, 1);
          item = await shoot(heroPage);
        },
      );
      await run(
        "hero.png",
        { width: 390, height: HEIGHT.heroBox, phone: true },
        async ({ page: heroPage }) => {
          await go(
            heroPage,
            `/places/${sample.box01.code}?cell=${sample.b2.code}`,
          );
          await settle(heroPage, 3);
          box = await shoot(heroPage);
        },
      );
      const uri = (png: Buffer | undefined) =>
        `data:image/png;base64,${(png as Buffer).toString("base64")}`;
      const context = await browser.newContext({
        isMobile: false,
        hasTouch: false,
        viewport: { width: 1600, height: 800 },
        deviceScaleFactor: 1,
      });
      try {
        const heroPage = await context.newPage();
        await heroPage.setContent(`<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;background:#EDEDED}
body{width:1600px;height:800px;display:flex;align-items:center;justify-content:center;gap:56px}
.f{width:412px;height:720px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:10px;overflow:hidden;background:#EDEDED}
.f img{display:block;width:410px;height:auto}
.f:nth-child(2) img{clip-path:inset(0 0 calc(100% - 632px) 0)}
</style>
<div class="f"><img src="${uri(inventory)}"></div>
<div class="f"><img src="${uri(item)}"></div>
<div class="f"><img src="${uri(box)}"></div>`);
        await heroPage.waitForFunction(() =>
          [...document.images].every((image) => image.complete),
        );
        await heroPage.waitForTimeout(300);
        await save("hero.png", await heroPage.screenshot({ type: "png" }), {
          width: 1600,
          height: 800,
        });
      } finally {
        await context.close();
      }
    }

    // --- the add-from-photo picture, last: it leaves a draft behind ----------------------------------
    if (wanted("add-phone.png")) {
      const bag = await drawnBag(scratch);
      await run(
        "add-phone.png",
        { width: 390, height: HEIGHT.addPhone, phone: true },
        async ({ page: addPage }) => {
          await go(addPage, "/add");
          const chooser = addPage.waitForEvent("filechooser");
          await addPage.getByRole("button", { name: "Choose photos" }).click();
          await (await chooser).setFiles(bag);
          await addPage.waitForURL(/\/add\/[0-9a-f-]{36}/, {
            timeout: 30 * SECOND,
          });
          await hydrated(addPage);
          await addPage.getByLabel("Name").fill("Heat-set insert");
          await addPage.getByLabel("Spec").fill("M3×5×4");
          await addPage.getByLabel("Material").fill("Brass");
          await addPage.getByLabel("Category").fill("Inserts");
          await addPage.getByLabel("Minimum").fill("10");
          await expect(addPage.getByLabel("Name")).toHaveValue(
            "Heat-set insert",
          );
          await addPage.waitForTimeout(2500);
          await addPage.evaluate(() => window.scrollTo(0, 0));
          // The Picture field's one picture (Bindex draws the insert it types).
          await settle(addPage, 1);
          await save("add-phone.png", await shoot(addPage), {
            width: 780,
            height: HEIGHT.addPhone * 2,
          });
        },
      );
    }

    // --- the category and run pictures, after everything else: their data adds
    // many "m3" matches that the pictures above must not show -----------------------
    const runPictures = [
      "category-phone.png",
      "run-sizes-phone.png",
      "run-places-phone.png",
    ] as const;
    if (runPictures.some(wanted)) {
      const runSample = await createRunSample(app.api, sample.box02F1);
      await phoneShot(
        "category-phone.png",
        HEIGHT.categoryPhone,
        "/inventory?category=machine-screw",
        {
          pictures: 3,
          before: async (shotPage) => {
            await expect(
              shotPage.getByRole("table", { name: /^M3 machine screws/ }),
            ).toBeVisible();
          },
        },
      );
      // Step 2 of a run for Box 06: Machine screws, M4 and Plain, "All" under SHCS
      // with the two longest lengths unticked.
      const toSizes = async (shotPage: Page) => {
        await go(shotPage, `/inventory/run?place=${runSample.box06.code}`);
        await shotPage.getByRole("button", { name: /^Machine screws/ }).click();
        await expect(
          shotPage
            .getByRole("group", { name: "Thread" })
            .getByRole("button", { name: "M4", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        await shotPage
          .getByRole("button", { name: "Tick all Socket head (SHCS)" })
          .click();
        for (const length of [35, 40]) {
          await shotPage
            .getByRole("button", { name: `SHCS M4×${length}, ticked` })
            .click();
        }
        await expect(
          shotPage.getByRole("button", { name: "Next: 8 ticked" }),
        ).toBeVisible();
      };
      await run(
        "run-sizes-phone.png",
        { width: 390, height: HEIGHT.runSizesPhone, phone: true },
        async ({ page: runPage }) => {
          await toSizes(runPage);
          await settle(runPage, 3);
          if (wanted("run-sizes-phone.png")) {
            await save("run-sizes-phone.png", await shoot(runPage), {
              width: 780,
              height: HEIGHT.runSizesPhone * 2,
            });
          }
        },
      );
      await run(
        "run-places-phone.png",
        { width: 390, height: HEIGHT.runPlacesPhone, phone: true },
        async ({ page: runPage }) => {
          await toSizes(runPage);
          await runPage.getByRole("button", { name: "Next: 8 ticked" }).click();
          await runPage
            .getByRole("button", { name: "Fill the empty ones in order" })
            .click();
          await expect(runPage.getByText("All 8 have a place.")).toBeVisible();
          await settle(runPage, 4);
          if (wanted("run-places-phone.png")) {
            await save("run-places-phone.png", await shoot(runPage), {
              width: 780,
              height: HEIGHT.runPlacesPhone * 2,
            });
          }
        },
      );
    }

    // --- the insert generator's preview ---------------------------------------------------------------
    if (wanted("insert-preview.png")) {
      await insertPicture(browser, "light", "insert-preview.png");
    }
    if (wanted("insert-preview-dark.png")) {
      await insertPicture(browser, "dark", "insert-preview-dark.png");
    }

    // --- the Gridfinity bin generator's preview: a 3 x 3 bin with a shelf only as wide as the
    // label, grooves on the grid lines and its four dividers in place ---------------------------
    const bin = "/gridfinity/?grid_x=3&grid_y=3&shelf_width=label&grooves=yes";
    if (wanted("gridfinity-preview.png")) {
      await insertPicture(browser, "light", "gridfinity-preview.png", bin);
    }
    if (wanted("gridfinity-preview-dark.png")) {
      await insertPicture(browser, "dark", "gridfinity-preview-dark.png", bin);
    }

    // --- the storage box picture: Box 07 on the Wall rack, with its four bags (design/screens.md,
    // "Sample data for the storage box screens"). Made after the pictures that show the Places tree
    // or a search, which must not meet it, and before the loose contents picture. -----------------
    if (wanted("storage-box-phone.png")) {
      const storage = await createStorageSample(
        app.page,
        e2eEnv("E2E_APP_URL"),
        app.api,
        sample.wallRack,
      );
      await phoneShot(
        "storage-box-phone.png",
        HEIGHT.storagePhone,
        `/places/${storage.box.code}`,
        {
          scheme: "dark",
          before: async (shotPage) => {
            await expect(
              shotPage.getByRole("heading", { name: "Bags in Box 07" }),
            ).toBeVisible();
            // Two bags have a drawn photo, two have the code tile.
            await expect(
              shotPage.getByRole("link", { name: /^Bag 1, USB cables:/ }),
            ).toBeVisible();
            await shotPage.waitForFunction(() =>
              [...document.images]
                .filter((image) => image.getBoundingClientRect().width > 0)
                .every((image) => image.complete && image.naturalWidth > 0),
            );
          },
        },
      );
    }

    // --- the loose contents picture, after every other one: it gives Drawer 2 its
    // grid and bins, which the pictures above must not show --------------------------
    if (wanted("loose-contents-phone.png")) {
      const loose = await createLooseSample(
        app.page,
        e2eEnv("E2E_APP_URL"),
        app.api,
        sample.drawer2,
      );
      await phoneShot(
        "loose-contents-phone.png",
        HEIGHT.loosePhone,
        `/places/${loose.bin4.code}`,
        {
          scheme: "dark",
          before: async (shotPage) => {
            await expect(
              shotPage.getByRole("button", {
                name: "Open the photo of Bin 4",
              }),
            ).toBeVisible();
            await expect(
              shotPage.getByRole("list", { name: "Loose contents of Bin 4" }),
            ).toBeVisible();
          },
        },
      );
    }

    // --- the Put away picture, after every other one (see the header) -------------------------------
    if (wanted("put-away-phone.png")) {
      // The insert is kept in bags of 20 and its packet's barcode is remembered. The numbers are made up.
      await app.api.patch(`/api/v1/items/${sample.insert.id}`, {
        labelQty: 20,
      });
      await app.api.post(`/api/v1/items/${sample.insert.id}/barcodes`, {
        text: PACKET_BARCODE,
      });
      const clipBrowser = await chromium.launch({ channel: "chrome" });
      try {
        const clip = await packetClip(scratch);
        const cameraBrowser = await chromium.launch({
          channel: "chrome",
          args: [
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
            `--use-file-for-fake-video-capture=${clip}`,
          ],
        });
        try {
          const opened = await openContext(cameraBrowser, session, {
            width: 390,
            height: HEIGHT.putAwayPhone,
            phone: true,
            scheme: "dark",
            camera: true,
          });
          try {
            await go(opened.page, "/scan?mode=put-away");
            const sheet = opened.page.getByRole("dialog", { name: "Put away" });
            await expect(sheet).toBeVisible({ timeout: 60 * SECOND });
            await expect(
              sheet.getByText(`Found by its barcode ${PACKET_BARCODE}`),
            ).toBeVisible();
            await expect(
              sheet.getByRole("button", { name: "Add 20 to Box 01 / B2" }),
            ).toBeVisible();
            await expect(
              sheet.getByText(
                "Kept in bags of 20, so each new bag needs a label.",
              ),
            ).toBeVisible();
            await settle(opened.page, 1);
            await save("put-away-phone.png", await shoot(opened.page), {
              width: 780,
              height: HEIGHT.putAwayPhone * 2,
            });
            expect(opened.problems).toEqual([]);
          } finally {
            await opened.context.close();
          }
        } finally {
          await cameraBrowser.close();
        }
      } finally {
        await clipBrowser.close();
      }
    }

    // Every picture the README uses was written, unless a subset was asked for.
    if (ONLY.length === 0) {
      expect(written.map((w) => w.name).sort()).toEqual(
        [...README_PICTURES].sort(),
      );
    }
    for (const w of written) {
      console.log(`${w.name} ${w.width}x${w.height} ${w.bytes} bytes`);
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});

/**
 * The data of the storage box screens (design/screens.md, "Sample data for the
 * storage box screens"): Box 07 "Cables and cards" on the Wall rack, with Bag 1
 * "USB cables" (a drawn photo and a list of four), Bag 2 "Chargers" (a drawn
 * photo and a list of two), Bag 3 "Audio leads" and a Bag 4 with no description.
 * Every picture is drawn and says "illustration".
 */
async function createStorageSample(
  page: Page,
  base: string,
  api: Api,
  shelf: { id: string },
): Promise<{ box: { code: string; id: string } }> {
  const box = await createPlace(api, {
    kind: "storage_box",
    name: "Box 07",
    notes: "Cables and cards",
    parentId: shelf.id,
  });
  const made = await api.post<{ bags: { id: string }[] }>(
    `/api/v1/locations/${box.id}/bags`,
    {
      bags: [
        { description: "USB cables" },
        { description: "Chargers" },
        { description: "Audio leads" },
        {},
      ],
    },
  );
  const [bag1, bag2] = made.bags;
  expect(bag1 && bag2, "four bags were made").toBeTruthy();
  await putDrawnBagPhoto(page, base, (bag1 as { id: string }).id, 1);
  await putDrawnBagPhoto(page, base, (bag2 as { id: string }).id, 2);
  await putLooseList(page, base, (bag1 as { id: string }).id, [
    "USB-C cable",
    "Micro-USB cable",
    "SD cards",
    "Card reader",
  ]);
  await putLooseList(page, base, (bag2 as { id: string }).id, [
    "Phone charger",
    "Laptop charger",
  ]);
  return { box: { code: box.code as string, id: box.id } };
}

/**
 * The data of the loose contents screens (design/screens.md, "Sample data for
 * the loose contents screens"), on Drawer 2 with the grid screens' data: a 9 x 6
 * grid (entered from 390 x 260 mm, which is 9 x 6 units) and its twelve bins,
 * Bin 4 (D1-E2, 2 x 2) with a drawn photo of a printed bin seen from above, with
 * a fixed background so the picture is the same on every run, and the list
 * "Power bank", "USB sticks", "SD cards", "Card reader", "Hand cream"; Drawer 2
 * itself has the list "Cables", "Cable ties" and no photo. The picture is drawn
 * (e2e/support/drawn.ts) and says "illustration"; no photograph is used.
 */
async function createLooseSample(
  page: Page,
  base: string,
  api: Api,
  drawer: { id: string; code: string },
): Promise<{ bin4: { code: string; id: string } }> {
  await api.post(`/api/v1/locations/${drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  // Bins 1 to 4 are 6U high (A1-A5, B1-B5, C1-C5 and D1-E2), Bins 5 to 12 are 3U (F1 to I1, F2 to I2).
  const rect = (col: number, row: number, across: number, deep: number) => ({
    col,
    row,
    across,
    deep,
  });
  const plan: [ReturnType<typeof rect>, number][] = [
    [rect(0, 0, 1, 5), 6],
    [rect(1, 0, 1, 5), 6],
    [rect(2, 0, 1, 5), 6],
    [rect(3, 0, 2, 2), 6],
    ...[5, 6, 7, 8].map((col): [ReturnType<typeof rect>, number] => [
      rect(col, 0, 1, 1),
      3,
    ]),
    ...[5, 6, 7, 8].map((col): [ReturnType<typeof rect>, number] => [
      rect(col, 1, 1, 1),
      3,
    ]),
  ];
  const made = await api.post<{ bins: { id: string; code: string }[] }>(
    `/api/v1/locations/${drawer.id}/bins`,
    {
      changes: plan.map(([where, heightUnits]) => ({
        op: "add",
        rect: where,
        heightUnits,
      })),
    },
  );
  expect(made.bins.length, "twelve bins were made").toBe(12);
  const bin4 = made.bins[3];
  expect(bin4, "Bin 4").toBeTruthy();
  const { id, code } = bin4 as { id: string; code: string };
  await putDrawnPhoto(page, base, id, { shade: "#d9d6cf" });
  await putLooseList(page, base, id, [
    "Power bank",
    "USB sticks",
    "SD cards",
    "Card reader",
    "Hand cream",
  ]);
  await putLooseList(page, base, drawer.id, ["Cables", "Cable ties"]);
  // The card says when the photo was taken and the list changed: 3 November of
  // this year, as the sample data does, so the picture does not show the day it
  // was made. (The ledger-style dates of the other pictures are fixed the same way.)
  const day = new Date(new Date().getFullYear(), 10, 3, 10, 15);
  await withDatabase(async (client) => {
    const photo = await client.query(
      "update photos set created_at = $1 where location_id = $2",
      [day, id],
    );
    expect(photo.rowCount, "Bin 4's photo").toBe(1);
    const lists = await client.query(
      "update loose_contents set lines_updated_at = $1 where location_id = any($2)",
      [day, [id, drawer.id]],
    );
    expect(lists.rowCount, "the two lists").toBe(2);
  });
  return { bin4: { code, id } };
}

/**
 * The page shows the fake printer's own address and port. The picture shows
 * the placeholder printer of the documents, in the two fields and in any text
 * that repeats them.
 */
async function showPlaceholderPrinter(page: Page): Promise<void> {
  const port = e2eEnv("E2E_PRINTER_PORT");
  await page.evaluate((fakePort) => {
    const set = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    for (const input of document.querySelectorAll("input")) {
      if (input.value === "127.0.0.1") set?.call(input, "192.0.2.10");
      if (input.value === fakePort) set?.call(input, "9100");
    }
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      node.nodeValue = (node.nodeValue ?? "")
        .replace(/127\.0\.0\.1/g, "192.0.2.10")
        .replace(new RegExp(`\\b${fakePort}\\b`, "g"), "9100");
    }
  }, port);
  const left = await page.evaluate(
    () => document.body.innerText.match(/127\.0\.0\.1/g)?.length ?? 0,
  );
  expect(left, "the fake printer's address left on the page").toBe(0);
}

/** The token list shows the start of the token only; show a start that is plainly not a key. */
async function hideTokenPrefix(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const element of document.querySelectorAll("td,span,code")) {
      if (
        element.children.length === 0 &&
        /^bdx_[0-9a-zA-Z]{4,}/.test((element.textContent ?? "").trim())
      ) {
        element.textContent = "bdx_a1b2c3d4…";
      }
    }
  });
  const text = await page.evaluate(() => document.body.innerText);
  expect(text.match(/bdx_(?!a1b2c3d4)\w{4,}/g) ?? []).toEqual([]);
}
