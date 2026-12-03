import type { Page } from "@playwright/test";
import {
  backAndCheck,
  browserBackTo,
  entriesOf,
  historyOf,
  hydratedBack,
  manyParts,
  pressUntil,
  rowInView,
  scrollWindowTo,
} from "./support/back";
import {
  cell,
  createBox,
  createItem,
  createPlace,
  ean13,
  ensurePrinter,
  rememberBarcode,
  tag,
} from "./support/data";
import { e2eEnv } from "./support/env";
import {
  codeField,
  makeWorld,
  openPutAway,
  putSheet,
  typeCode,
  typeCodeEnter,
  withoutCamera,
} from "./support/put-away";
import { setLargeLabels } from "./support/settings";
import { type App, expect, test } from "./support/test";

/**
 * Flow 62 (Back, phone): for every way into an item, the app's Back, then the
 * browser's back, asserting where each lands and that nothing bounces forward.
 *
 * "Goes back" is the Navigation API's word for a traversal: `history.length` is
 * as it was and the current entry's index is lower. A Back that follows its
 * link pushes (length plus one). Nothing here waits a fixed time after Back:
 * each step waits for what the page shows (the address, the heading, the
 * visible link that is Back at last, hydrated).
 *
 * The forms (Edit, Save, Cancel, sign-in) are flow 62's other file; the desktop
 * panel and the desktop Back are 62-back-desktop.
 */

test.beforeEach(async ({ page }) => {
  await withoutCamera(page);
});

const here = (page: Page) => historyOf(page);

/** The link of a page to `href`, the visible one (the sidebar's and the phone's are not both shown). */
const visibleLink = (page: Page, href: string) =>
  page.locator(`a[href="${href}"]`).filter({ visible: true }).first();

/** Opens a row of the list that is wholly in view without scrolling, and returns it. */
async function openRowInView(page: Page) {
  const index = await rowInView(page);
  const link = page.locator('a[href^="/i/"]').nth(index);
  const href = (await link.getAttribute("href")) as string;
  await link.click();
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9-]+/);
  return { index, href };
}

test("1. a plain Inventory list: the item's Back goes back to it, and the browser's back goes to the page before it", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  await manyParts(app.api, 1);
  await app.visit("/inventory");
  const row = page.locator('a[href^="/i/"]').filter({ visible: true }).first();
  const href = (await row.getAttribute("href")) as string;
  // The plain list names no `from`: Back goes to the plain list by default.
  expect(href).toMatch(/^\/i\/[A-Za-z0-9-]+$/);
  await row.click();
  await expect(page).toHaveURL(href);

  await backAndCheck(page, { href: "/inventory", lands: "/inventory" });
  await browserBackTo(page, /\/more$/);
});

test("2. a search with a filter chosen, scrolled: Back lands on the same list, as left, and the browser's back on the list before the chip", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const { id } = await manyParts(app.api, 36);
  await app.visit(`/inventory?q=${id}`);
  await page.getByRole("link", { name: /^Parts/ }).click();
  const list = `/inventory?q=${id}&filter=parts`;
  await expect(page).toHaveURL(list);
  await scrollWindowTo(page, 400);
  // One frame, so the keeper has written the position.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  const { href } = await openRowInView(page);
  // The row's link carries the list, search and chip, as the visitor left it.
  expect(href).toBe(`${href.split("?")[0]}?from=${encodeURIComponent(list)}`);

  await backAndCheck(page, { href: list, lands: list });
  await expect(page.getByRole("link", { name: /^Parts/ })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Math.round(window.scrollY)), {
      timeout: 4000,
    })
    .toBeGreaterThanOrEqual(398);
  expect(
    await page.evaluate(() => Math.round(window.scrollY)),
  ).toBeLessThanOrEqual(402);

  await browserBackTo(page, `/inventory?q=${id}`);
});

test("3. the same, after -1 on the item: the row shows the new quantity and the list is where it was left", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const { id } = await manyParts(app.api, 36);
  await app.visit(`/inventory?q=${id}`);
  await page.getByRole("link", { name: /^Parts/ }).click();
  const list = `/inventory?q=${id}&filter=parts`;
  await expect(page).toHaveURL(list);
  await scrollWindowTo(page, 400);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  const { index } = await openRowInView(page);
  await page.getByRole("button", { name: "−1", exact: true }).click();
  await expect(page.getByText("19", { exact: false }).first()).toBeVisible();

  await backAndCheck(page, { href: list, lands: list });
  await expect
    .poll(() => page.evaluate(() => Math.round(window.scrollY)), {
      timeout: 2000,
    })
    .toBeGreaterThanOrEqual(398);
  expect(
    await page.evaluate(() => Math.round(window.scrollY)),
  ).toBeLessThanOrEqual(402);
  await expect(page.locator('a[href^="/i/"]').nth(index)).toContainText(/19$/);
});

