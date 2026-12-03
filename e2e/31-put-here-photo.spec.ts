import { randomInt } from "node:crypto";
import type { Page } from "@playwright/test";
import sharp from "sharp";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";
import { addHere } from "./support/ui";

/**
 * Flow 27: adding a new item to a place from a photo of its packaging. The
 * "Put something here" sheet of an empty compartment has "Take photo" (the
 * camera on a phone, the file chooser on a desktop and here) and "Add by
 * hand". /add and the by-hand form carry the place too. The test has no
 * camera, so a file is chosen as flow 9 does.
 */

/** A small JPEG made on the spot; its colour is random so no two runs share a file. */
async function packagingPhoto(): Promise<Buffer> {
  return sharp({
    create: {
      width: 320,
      height: 240,
      channels: 3,
      background: { r: randomInt(256), g: randomInt(256), b: randomInt(256) },
    },
  })
    .jpeg({ quality: 70 })
    .toBuffer();
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

async function arrange(app: Parameters<Parameters<typeof test>[2]>[0]["app"]) {
  await app.signIn("/inventory");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const box = await createBox(app.api, {
    name: `Photo box ${id}`,
    rows: 2,
    cols: 3,
    parentId: room.id,
  });
  const b2 = cell(box, "B2");
  if (!b2.code) throw new Error("the compartment has no code");
  return {
    id,
    room,
    box,
    b2,
    code: b2.code,
    path: `${room.name} / ${box.box.name} / B2`,
  };
}

/** Opens the "Put something here" sheet of an empty compartment. */
async function openSheet(
  app: Parameters<Parameters<typeof test>[2]>[0]["app"],
  boxCode: string | null,
  cellName: string,
) {
  const { page } = app;
  await app.visit(`/places/${boxCode}?cell=${cellName}`);
  const put = page.getByRole("button", { name: "Put something here" });
  await expect(put).toBeVisible();
  await put.click();
  const sheet = page.getByRole("dialog", { name: /^Put something in / });
  await expect(sheet).toBeVisible();
  return sheet;
}

async function takePhoto(page: Page, sheet: ReturnType<Page["getByRole"]>) {
  const chooser = page.waitForEvent("filechooser");
  await sheet.getByRole("button", { name: "Take photo" }).click();
  await (await chooser).setFiles({
    name: "bag.jpg",
    mimeType: "image/jpeg",
    buffer: await packagingPhoto(),
  });
}

/** Discards the open draft, so no draft is left for the next spec. */
async function discardDraft(page: Page) {
  await page.getByRole("button", { name: "Discard draft" }).click();
  await page
    .getByRole("dialog", { name: "Discard this draft?" })
    .getByRole("button", { name: "Discard" })
    .click();
  await expect(page).toHaveURL(/\/add(\?|$)/);
}

/**
 * After Back from a draft the box page is the one the router kept: the sheet
 * must be closed, and opened again its Take photo must be at rest, reading
 * "Take photo", not "Starting a draft…" and not disabled or busy.
 */
async function expectSheetAtRest(page: Page) {
  await expect(
    page.getByRole("dialog", { name: /^Put something in / }),
  ).toBeHidden();
  await page.getByRole("button", { name: "Put something here" }).click();
  const sheet = page.getByRole("dialog", { name: /^Put something in / });
  await expect(sheet).toBeVisible();
  const take = sheet.getByRole("button", { name: "Take photo" });
  await expect(take).toBeVisible();
  await expect(take).not.toHaveAttribute("aria-disabled", "true");
  await expect(take).not.toHaveAttribute("aria-busy", "true");
  await expect(sheet.getByText("Starting a draft")).toHaveCount(0);
  // Add by hand is a live link again.
  await expect(
    sheet.getByRole("link", { name: "Add by hand" }),
  ).toHaveAttribute("href", /\/inventory\/new\?place=/);
}

/** The second time round Take photo works: another draft opens, and is discarded. */
async function takeSecondPhoto(page: Page, code: string) {
  const sheet = page.getByRole("dialog", { name: /^Put something in / });
  await takePhoto(page, sheet);
  await expect(page).toHaveURL(new RegExp(`/add/${UUID}\\?place=${code}$`));
  await expect(
    page.getByRole("img", { name: "Packaging photo 1" }),
  ).toBeVisible();
  await discardDraft(page);
}

test("put something here: Take photo opens a draft with this compartment as its place, and Save puts the item there", async ({
  app,
  page,
}) => {
  const { id, box, code, path } = await arrange(app);
  const name = `Bag screw ${id}`;
  const sheet = await openSheet(app, box.box.code, "B2");
  await expect(
    sheet.getByRole("heading", { name: "Add a new item here" }),
  ).toBeVisible();
  // The by-hand way stays, named so the two are told apart.
  await expect(
    sheet.getByRole("link", { name: "Add by hand" }),
  ).toHaveAttribute("href", `/inventory/new?place=${code}`);

  await takePhoto(page, sheet);

  // The draft opens with the photo, and with this compartment already chosen.
  await expect(page).toHaveURL(new RegExp(`/add/${UUID}\\?place=${code}$`));
  await app.hydrated();
  await expect(
    page.getByRole("img", { name: "Packaging photo 1" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Where: ${path}` }),
  ).toBeVisible();
  await expect(page.getByText("Compartment B2 chosen.")).toBeVisible();

  // The details are typed (no key: nothing is read), then Save.
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Spec").fill("M4 x 10");
  const printAfter = page.getByRole("switch", {
    name: "Print label after saving",
  });
  if (await printAfter.isEnabled()) await printAfter.click();
  await expect(printAfter).not.toBeChecked();
  await page.getByRole("button", { name: "Save", exact: true }).click();

  // The item is in that compartment. The draft was started from a place, so the item names it: its Back goes there.
  await expect(page).toHaveURL(
    new RegExp(`/i/[0-9A-Z]{6}\\?from=%2Fplaces%2F${code}$`),
  );
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(
    // Exact: the box's name carries a random tag, which can contain these two characters.
    page
      .getByRole("navigation", { name: "Location" })
      .getByText("B2", { exact: true }),
  ).toBeVisible();
  const contents = await app.api.get<{ items: { name: string }[] }>(
    `/api/v1/locations/${code}/contents`,
  );
  expect(JSON.stringify(contents)).toContain(name);
});

test("put something here: Back from the draft returns to the box, and the draft stays in the list of drafts", async ({
  app,
  page,
}) => {
  const { box, code } = await arrange(app);
  const sheet = await openSheet(app, box.box.code, "B2");
  await takePhoto(page, sheet);
  await expect(page).toHaveURL(new RegExp(`/add/${UUID}\\?place=${code}$`));
  await app.hydrated();
  await expect(
    page.getByRole("img", { name: "Packaging photo 1" }),
  ).toBeVisible();
  const draftId = new URL(page.url()).pathname.split("/").pop();

  // The page streams in after load: wait for Back to name the place.
  const back = page.getByRole("link", { name: "Back" });
  await expect(back).toHaveAttribute("href", `/places/${code}`);
  await back.click();
  await expect(
    page.getByRole("heading", { name: box.box.name, level: 1 }),
  ).toBeVisible();
  await expectSheetAtRest(page);
  await takeSecondPhoto(page, code);

  // The draft is in the list on /add, as any draft is.
  await app.visit("/add");
  const row = page.locator(`a[href="/add/${draftId}"]`);
  await expect(row).toBeVisible();
  // Opened from the list there is no place in the address, and Back goes to /add.
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/add/${draftId}$`));
  await expect(page.getByRole("link", { name: "Back" })).toHaveAttribute(
    "href",
    "/add",
  );
  await discardDraft(page);
});

test("add: /add?place= says where the item will live and keeps the place into the draft and into Add by hand instead", async ({
  app,
  page,
}) => {
  const { code, path } = await arrange(app);
  await app.visit(`/add?place=${code}`);
  await expect(
    page.getByText(`The new item will live in ${path}.`),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Add by hand instead" }),
  ).toHaveAttribute("href", `/inventory/new?place=${code}`);

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose photos" }).click();
  await (await chooser).setFiles({
    name: "bag.jpg",
    mimeType: "image/jpeg",
    buffer: await packagingPhoto(),
  });
  await expect(page).toHaveURL(new RegExp(`/add/${UUID}\\?place=${code}$`));
  await app.hydrated();
  await expect(
    page.getByRole("button", { name: `Where: ${path}` }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Back" })).toHaveAttribute(
    "href",
    `/places/${code}`,
  );
  await discardDraft(page);
  // Discarding keeps the place on the way back to /add.
  await expect(page).toHaveURL(new RegExp(`/add\\?place=${code}$`));
  await expect(
    page.getByText(`The new item will live in ${path}.`),
  ).toBeVisible();

  // The by-hand form opened from there has the place, and the mirror link.
  await page.getByRole("link", { name: "Add by hand instead" }).click();
  await expect(page).toHaveURL(new RegExp(`/inventory/new\\?place=${code}$`));
  await app.hydrated();
  await expect(
    page.getByRole("button", { name: `Place: ${path}` }),
  ).toBeVisible();
});

test("add: an unknown or archived place is ignored quietly", async ({
  app,
  page,
  baseURL,
}) => {
  const { id, room } = await arrange(app);
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Old shelf ${id}`,
    parentId: room.id,
  });
  const archived = await page.request.post(
    `/api/v1/locations/${shelf.code}/archive`,
    { data: {}, headers: { origin: String(baseURL) } },
  );
  expect(archived.ok(), `archive: ${archived.status()}`).toBe(true);

  for (const place of ["ZZZZZZ", "not-a-place", shelf.code]) {
    await app.visit(`/add?place=${place}`);
    await expect(
      page.getByRole("button", { name: "Take photo", exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/The new item will live in/)).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Add by hand instead" }),
    ).toHaveAttribute("href", "/inventory/new");
    // Nothing is said about the place (the route announcer is an alert too, so look for words).
    await expect(
      page.getByRole("alert").filter({ hasText: /place|archived|not found/i }),
    ).toHaveCount(0);
  }
});

test("add by hand from a place links to the photo way, keeping the place", async ({
  app,
  page,
}) => {
  const { code, path } = await arrange(app);
  await app.visit(`/inventory/new?place=${code}`);
  const link = page.getByRole("link", {
    name: "Add from a packaging photo instead",
  });
  await expect(link).toHaveAttribute("href", `/add?place=${code}`);
  const box = await link.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/add\\?place=${code}$`));
  await expect(
    page.getByText(`The new item will live in ${path}.`),
  ).toBeVisible();

  // The same from a drawer's Add here, then Part, and no link where no place is given.
  const cabinet = await createPlace(app.api, {
    kind: "cabinet",
    name: `Cabinet ${tag()}`,
  });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: "Drawer 1",
    parentId: cabinet.id,
  });
  await app.visit(`/places/${drawer.code}`);
  await addHere(page, "Part");
  await expect(
    page.getByRole("link", { name: "Add from a packaging photo instead" }),
  ).toHaveAttribute("href", `/add?place=${drawer.code}`);
  await app.visit("/inventory/new");
  await expect(
    page.getByRole("link", { name: "Add from a packaging photo instead" }),
  ).toHaveCount(0);
});

test("a refused photo comes back to /add with the place kept", async ({
  app,
  page,
}) => {
  const { code, path } = await arrange(app);
  // The server refuses the second upload of the same photo with a 409: expected.
  app.allowConsoleError(/409/);
  const file = {
    name: "pack27.jpg",
    mimeType: "image/jpeg",
    buffer: await packagingPhoto(),
  };
  const choose = async () => {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Choose photos" }).click();
    await (await chooser).setFiles(file);
  };

  await app.visit(`/add?place=${code}`);
  await choose();
  await expect(page).toHaveURL(new RegExp(`/add/${UUID}\\?place=${code}$`));
  await app.hydrated();
  await expect(
    page.getByRole("img", { name: "Packaging photo 1" }),
  ).toBeVisible();
  const holder = page.url();

  await app.visit(`/add?place=${code}`);
  await choose();
  await expect(page).toHaveURL(new RegExp(`/add\\?place=${code}$`));
  await expect(
    page.getByRole("alert").filter({ hasText: "pack27.jpg was not uploaded" }),
  ).toBeVisible();
  await expect(
    page.getByText(`The new item will live in ${path}.`),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Take photo", exact: true }),
  ).toBeEnabled();
  await page.getByRole("link", { name: "Open that draft" }).click();
  // The draft that holds the photo opens as it is: it was not started from this place.
  await expect(page).toHaveURL(new RegExp(`${new URL(holder).pathname}$`));
  await discardDraft(page);
});