test("4. Places, a room, a shelf, a box, a chosen compartment, its item: Back four times, each one a step back, then the browser's back", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/more");
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Shelf ${id}`,
    parentId: room.id,
  });
  const box = await createBox(app.api, {
    name: `Box ${id}`,
    rows: 2,
    cols: 3,
    parentId: shelf.id,
  });
  const item = await createItem(app.api, {
    name: `Insert ${id}`,
    spec: "M3",
    placement: { locationId: cell(box, "B2").id, quantity: 7 },
  });
  await app.visit("/places");
  for (const place of [room, shelf, box.box]) {
    await visibleLink(page, `/places/${place.code}`).click();
    await expect(page).toHaveURL(new RegExp(`/places/${place.code}$`));
    await expect(
      page.getByRole("heading", { name: place.name, level: 1 }).first(),
    ).toBeVisible();
  }
  // Choose a compartment (the address says so), then open its item.
  await page
    .getByRole("group", { name: /compartments$/ })
    .getByRole("button", { name: /^B2, / })
    .click();
  await expect(page).toHaveURL(/\?cell=/);
  const chosen = (await here(page)).url;
  await page.getByRole("link", { name: /^Open/ }).click();
  await expect(page).toHaveURL(new RegExp(`/i/${item.code}\\?from=`));

  // Back four times: the box with its compartment still chosen, the shelf, the room, Places.
  const start = await here(page);
  await backAndCheck(page, {
    href: `/places/${box.box.code}`,
    lands: chosen,
  });
  // The box is as it was left: the compartment its address names is the one chosen (not the plain "Tap a compartment").
  await expect(
    page
      .getByRole("group", { name: /compartments$/ })
      .getByRole("button", { name: /^B2, / }),
  ).toHaveAttribute("aria-pressed", "true");
  await backAndCheck(page, {
    href: `/places/${shelf.code}`,
    lands: `/places/${shelf.code}`,
  });
  await backAndCheck(page, {
    href: `/places/${room.code}`,
    lands: `/places/${room.code}`,
  });
  const places = await backAndCheck(page, {
    href: "/places",
    lands: "/places",
  });
  expect(places.index).toBe((start.index as number) - 4);
  expect(places.length).toBe(start.length);
  await browserBackTo(page, /\/more$/);
});

test("4b. a box opened on one compartment (its label), another chosen, that one's item opened: Back shows the compartment chosen last, not the one in the address the page was loaded with", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/more");
  const box = await createBox(app.api, {
    name: `Chest ${id}`,
    rows: 2,
    cols: 2,
  });
  await createItem(app.api, {
    name: `Pin ${id}`,
    spec: "M2",
    placement: { locationId: cell(box, "A1").id, quantity: 3 },
  });
  const item = await createItem(app.api, {
    name: `Peg ${id}`,
    spec: "M2",
    placement: { locationId: cell(box, "B2").id, quantity: 4 },
  });
  const compartment = (name: string) =>
    page
      .getByRole("group", { name: /compartments$/ })
      .getByRole("button", { name: new RegExp(`^${name}, `) });
  await app.visit(`/places/${box.box.code}?cell=${cell(box, "A1").code}`);
  await expect(compartment("A1")).toHaveAttribute("aria-pressed", "true");
  await compartment("B2").click();
  await expect(page).toHaveURL(
    `/places/${box.box.code}?cell=${cell(box, "B2").code}`,
  );
  await expect(compartment("B2")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: /^Open/ }).click();
  await expect(page).toHaveURL(new RegExp(`/i/${item.code}\\?from=`));

  await backAndCheck(page, {
    href: `/places/${box.box.code}`,
    lands: `/places/${box.box.code}?cell=${cell(box, "B2").code}`,
  });
  await expect(compartment("B2")).toHaveAttribute("aria-pressed", "true");
  await expect(compartment("A1")).toHaveAttribute("aria-pressed", "false");
});

/** The scanner by the app's own link (the page stays in the router's keeping), then Look up and a typed label code. */
async function scanLabel(page: Page, code: string) {
  await page
    .getByRole("link", { name: "Scan", exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/scan/);
  await page.getByRole("button", { name: "Look up", exact: true }).click();
  await typeCodeEnter(page, code);
}

/** The compartment buttons of a box's map, or the bin buttons of a drawer's. */
const mapButton = (page: Page, name: string) =>
  page
    .getByRole("group", { name: / (compartments|bins)(,|$)/ })
    .getByRole("button", { name: new RegExp(`^${name}, `) });

/** A box of two compartments that each hold a part, and what the next tests share. */
async function boxOfTwoParts(app: App) {
  const id = tag();
  await app.signIn("/more");
  const box = await createBox(app.api, {
    name: `Chest ${id}`,
    rows: 2,
    cols: 2,
  });
  const first = await createItem(app.api, {
    name: `Pin ${id}`,
    spec: "M2",
    placement: { locationId: cell(box, "A1").id, quantity: 3 },
  });
  await createItem(app.api, {
    name: `Peg ${id}`,
    spec: "M2",
    placement: { locationId: cell(box, "B2").id, quantity: 4 },
  });
  return {
    box,
    first,
    a1: cell(box, "A1").code as string,
    b2: cell(box, "B2").code as string,
    a2: cell(box, "A2").code as string,
  };
}

test("4c. a box opened on A1's label, B2 tapped, the scanner, A1's label again: A1 is chosen, with its card, and its Take out 1 takes A1's part", async ({
  app,
  page,
}) => {
  const { box, first, a1 } = await boxOfTwoParts(app);
  await app.visit(`/places/${box.box.code}?cell=${a1}`);
  await expect(mapButton(page, "A1")).toHaveAttribute("aria-pressed", "true");
  await mapButton(page, "B2").click();
  await expect(mapButton(page, "B2")).toHaveAttribute("aria-pressed", "true");

  await scanLabel(page, a1);
  await expect(page).toHaveURL(`/places/${box.box.code}?cell=${a1}`);
  await expect(mapButton(page, "A1")).toHaveAttribute("aria-pressed", "true");
  await expect(mapButton(page, "B2")).toHaveAttribute("aria-pressed", "false");
  await expect(
    page.getByRole("link", { name: new RegExp(`^Open .*${first.name}`) }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Take out 1" }).click();
  await expect(mapButton(page, "A1")).toHaveAccessibleName(/, 2 left, /);
  await expect(mapButton(page, "B2")).toHaveAccessibleName(/, 4 left$/);
});

test("4d. the browser's back and forward across two entries of one box: each shows the compartment its address names", async ({
  app,
  page,
}) => {
  const { box, a1, b2, a2 } = await boxOfTwoParts(app);
  const here = `/places/${box.box.code}`;
  // The first entry is loaded on A1, then B2 is tapped: the entry's address now names B2.
  await app.visit(`${here}?cell=${a1}`);
  await mapButton(page, "B2").click();
  await expect(page).toHaveURL(`${here}?cell=${b2}`);
  // The second entry is the label of A2.
  await scanLabel(page, a2);
  await expect(page).toHaveURL(`${here}?cell=${a2}`);
  await expect(mapButton(page, "A2")).toHaveAttribute("aria-pressed", "true");

  await page.goBack();
  await expect(page).toHaveURL(/\/scan/);
  await page.goBack();
  await expect(page).toHaveURL(`${here}?cell=${b2}`);
  await expect(mapButton(page, "B2")).toHaveAttribute("aria-pressed", "true");
  await expect(mapButton(page, "A1")).toHaveAttribute("aria-pressed", "false");

  await page.goForward();
  await expect(page).toHaveURL(/\/scan/);
  await page.goForward();
  await expect(page).toHaveURL(`${here}?cell=${a2}`);
  await expect(mapButton(page, "A2")).toHaveAttribute("aria-pressed", "true");
  await expect(mapButton(page, "B2")).toHaveAttribute("aria-pressed", "false");
});

test("4e. a link to the box with no compartment in its address, while the box has one chosen: none is chosen", async ({
  app,
  page,
}) => {
  const { box } = await boxOfTwoParts(app);
  // The box is loaded on no compartment, so the router's copy of it says none either.
  await app.visit(`/places/${box.box.code}`);
  await mapButton(page, "B2").click();
  await expect(mapButton(page, "B2")).toHaveAttribute("aria-pressed", "true");

  await scanLabel(page, box.box.code as string);
  await expect(page).toHaveURL(`/places/${box.box.code}`);
  await expect(mapButton(page, "A1")).toHaveAttribute("aria-pressed", "false");
  await expect(mapButton(page, "B2")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: "Take out 1" })).toHaveCount(0);
});

test("5a. a drawer's bin: the item's Back goes back to the drawer, and the browser's back further", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/more");
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: room.id,
  });
  await app.api.post(`/api/v1/locations/${drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  const made = await app.api.post<{ bins: { id: string; code: string }[] }>(
    `/api/v1/locations/${drawer.id}/bins`,
    {
      changes: [
        {
          op: "add",
          rect: { col: 0, row: 0, across: 3, deep: 3 },
        },
      ],
    },
  );
  const bin = made.bins[0];
  if (!bin) throw new Error("no bin");
  const item = await createItem(app.api, {
    name: `Bit ${id}`,
    spec: "PH2",
    placement: { locationId: bin.id, quantity: 4 },
  });
  await app.visit("/places");
  await app.visit(`/places/${drawer.code}?bin=${bin.code}`);
  await page.getByRole("link", { name: /^Open/ }).first().click();
  await expect(page).toHaveURL(
    new RegExp(`/i/${item.code}\\?from=%2Fplaces%2F${drawer.code}`),
  );

  await backAndCheck(page, {
    href: `/places/${drawer.code}`,
    lands: `/places/${drawer.code}?bin=${bin.code}`,
  });
  await browserBackTo(page, /\/places$/);
});