type Metrics = {
  name: string;
  height: number;
  left: number;
  right: number;
  clientWidth: number;
  scrollWidth: number;
  clientHeight: number;
  scrollHeight: number;
};

test("at 320 px every button of the sheet is at least 44 px tall, whole and on screen", async ({
  app,
  page,
}) => {
  const { id, box } = await arrange(app);
  // An item to find, so the sheet also shows a "Put here" button.
  await createItem(app.api, {
    name: `Sheet insert ${id}`,
    spec: "M3 x 5",
    placement: { locationId: cell(box, "B1").id, quantity: 5 },
  });
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const sheet = await openSheet(app, box.box.code, "B2");
    await sheet
      .getByRole("searchbox", { name: "Search items" })
      .fill(`Sheet insert ${id}`);
    await expect(
      sheet.getByRole("button", { name: /^Put Sheet insert/ }),
    ).toBeVisible();
    await expect(
      sheet.getByRole("button", { name: "Take photo" }),
    ).toBeVisible();

    const metrics = await sheet
      .locator("button, a")
      .evaluateAll((els): Metrics[] =>
        els
          .filter((el) => (el as HTMLElement).offsetParent !== null)
          .filter((el) => !el.closest("[aria-hidden='true']"))
          .map((el) => {
            const r = el.getBoundingClientRect();
            return {
              name: (
                el.getAttribute("aria-label") ??
                el.textContent ??
                ""
              ).trim(),
              height: r.height,
              left: r.left,
              right: r.right,
              clientWidth: el.clientWidth,
              scrollWidth: el.scrollWidth,
              clientHeight: el.clientHeight,
              scrollHeight: el.scrollHeight,
            };
          }),
      );
    const names = metrics.map((m) => m.name);
    for (const wanted of ["Cancel", "Take photo", "Add by hand"]) {
      expect(names, `${width} px: buttons`).toContain(wanted);
    }
    for (const m of metrics) {
      const where = `${width} px: "${m.name}"`;
      expect(m.height, `${where} height`).toBeGreaterThanOrEqual(44);
      expect(m.scrollWidth, `${where} cut`).toBeLessThanOrEqual(m.clientWidth);
      expect(m.scrollHeight, `${where} wrapped`).toBeLessThanOrEqual(
        m.clientHeight,
      );
      expect(m.left, `${where} left edge`).toBeGreaterThanOrEqual(0);
      expect(m.right, `${where} right edge`).toBeLessThanOrEqual(width);
    }
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(sheet).toBeHidden();
  }
});