test("5d. a drawer opened on Bin 1, Bin 2 tapped, Bin 1's label scanned and its page's link back to the drawer: Bin 1 is chosen, with its card, and its Take out 1 takes its part", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/more");
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: room.id,
  });
  await app.api.post(`/api/v1/locations/${drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  const made = await app.api.post<{ bins: { id: string; code: string }[] }>(
    `/api/v1/locations/${drawer.id}/bins`,
    {
      changes: [
        { op: "add", rect: { col: 0, row: 0, across: 3, deep: 3 } },
        { op: "add", rect: { col: 3, row: 0, across: 3, deep: 3 } },
      ],
    },
  );
  const [one, two] = made.bins;
  if (!one || !two) throw new Error("no bins");
  const first = await createItem(app.api, {
    name: `Bit ${id}`,
    spec: "PH2",
    placement: { locationId: one.id, quantity: 4 },
  });
  await createItem(app.api, {
    name: `Driver ${id}`,
    spec: "T10",
    placement: { locationId: two.id, quantity: 6 },
  });
  await app.visit(`/places/${drawer.code}?bin=${one.code}`);
  await expect(mapButton(page, "Bin 1")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await mapButton(page, "Bin 2").click();
  await expect(mapButton(page, "Bin 2")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Bin 1's label opens the bin's own page; its link to the drawer names Bin 1.
  await scanLabel(page, one.code);
  await expect(page).toHaveURL(`/places/${one.code}`);
  await page.getByRole("link", { name: `Open ${drawer.name}` }).click();
  await expect(page).toHaveURL(`/places/${drawer.code}?bin=${one.code}`);
  await expect(mapButton(page, "Bin 1")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(mapButton(page, "Bin 2")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(
    page.getByRole("link", { name: new RegExp(`^Open .*${first.name}`) }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Take out 1" }).click();
  await expect(mapButton(page, "Bin 1")).toHaveAccessibleName(/, 3 left, /);
  await expect(mapButton(page, "Bin 2")).toHaveAccessibleName(/, 6 left$/);
});

test("5e. a drawer opened on Bin 1, a loose part put in Bin 2: the address names Bin 2, and Back from that part shows Bin 2 again", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/more");
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: room.id,
  });
  await app.api.post(`/api/v1/locations/${drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  const made = await app.api.post<{ bins: { id: string; code: string }[] }>(
    `/api/v1/locations/${drawer.id}/bins`,
    {
      changes: [
        { op: "add", rect: { col: 0, row: 0, across: 3, deep: 3 } },
        { op: "add", rect: { col: 3, row: 0, across: 3, deep: 3 } },
      ],
    },
  );
  const [one, two] = made.bins;
  if (!one || !two) throw new Error("no bins");
  await createItem(app.api, {
    name: `Bit ${id}`,
    spec: "PH2",
    placement: { locationId: one.id, quantity: 4 },
  });
  const loose = await createItem(app.api, {
    name: `Loose ${id}`,
    spec: "T20",
    placement: { locationId: drawer.id, quantity: 2 },
  });
  await app.visit(`/places/${drawer.code}?bin=${one.code}`);
  await expect(mapButton(page, "Bin 1")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page
    .getByRole("button", { name: `Put ${loose.name} in a bin` })
    .click();
  await mapButton(page, "Bin 2").click();
  await expect(page.getByText(`Put ${loose.name} in Bin 2.`)).toBeVisible();
  // The bin shown is the bin the address names.
  await expect(mapButton(page, "Bin 2")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page).toHaveURL(`/places/${drawer.code}?bin=${two.code}`);

  // The part just put there, then Back: Bin 2 again, not the bin the page was opened on.
  await page
    .getByRole("link", { name: new RegExp(`^Open .*${loose.name}`) })
    .click();
  await expect(page).toHaveURL(/\/i\//);
  await backAndCheck(page, {
    href: `/places/${drawer.code}`,
    lands: `/places/${drawer.code}?bin=${two.code}`,
  });
  await expect(mapButton(page, "Bin 2")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(mapButton(page, "Bin 1")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("5b. a bag in a storage box: the item's Back goes to the bag, then the box", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/more");
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const stored = await createPlace(app.api, {
    kind: "storage_box",
    name: `Crate ${id}`,
    parentId: room.id,
  });
  await app.api.post(`/api/v1/locations/${stored.id}/bags`, {
    bags: [{ description: `Cables ${id}` }],
  });
  const found = await app.api.get<{
    children: { id: string; code: string; name: string }[];
  }>(`/api/v1/locations/${stored.id}`);
  const bag = found.children[0];
  if (!bag) throw new Error("no bag");
  const item = await createItem(app.api, {
    name: `Lead ${id}`,
    spec: "1 m",
    placement: { locationId: bag.id, quantity: 3 },
  });
  await app.visit("/places");
  await visibleLink(page, `/places/${room.code}`).click();
  await expect(page).toHaveURL(new RegExp(`/places/${room.code}$`));
  await visibleLink(page, `/places/${stored.code}`).click();
  await expect(page).toHaveURL(new RegExp(`/places/${stored.code}$`));
  await visibleLink(page, `/places/${bag.code}`).click();
  await expect(page).toHaveURL(new RegExp(`/places/${bag.code}$`));
  await page
    .locator(`a[href^="/i/${item.code}"]`)
    .filter({ visible: true })
    .first()
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/i/${item.code}\\?from=%2Fplaces%2F${bag.code}`),
  );

  await backAndCheck(page, {
    href: `/places/${bag.code}`,
    lands: `/places/${bag.code}`,
  });
  await backAndCheck(page, {
    href: `/places/${stored.code}`,
    lands: `/places/${stored.code}`,
  });
  await browserBackTo(page, `/places/${room.code}`);
});

test("5c. a plain place and a room's contents: the item's Back goes back to the place", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/more");
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Shelf ${id}`,
    parentId: room.id,
  });
  const onShelf = await createItem(app.api, {
    name: `Hinge ${id}`,
    spec: "30 mm",
    placement: { locationId: shelf.id, quantity: 2 },
  });
  const inRoom = await createItem(app.api, {
    name: `Hook ${id}`,
    spec: "20 mm",
    placement: { locationId: room.id, quantity: 5 },
  });
  await app.visit("/places");
  for (const [place, item] of [
    [shelf, onShelf],
    [room, inRoom],
  ] as const) {
    await app.visit(`/places/${place.code}`);
    await page
      .locator(`a[href^="/i/${item.code}"]`)
      .filter({ visible: true })
      .first()
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/i/${item.code}\\?from=%2Fplaces%2F${place.code}`),
    );
    await backAndCheck(page, {
      href: `/places/${place.code}`,
      lands: `/places/${place.code}`,
    });
  }
});

test("6. Scan, Look up, a typed code, Open item: Back goes back to /scan with no sheet open, and the browser's back to the page before it", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const world = await makeWorld(app);
  await app.visit("/scan");
  await page.getByRole("button", { name: "Look up", exact: true }).click();
  await typeCodeEnter(page, world.insert.code);
  const found = page.getByRole("dialog", { name: "Found it" });
  await expect(found).toContainText(world.insert.name);
  await found.getByRole("link", { name: "Open item" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/i/${world.insert.code}\\?from=%2Fscan`),
  );

  await backAndCheck(page, { href: "/scan", lands: "/scan" });
  await expect(codeField(page)).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await browserBackTo(page, /\/more$/);
});

test("7. Put away, Open: Back goes back to /scan and the sheet is drawn again; Print in browser with no printer goes back to it too", async ({
  app,
  page,
  baseURL,
}) => {
  await app.signIn("/more");
  const world = await makeWorld(app);
  const packet = ean13();
  await rememberBarcode(app.api, world.insert, packet);
  // With no printer set up the sheet offers Print in browser: the sheet is the same one both times.
  const printers = await app.api.get<{ items: { id: string }[] }>(
    "/api/v1/printers",
  );
  try {
    for (const printer of printers.items) {
      const removed = await page.request.delete(
        `/api/v1/printers/${printer.id}`,
        { headers: { origin: baseURL as string } },
      );
      expect(removed.ok(), `delete printer ${printer.id}`).toBe(true);
    }
    await openPutAway(app);
    await typeCode(page, packet);
    const sheet = putSheet(page);
    await expect(sheet).toBeVisible();
    await sheet.getByRole("link", { name: `Open ${world.insertName}` }).click();
    await expect(page).toHaveURL(
      new RegExp(`/i/${world.insert.code}\\?from=%2Fscan`),
    );

    await backAndCheck(page, {
      href: "/scan",
      lands: /\/scan\?mode=put-away$/,
    });
    await expect(putSheet(page)).toBeVisible();
    await expect(codeField(page)).toBeVisible();

    // Print in browser, from the sheet that was drawn again: its page goes back to /scan, sheet open.
    // (A press in the half second after Back is swallowed on purpose: press again until it takes.)
    const printLink = putSheet(page).locator('a[href*="/labels/print"]');
    await pressUntil(
      page,
      () => printLink.click({ timeout: 2000 }),
      () =>
        expect(page).toHaveURL(/\/labels\/print\?.*from=%2Fscan/, {
          timeout: 1500,
        }),
    );
    await backAndCheck(page, {
      href: "/scan",
      lands: /\/scan\?mode=put-away$/,
    });
    await expect(putSheet(page)).toBeVisible();
  } finally {
    await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  }
});

test("8. Reorder from the scanner: Back is Back to Scan; a mode chip keeps it and Back still goes straight to /scan", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  // A low item with a store link, so the scanner offers Reorder.
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const low = await createItem(app.api, {
    name: `Low screw ${id}`,
    spec: "M2",
    minQty: 10,
    placement: { locationId: room.id, quantity: 2 },
  });
  const lowToo = await createItem(app.api, {
    name: `Low nut ${id}`,
    spec: "M2",
    minQty: 10,
    placement: { locationId: room.id, quantity: 2 },
  });
  await app.visit("/scan");
  await page.getByRole("button", { name: "Look up", exact: true }).click();
  await typeCodeEnter(page, low.code);
  const found = page.getByRole("dialog", { name: "Found it" });
  await expect(found).toContainText(low.name);
  await found.getByRole("link", { name: /^Reorder/ }).click();
  await expect(page).toHaveURL("/reorder?from=%2Fscan");
  await expect(
    page.getByRole("link", { name: "Back to Scan" }).filter({ visible: true }),
  ).toBeVisible();

  // The first press goes straight back to the scanner.
  await backAndCheck(page, { href: "/scan", lands: "/scan" });

  // Again (another item: the scanner remembers the one it just read), and now a mode chip (a push that keeps `from`): Back steps over it.
  await found.waitFor({ state: "hidden" });
  // Enter ends a typed code with a click on Find that no pointer made: the swallow after Back is for a finger, so it opens at once.
  await typeCodeEnter(page, lowToo.code);
  await expect(found).toContainText(lowToo.name);
  // A finger's tap in the half second after a Back that went back is swallowed on purpose: tap again until it takes.
  await pressUntil(
    page,
    () =>
      found.getByRole("link", { name: /^Reorder/ }).click({ timeout: 2000 }),
    () => expect(page).toHaveURL("/reorder?from=%2Fscan", { timeout: 1500 }),
  );
  await page.getByRole("link", { name: "All with a link" }).click();
  await expect(page).toHaveURL("/reorder?show=links&from=%2Fscan");
  await backAndCheck(page, { href: "/scan", lands: "/scan", steps: 2 });
});

test("9. Reorder, a row, Back; Add store link opens the item and Back goes back to Reorder", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const bare = await createItem(app.api, {
    name: `Bare screw ${id}`,
    spec: "M2",
    minQty: 10,
    placement: { locationId: room.id, quantity: 1 },
  });
  await app.visit("/more");
  await page.goto("/reorder");
  await app.hydrated();
  const row = page
    .locator(`a[href^="/i/${bare.code}"]`)
    .filter({ visible: true })
    .first();
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/i/${bare.code}\\?from=%2Freorder`));
  await backAndCheck(page, { href: "/reorder", lands: "/reorder" });

  // A press in the half second after Back is swallowed on purpose: press again until it takes.
  const addLink = page
    .locator(`a[href^="/i/${bare.code}"]`)
    .filter({ hasText: "Add store link" });
  await pressUntil(
    page,
    () => addLink.click({ timeout: 2000 }),
    () =>
      expect(page).toHaveURL(
        new RegExp(`/i/${bare.code}\\?from=%2Freorder#reorder`),
        { timeout: 1500 },
      ),
  );
  await backAndCheck(page, { href: "/reorder", lands: "/reorder" });
});