test("put something here: the browser's Back from the draft leaves the sheet closed and Take photo at rest", async ({
  app,
  page,
}) => {
  const { box, code } = await arrange(app);
  const sheet = await openSheet(app, box.box.code, "B2");
  await takePhoto(page, sheet);
  await expect(page).toHaveURL(new RegExp(`/add/${UUID}\\?place=${code}$`));
  await app.hydrated();
  await expect(
    page.getByRole("img", { name: "Packaging photo 1" }),
  ).toBeVisible();
  const draftId = new URL(page.url()).pathname.split("/").pop();

  await page.goBack();
  await expect(
    page.getByRole("heading", { name: box.box.name, level: 1 }),
  ).toBeVisible();
  await expectSheetAtRest(page);
  // It stays at rest after Cancel and after choosing another compartment.
  const open = page.getByRole("dialog", { name: /^Put something in / });
  await open.getByRole("button", { name: "Cancel" }).click();
  await expect(open).toBeHidden();
  await page.getByRole("button", { name: "Put something here" }).click();
  await expect(
    page
      .getByRole("dialog", { name: /^Put something in / })
      .getByRole("button", { name: "Take photo" }),
  ).not.toHaveAttribute("aria-busy", "true");
  await page
    .getByRole("dialog", { name: /^Put something in / })
    .getByRole("button", { name: "Cancel" })
    .click();

  // Opened again, it still works a second time.
  await page.getByRole("button", { name: "Put something here" }).click();
  const again = page.getByRole("dialog", { name: /^Put something in / });
  await expect(again.getByRole("button", { name: "Take photo" })).toBeVisible();
  await takePhoto(page, again);
  await expect(page).toHaveURL(new RegExp(`/add/${UUID}\\?place=${code}$`));
  await discardDraft(page);

  // Remove the first draft too, so none is left for the next spec.
  await page.goto(`/add/${draftId}`);
  await discardDraft(page);
});

test("put something here: one press of Take photo opens one file chooser and makes one draft", async ({
  app,
  page,
}) => {
  const { box, code } = await arrange(app);
  const openDrafts = async () =>
    (await app.api.get<{ items: { id: string }[] }>("/api/v1/intakes")).items;
  const before = await openDrafts();

  const sheet = await openSheet(app, box.box.code, "B2");
  let choosers = 0;
  page.on("filechooser", () => {
    choosers += 1;
  });
  const chooser = page.waitForEvent("filechooser");
  // Two quick presses, as on a desktop where the first chooser is slow to show.
  await sheet.getByRole("button", { name: "Take photo" }).dblclick();
  const first = await chooser;
  await page.waitForTimeout(500);
  expect(choosers).toBe(1);
  await first.setFiles({
    name: "bag.jpg",
    mimeType: "image/jpeg",
    buffer: await packagingPhoto(),
  });
  await expect(page).toHaveURL(new RegExp(`/add/${UUID}\\?place=${code}$`));
  await app.hydrated();
  const draftId = new URL(page.url()).pathname.split("/").pop();
  await page.getByRole("link", { name: "Back" }).click();

  // One new draft, not two (the specs run one at a time, so nothing else adds one).
  const after = await openDrafts();
  expect(after).toHaveLength(before.length + 1);
  expect(after.map((draft) => draft.id)).toContain(draftId);
  await page.goto(`/add/${draftId}`);
  await discardDraft(page);
});