test("9b. with script off, an item's address ending in #reorder lands on the reorder card (the card has the id)", async ({
  app,
  page,
  browser,
  baseURL,
}) => {
  await app.signIn("/more");
  const id = tag();
  const bare = await createItem(app.api, {
    name: `Anchor screw ${id}`,
    spec: "M2",
  });
  const plain = await browser.newContext({
    baseURL: baseURL as string,
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
    viewport: { width: 390, height: 844 },
  });
  const noScript = await plain.newPage();
  await noScript.goto(`/i/${bare.code}?from=%2Freorder#reorder`);
  // The streamed page and its loading skeleton are both in the document without script; only the card has the id.
  const card = noScript.locator("#reorder");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(/store link|Reorder/i);
  // The address's fragment names it, so the browser has brought it to the window.
  await expect(noScript.locator("#reorder:target")).toHaveCount(1);
  await expect
    .poll(() =>
      card.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return box.top < window.innerHeight && box.bottom > 0;
      }),
    )
    .toBe(true);
  await plain.close();
});

test("10. a run's result: an item added is opened, and its Back goes back to the result", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const added = await createItem(app.api, {
    name: `Run washer ${id}`,
    spec: "M3",
    placement: { locationId: room.id, quantity: 100 },
  });
  const done = `/inventory/run/done?added=${added.code}&place=${room.code}`;
  await app.visit(done);
  const row = page
    .locator(`a[href^="/i/${added.code}"]`)
    .filter({ visible: true })
    .first();
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/i/${added.code}\\?from=`));
  await backAndCheck(page, {
    href: /^\/inventory\/run\/done\?/,
    lands: /\/inventory\/run\/done\?/,
  });
});

test("11. an item's Barcodes card: the other item with the same barcode, and Back to the first", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const first = await createItem(app.api, { name: `Twin A ${id}`, spec: "M4" });
  const second = await createItem(app.api, {
    name: `Twin B ${id}`,
    spec: "M4",
  });
  const packet = ean13();
  await rememberBarcode(app.api, first, packet);
  await rememberBarcode(app.api, second, packet);
  await app.visit(`/i/${first.code}`);
  const other = page
    .getByRole("link", { name: new RegExp(`Twin B ${id}`) })
    .first();
  await expect(other).toHaveAttribute(
    "href",
    new RegExp(`^/i/${second.code}\\?from=%2Fi%2F${first.code}`),
  );
  await other.click();
  await expect(page).toHaveURL(new RegExp(`/i/${second.code}\\?from=`));
  await expect(
    page.getByRole("heading", { name: second.name, level: 1 }).first(),
  ).toBeVisible();
  await backAndCheck(page, {
    href: `/i/${first.code}`,
    lands: new RegExp(`/i/${first.code}$`),
  });
});

test("12. a label opened cold has nothing to go back to: Back is the link to the list, and it pushes", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const item = await createItem(app.api, {
    name: `Label cold ${tag()}`,
    spec: "M3",
  });
  const cold = await page.context().newPage();
  await cold.goto(`/I/${item.code}`);
  await cold.waitForFunction(() =>
    Object.keys(document).some((key) => key.startsWith("__reactContainer")),
  );
  const before = await historyOf(cold);
  expect(before.index).toBe(0);
  const back = await hydratedBack(cold, "/inventory");
  await back.click();
  await expect(cold).toHaveURL(/\/inventory$/);
  expect((await historyOf(cold)).length).toBe(before.length + 1);
  await cold.goBack();
  await expect(cold).toHaveURL(new RegExp(`/I/${item.code}$`));
  await cold.close();
});

test("13. a cold item with a from: Back is the link to where it says; a from that is no page of Bindex, or is the item itself, is ignored", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const item = await createItem(app.api, {
    name: `Cold ${id}`,
    spec: "M3",
    placement: { locationId: room.id, quantity: 3 },
  });
  const open = async (from: string) => {
    const cold = await page.context().newPage();
    await cold.goto(`/i/${item.code}?from=${encodeURIComponent(from)}`);
    await cold.waitForFunction(() =>
      Object.keys(document).some((key) => key.startsWith("__reactContainer")),
    );
    return cold;
  };

  const placed = await open(`/places/${room.code}`);
  const back = await hydratedBack(placed, `/places/${room.code}`);
  // Cold: it has nothing to go back to, so it pushes the place.
  const before = await historyOf(placed);
  await back.click();
  await expect(placed).toHaveURL(`/places/${room.code}`);
  expect((await historyOf(placed)).length).toBe(before.length + 1);
  await placed.close();

  for (const hostile of [
    "/api/v1/items",
    "//evil.example.com",
    `/i/${item.code}`,
    // The page itself however its code is spelt: lower case, hyphenated.
    `/i/${item.code.toLowerCase()}`,
    `/i/${item.code.slice(0, 3)}-${item.code.slice(3)}`,
    "https://evil.example.com/inventory",
  ]) {
    const cold = await open(hostile);
    await hydratedBack(cold, "/inventory");
    await expect(
      cold.getByRole("link", { name: "Back to Inventory" }).filter({
        visible: true,
      }),
    ).toHaveAttribute("href", "/inventory");
    await cold.close();
  }
});

test("14. an item's movements and Load more: Back goes back to the item, over the pages Load more pushed, then to the list", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const item = await createItem(app.api, {
    name: `Busy ${id}`,
    spec: "M3",
    placement: { locationId: room.id, quantity: 500 },
  });
  // More movements than one page of 30 holds.
  for (let n = 0; n < 32; n += 1) {
    await app.api.post("/api/v1/stock/adjust", {
      itemId: item.id,
      locationId: room.id,
      delta: -1,
      reason: "consume",
    });
  }
  const list = `/inventory?q=${id}`;
  await app.visit(list);
  await page
    .locator(`a[href^="/i/${item.code}"]`)
    .filter({ visible: true })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/i/${item.code}\\?from=`));
  await page.getByRole("link", { name: /^Show all/ }).click();
  await expect(page).toHaveURL(new RegExp(`/i/${item.code}/movements\\?from=`));
  await expect(page.getByRole("link", { name: "Load more" })).toBeVisible();
  await page.getByRole("link", { name: "Load more" }).click();
  await expect(page).toHaveURL(/movements\?pages=2&from=/);
  // Back is still "Back to <item>" and steps over the page Load more pushed.
  await expect(
    page.getByRole("link", { name: /^Back to Busy/ }).filter({ visible: true }),
  ).toBeVisible();
  await backAndCheck(page, {
    href: new RegExp(`^/i/${item.code}\\?from=`),
    lands: new RegExp(`/i/${item.code}\\?from=`),
    steps: 2,
  });
  await backAndCheck(page, { href: list, lands: list });
});

test("15. Print in browser from an item goes back to the item; from a compartment's card, back to the box with the compartment chosen", async ({
  app,
  page,
  baseURL,
}) => {
  await app.signIn("/more");
  const id = tag();
  const box = await createBox(app.api, {
    name: `Box ${id}`,
    rows: 1,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Labelled ${id}`,
    spec: "M3",
    placement: { locationId: cell(box, "A1").id, quantity: 4 },
  });
  const printers = await app.api.get<{ items: { id: string }[] }>(
    "/api/v1/printers",
  );
  try {
    for (const printer of printers.items) {
      const removed = await page.request.delete(
        `/api/v1/printers/${printer.id}`,
        { headers: { origin: baseURL as string } },
      );
      expect(removed.ok(), `delete printer ${printer.id}`).toBe(true);
    }
    // The item's own page: its derived Back is the item.
    await app.visit(`/i/${item.code}`);
    await page
      .getByRole("link", { name: "Print in browser" })
      .filter({ visible: true })
      .first()
      .click();
    await expect(page).toHaveURL(/\/labels\/print\?item=/);
    await backAndCheck(page, {
      href: `/i/${item.code}`,
      lands: new RegExp(`/i/${item.code}$`),
    });

    // The compartment card's sheet: its Back is the box, with the compartment chosen.
    await app.visit(`/places/${box.box.code}?cell=A1`);
    const chosen = (await here(page)).url;
    await page
      .getByRole("button", {
        name: new RegExp(`^Print label for ${item.name}`),
      })
      .click();
    const sheet = page.getByRole("dialog", { name: "Part label" });
    await sheet.getByRole("link", { name: "Print in browser" }).click();
    await expect(page).toHaveURL(/\/labels\/print\?item=.*from=%2Fplaces%2F/);
    // The header's Back (an icon); the page's own button holds the same words.
    await expect(
      page.locator("a[data-back]").filter({ visible: true }),
    ).toHaveAttribute("aria-label", `Back to ${box.box.name}`);
    await backAndCheck(page, {
      href: `/places/${box.box.code}`,
      lands: chosen,
    });
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  } finally {
    await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  }
});

test("15b. a box's label sheet: Turn on 50 x 40 mm labels opens Label settings, whose Back is the box", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const stored = await createPlace(app.api, {
    kind: "storage_box",
    name: `Crate ${id}`,
    parentId: room.id,
  });
  // The 50 x 40 mm labels are off (the default), so the sheet offers to turn them on.
  await setLargeLabels(page, false);
  await app.visit(`/places/${stored.code}`);
  await page.getByRole("button", { name: "Print labels" }).click();
  const sheet = page.getByRole("dialog", { name: /^Labels for/ });
  const turnOn = sheet.getByRole("link", { name: /Turn on 50 × 40 mm labels/ });
  await expect(turnOn).toBeVisible();
  await turnOn.click();
  await expect(page).toHaveURL(
    new RegExp(`/settings/labels\\?from=%2Fplaces%2F${stored.code}`),
  );
  await expect(
    page
      .getByRole("link", { name: `Back to ${stored.name}` })
      .filter({ visible: true }),
  ).toBeVisible();
  await backAndCheck(page, {
    href: `/places/${stored.code}`,
    lands: `/places/${stored.code}`,
  });
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("16. an item with no place: Choose a place opens Edit, whose Back goes back to the item", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const item = await createItem(app.api, {
    name: `No place ${tag()}`,
    spec: "M3",
  });
  await app.visit(`/i/${item.code}`);
  await page.getByRole("link", { name: "Choose a place" }).click();
  await expect(page).toHaveURL(new RegExp(`/i/${item.code}/edit`));
  await backAndCheck(page, {
    href: new RegExp(`^/i/${item.code}`),
    lands: new RegExp(`/i/${item.code}$`),
  });
});

test("17. a modified click on Back opens its address in a new page and leaves this one alone", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const { id, names } = await manyParts(app.api, 2);
  await app.visit(`/inventory?q=${id}`);
  await page
    .getByRole("link", { name: new RegExp(names[0] as string) })
    .first()
    .click();
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9]+/);
  const before = await historyOf(page);
  const back = await hydratedBack(page, `/inventory?q=${id}`);
  const [opened] = await Promise.all([
    page.context().waitForEvent("page"),
    back.click({ modifiers: ["ControlOrMeta"] }),
  ]);
  await opened.waitForLoadState("domcontentloaded");
  expect(new URL(opened.url()).pathname + new URL(opened.url()).search).toBe(
    `/inventory?q=${id}`,
  );
  expect(await historyOf(page)).toEqual(before);
  await opened.close();
});

test("18. two taps on Back 150 ms apart go back once; a tap 700 ms later is a press", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const { id, names } = await manyParts(app.api, 3);
  await app.visit(`/inventory?q=${id}`);
  await page
    .getByRole("link", { name: new RegExp(names[0] as string) })
    .first()
    .click();
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9]+/);
  const before = await historyOf(page);
  const back = await hydratedBack(page, `/inventory?q=${id}`);
  const box = (await back.boundingBox()) as NonNullable<
    Awaited<ReturnType<typeof back.boundingBox>>
  >;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(150);
  await page.touchscreen.tap(x, y);
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  const row = page.locator('a[href^="/i/"]').first();
  await expect(row).toBeVisible();
  // The second tap went nowhere: no row was opened by it, and Back went back once.
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  expect((await historyOf(page)).index).toBe((before.index as number) - 1);
  // A tap on a row, a moment after the swallow window, is a press.
  await expect(async () => {
    await row.click({ timeout: 1000 });
    await expect(page).toHaveURL(/\/i\/[A-Za-z0-9]+/, { timeout: 1000 });
  }).toPass({ timeout: 5000 });
});

test("19. an item reloaded, then Back: the list is where it was left", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const { id } = await manyParts(app.api, 36);
  await app.visit(`/inventory?q=${id}`);
  await scrollWindowTo(page, 420);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await openRowInView(page);
  await hydratedBack(page, `/inventory?q=${id}`);
  await page.reload();
  await backAndCheck(page, {
    href: `/inventory?q=${id}`,
    lands: `/inventory?q=${id}`,
  });
  await expect
    .poll(() => page.evaluate(() => Math.round(window.scrollY)), {
      timeout: 4000,
    })
    .toBeGreaterThanOrEqual(418);
});

test("20. with script off, Back is a link that navigates to its address", async ({
  app,
  page,
  browser,
  baseURL,
}) => {
  await app.signIn("/more");
  const { id, names } = await manyParts(app.api, 2);
  const plain = await browser.newContext({
    baseURL: baseURL as string,
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  const bare = await plain.newPage();
  await bare.goto(`/inventory?q=${id}`);
  await bare
    .getByRole("link", { name: new RegExp(names[0] as string) })
    .first()
    .click();
  await expect(bare).toHaveURL(/\/i\/[A-Za-z0-9]+/);
  // Without script the loading page's own Back is still in the document beside this one: the one that names the list.
  const back = bare.locator(`a[data-back][href="/inventory?q=${id}"]`).first();
  await expect(back).toHaveAttribute("aria-label", "Back to Inventory");
  await back.click();
  await expect(bare).toHaveURL(`/inventory?q=${id}`);
  await plain.close();
});

test("the page before is another page: Back is the link and pushes (a place reached by the browser's address, then an item)", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const item = await createItem(app.api, {
    name: `Elsewhere ${id}`,
    spec: "M3",
    placement: { locationId: room.id, quantity: 2 },
  });
  // The item is reached from the scanner's address, but the page before it is /more: nothing to go back to.
  await app.visit("/more");
  await page.goto(`/i/${item.code}?from=%2Fscan`);
  await page.waitForFunction(() =>
    Object.keys(document).some((key) => key.startsWith("__reactContainer")),
  );
  const before = await entriesOf(page);
  await (await hydratedBack(page, "/scan")).click();
  await expect(page).toHaveURL(/\/scan$/);
  const after = await entriesOf(page);
  expect(after.urls.length).toBe(before.urls.length + 1);
});
