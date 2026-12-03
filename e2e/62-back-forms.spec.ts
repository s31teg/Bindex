import { randomInt } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import sharp from "sharp";
import {
  backAndCheck,
  browserBackTo,
  entriesOf,
  historyOf,
  hydratedBack,
  manyParts,
  scrollWindowTo,
} from "./support/back";
import {
  cell,
  createBox,
  createItem,
  createPlace,
  ean13,
  tag,
} from "./support/data";
import { e2eEnv, OWNER_USERNAME } from "./support/env";
import {
  codeField,
  makeWorld,
  openPutAway,
  typeCodeEnter,
  whichItemSheet,
  withoutCamera,
} from "./support/put-away";
import { expect, test } from "./support/test";
import { addHere, alert, choosePlace } from "./support/ui";

/**
 * Flow 62 (Back), the forms: Edit, Save, Cancel, adding by hand, adding from a
 * photo, signing in. A form must leave no entry in the history, no sheet may
 * be left open over the page the visitor comes back to, and the visitor must
 * come back to where they came from.
 *
 * "Goes back" is a traversal: `history.length` is as it was and the current
 * entry's index is lower. "Replaces" is `history.length` as it was and the
 * index as it was. Nothing here waits a fixed time after a press: each step
 * waits for what the page shows. (One test holds still for two seconds: it
 * proves that something does NOT happen.)
 *
 * The addresses of the Back specs' other file (62-back) and the desktop file
 * (62-back-desktop) are theirs; this file is the forms' and the mechanism's
 * two measured corrections (a click made with a key is never swallowed after
 * Back; Back traverses to its exact entry).
 */

test.beforeEach(async ({ page }) => {
  await withoutCamera(page);
});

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

/** React has attached its handlers to this element: a press now is the app's, not a plain link's. */
async function reactReady(locator: Locator): Promise<void> {
  await expect
    .poll(() =>
      locator.evaluate((element) =>
        Object.keys(element).some((key) => key.startsWith("__reactProps")),
      ),
    )
    .toBe(true);
}

const save = (page: Page) =>
  page.getByRole("button", { name: "Save", exact: true });
const cancel = (page: Page) =>
  page.getByRole("link", { name: "Cancel", exact: true });
/** The Name field that is shown (a page the router keeps hidden can hold another one). */
const nameField = (page: Page) =>
  page.getByLabel("Name", { exact: true }).locator("visible=true");
const heading = (page: Page, name: string) =>
  page.getByRole("heading", { name, level: 1 }).filter({ visible: true });

/** Opens the item's Edit page from More actions, as a person does. */
async function openEditFromMenu(page: Page) {
  await page.getByRole("button", { name: "More actions" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await sheet.getByRole("link", { name: "Edit", exact: true }).click();
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9-]+\/edit/);
  await expect(nameField(page)).toBeVisible();
}

/** Opens the first row of the list that shows `name` and waits for the item page. */
async function openRow(page: Page, name: string) {
  await page
    .getByRole("link", { name: new RegExp(name) })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9-]+/);
  await expect(heading(page, name)).toBeVisible();
}

/** A traversal: no entry was added and the index is `steps` lower than `before`'s. */
async function expectTraversed(
  page: Page,
  before: Awaited<ReturnType<typeof historyOf>>,
  steps = 1,
) {
  const after = await historyOf(page);
  expect(after.length, "no entry was added").toBe(before.length);
  expect(after.index, "went back").toBe((before.index as number) - steps);
}

/** A replacement: nothing was added and the index is where it was. */
async function expectReplaced(
  page: Page,
  before: Awaited<ReturnType<typeof historyOf>>,
) {
  const after = await historyOf(page);
  expect(after.length, "no entry was added").toBe(before.length);
  expect(after.index, "the entry was replaced, not left").toBe(before.index);
}

test("21. More actions, Edit: the sheet is closed at once; Cancel goes back to the item, no sheet over it, Back is at its own centre; the browser's back goes to the list", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const name = `Hinge ${id}`;
  await createItem(app.api, { name, spec: "M3" });
  const list = `/inventory?q=${id}`;
  await app.visit(list);
  await openRow(page, name);
  const itemEntry = await historyOf(page);

  await openEditFromMenu(page);
  // The sheet was closed by the press: not left open on the item page, which the router keeps hidden.
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  const edit = await historyOf(page);
  expect(edit.length).toBe(itemEntry.length + 1);

  const cancelLink = cancel(page);
  await reactReady(cancelLink);
  await cancelLink.click();
  await expect(page).toHaveURL(itemEntry.url);
  await expectTraversed(page, edit);
  await expect(heading(page, name)).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(0);

  // Back is not covered by anything: the element at its centre is the link itself.
  const back = await hydratedBack(page, list);
  const uncovered = await back.evaluate((link) => {
    const box = link.getBoundingClientRect();
    const top = document.elementFromPoint(
      box.x + box.width / 2,
      box.y + box.height / 2,
    );
    return top !== null && (top === link || link.contains(top));
  });
  expect(uncovered, "Back is the element at its own centre").toBe(true);

  await backAndCheck(page, { href: list, lands: list });
  await browserBackTo(page, /\/more$/);
});

test("22. Edit, Save: the item shows the new name, nothing was added and no sheet is open; forward shows the form and it stays; a second Save goes back again; the browser's back goes to the list, never the form", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const name = `Latch ${id}`;
  await createItem(app.api, { name, spec: "M4" });
  const list = `/inventory?q=${id}`;
  await app.visit(list);
  await openRow(page, name);
  const itemEntry = await historyOf(page);
  await openEditFromMenu(page);
  const editEntry = await historyOf(page);

  const first = `Latch renamed ${id}`;
  await nameField(page).fill(first);
  await reactReady(save(page));
  await save(page).click();
  await expect(page).toHaveURL(itemEntry.url);
  await expect(heading(page, first)).toBeVisible();
  await expectTraversed(page, editEntry);
  await expect(page.locator("dialog[open]")).toHaveCount(0);

  // The browser's forward shows the Edit form again; the saved result it holds must not bounce the visitor back.
  await page.goForward();
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9-]+\/edit/);
  await expect(nameField(page)).toBeVisible();
  // Proof that something does not happen: two seconds, as the review that found it measured.
  await page.waitForTimeout(2000);
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9-]+\/edit/);
  await expect(nameField(page)).toBeVisible();

  // A second Save is a new result, and goes back again.
  const forwardEntry = await historyOf(page);
  const second = `Latch again ${id}`;
  await nameField(page).fill(second);
  await reactReady(save(page));
  await save(page).click();
  await expect(page).toHaveURL(itemEntry.url);
  await expect(heading(page, second)).toBeVisible();
  await expectTraversed(page, forwardEntry);

  // Never the form: the entry before the item is the list.
  await browserBackTo(page, list);
});

test("23. Edit opened cold, Save: the item replaces the form (nothing added, the form is not left)", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const item = await createItem(app.api, { name: `Pin ${id}`, spec: "M2" });
  const cold = await page.context().newPage();
  await cold.goto(`/i/${item.code}/edit`);
  await cold.waitForFunction(() =>
    Object.keys(document).some((key) => key.startsWith("__reactContainer")),
  );
  const before = await historyOf(cold);
  const renamed = `Pin renamed ${id}`;
  await nameField(cold).fill(renamed);
  await reactReady(save(cold));
  await save(cold).click();
  await expect(cold).toHaveURL(new RegExp(`/i/${item.code}$`));
  await expect(heading(cold, renamed)).toBeVisible();
  await expectReplaced(cold, before);
  // And the browser's back does not show the form.
  await cold.goBack();
  expect(cold.url()).not.toContain("/edit");
  await cold.close();
});

test("24. Edit's own Back goes back to the item", async ({ app, page }) => {
  await app.signIn("/more");
  const id = tag();
  const name = `Screw ${id}`;
  await createItem(app.api, { name, spec: "M5" });
  await app.visit(`/inventory?q=${id}`);
  await openRow(page, name);
  const itemEntry = await historyOf(page);
  await openEditFromMenu(page);
  await backAndCheck(page, { href: itemEntry.url, lands: itemEntry.url });
  await expect(heading(page, name)).toBeVisible();
});

test("25. From a place, Add here then Part, Save: the item replaces the form; the browser's back goes to the place; the item's Back goes to the place", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const cabinet = await createPlace(app.api, {
    kind: "cabinet",
    name: `Cabinet ${id}`,
    parentId: room.id,
  });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: cabinet.id,
  });
  const place = `/places/${drawer.code}`;
  await app.visit(place);
  await addHere(page, "Part");
  await expect(page).toHaveURL(
    new RegExp(`/inventory/new\\?kind=part&place=${drawer.code}`),
  );
  const form = await historyOf(page);

  const name = `Spacer ${id}`;
  await nameField(page).fill(name);
  await reactReady(save(page));
  await save(page).click();
  await expect(page).toHaveURL(
    // The saved note takes `added` off the address as soon as it shows: it may or may not be there yet.
    new RegExp(
      `/i/[A-Za-z0-9]{6}\\?from=%2Fplaces%2F${drawer.code}(&added=1)?$`,
    ),
  );
  await expect(heading(page, name)).toBeVisible();
  await expectReplaced(page, form);

  // The item's Back goes back to the place: the form is not between them.
  await backAndCheck(page, { href: place, lands: place });
});

test("25b. the same, then the browser's back from the item: the place, not the blank form", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const cabinet = await createPlace(app.api, {
    kind: "cabinet",
    name: `Cabinet ${id}`,
    parentId: room.id,
  });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: cabinet.id,
  });
  const place = `/places/${drawer.code}`;
  await app.visit(place);
  await addHere(page, "Part");
  await expect(page).toHaveURL(
    new RegExp(`/inventory/new\\?kind=part&place=${drawer.code}`),
  );
  const name = `Washer ${id}`;
  await nameField(page).fill(name);
  await reactReady(save(page));
  await save(page).click();
  await expect(heading(page, name)).toBeVisible();
  await browserBackTo(page, place);
});

test("26. A photo draft started from a place, Save: the item replaces the draft; the browser's back goes to /add; the item's Back goes to the place over the start page and the form", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const cabinet = await createPlace(app.api, {
    kind: "cabinet",
    name: `Cabinet ${id}`,
    parentId: room.id,
  });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: cabinet.id,
  });
  const place = `/places/${drawer.code}`;
  await app.visit(place);
  await addHere(page, "Part");
  await page
    .getByRole("link", { name: "Add from a packaging photo instead" })
    .click();
  await expect(page).toHaveURL(new RegExp(`/add\\?place=${drawer.code}$`));
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose photos" }).click();
  await (await chooser).setFiles({
    name: "bag.jpg",
    mimeType: "image/jpeg",
    buffer: await packagingPhoto(),
  });
  await expect(page).toHaveURL(/\/add\/[0-9a-f-]{36}/);
  await app.hydrated();
  const name = `Bag screw ${id}`;
  await nameField(page).fill(name);
  // With a printer set up (an earlier spec may have done it) saving prints a label; this spec is not about that.
  const printAfter = page.getByRole("switch", {
    name: "Print label after saving",
  });
  if (await printAfter.isEnabled()) await printAfter.click();
  await expect(printAfter).not.toBeChecked();
  const draft = await historyOf(page);
  await reactReady(save(page));
  await save(page).click();
  await expect(page).toHaveURL(
    new RegExp(`/i/[A-Za-z0-9]{6}\\?from=%2Fplaces%2F${drawer.code}`),
  );
  await expect(heading(page, name)).toBeVisible();
  await expectReplaced(page, draft);

  // The item's Back steps over the start page /add and the form the visitor came through, and lands on the place.
  const item = await historyOf(page);
  await backAndCheck(page, { href: place, lands: place, steps: 3 });
  expect((await historyOf(page)).index).toBe((item.index as number) - 3);
});

test("26b. the same draft, the browser's back from the item: /add, not the old draft", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  // The place exists before the draft page is drawn: that page lists the places it is drawn with.
  const box = await createBox(app.api, {
    name: `Photo box ${id}`,
    rows: 2,
    cols: 2,
  });
  await app.visit("/add");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose photos" }).click();
  await (await chooser).setFiles({
    name: "bag.jpg",
    mimeType: "image/jpeg",
    buffer: await packagingPhoto(),
  });
  await expect(page).toHaveURL(/\/add\/[0-9a-f-]{36}/);
  await app.hydrated();
  const name = `Photo nut ${id}`;
  await nameField(page).fill(name);
  await choosePlace(page, {
    label: "Where",
    search: box.box.name,
    result: "Organiser box",
    cell: "A1",
  });
  const printAfter = page.getByRole("switch", {
    name: "Print label after saving",
  });
  if (await printAfter.isEnabled()) await printAfter.click();
  await expect(printAfter).not.toBeChecked();
  await reactReady(save(page));
  await save(page).click();
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9]{6}/);
  await expect(heading(page, name)).toBeVisible();
  await browserBackTo(page, /\/add$/);
  await expect(
    page.getByRole("button", { name: "Choose photos" }),
  ).toBeVisible();
});

test("27. Signed out, an item's address, sign in: the item is shown and the sign-in page is not left in the history", async ({
  app,
  page,
  browser,
  baseURL,
}) => {
  await app.signIn("/more");
  const id = tag();
  const item = await createItem(app.api, { name: `Gasket ${id}`, spec: "M6" });
  const stranger = await browser.newContext({
    baseURL: baseURL as string,
    viewport: page.viewportSize() ?? { width: 390, height: 844 },
    hasTouch: true,
  });
  try {
    const visitor = await stranger.newPage();
    await withoutCamera(visitor);
    await visitor.goto(`/i/${item.code}`);
    await expect(visitor).toHaveURL(/\/login\?next=/);
    await visitor.getByLabel("Username").fill(OWNER_USERNAME);
    await visitor.getByLabel("Password").fill(e2eEnv("E2E_OWNER_PASSWORD"));
    await visitor.getByRole("button", { name: "Sign in" }).click();
    await expect(visitor).toHaveURL(new RegExp(`/i/${item.code}$`));
    await expect(heading(visitor, `Gasket ${id}`)).toBeVisible();
    const { urls } = await entriesOf(visitor);
    expect(
      urls.filter((url) => url.startsWith("/login")),
      "the sign-in page is not left behind",
    ).toEqual([]);
    // The browser's back does not bounce forward through /login.
    await visitor.goBack();
    expect(visitor.url()).not.toContain("/login");
  } finally {
    await stranger.close();
  }
});

test("28. Sign out from More, sign in: the browser's back goes to More, not to /login", async ({
  app,
  page,
  browser,
  baseURL,
}) => {
  await app.signIn("/more");
  const stranger = await browser.newContext({
    baseURL: baseURL as string,
    viewport: page.viewportSize() ?? { width: 390, height: 844 },
    hasTouch: true,
  });
  try {
    const visitor = await stranger.newPage();
    await withoutCamera(visitor);
    await visitor.goto("/login");
    await visitor.getByLabel("Username").fill(OWNER_USERNAME);
    await visitor.getByLabel("Password").fill(e2eEnv("E2E_OWNER_PASSWORD"));
    await visitor.getByRole("button", { name: "Sign in" }).click();
    await expect(visitor).toHaveURL(/\/inventory$/);
    await visitor.getByRole("link", { name: "More", exact: true }).click();
    await expect(visitor).toHaveURL(/\/more$/);
    await visitor.waitForFunction(() =>
      Object.keys(document).some((key) => key.startsWith("__reactContainer")),
    );
    // This browser's own session only: the spec's signed-in page keeps its session.
    await visitor.getByRole("button", { name: "Sign out" }).click();
    await expect(visitor).toHaveURL(/\/login/);
    await visitor.getByLabel("Username").fill(OWNER_USERNAME);
    await visitor.getByLabel("Password").fill(e2eEnv("E2E_OWNER_PASSWORD"));
    await visitor.getByRole("button", { name: "Sign in" }).click();
    await expect(visitor).toHaveURL(/\/inventory$/);
    await expect(
      visitor.getByRole("heading", { name: "Inventory", level: 1 }).first(),
    ).toBeVisible();
    const { urls } = await entriesOf(visitor);
    expect(urls.filter((url) => url.startsWith("/login"))).toEqual([]);
    await visitor.goBack();
    await expect(visitor).toHaveURL(/\/more$/);
  } finally {
    await stranger.close();
  }
});

test("29. a sign-in `next` that is an API address is not followed: it signs in to the start page", async ({
  app,
  page,
  browser,
  baseURL,
}) => {
  await app.signIn("/more");
  const stranger = await browser.newContext({
    baseURL: baseURL as string,
    viewport: page.viewportSize() ?? { width: 390, height: 844 },
    hasTouch: true,
  });
  try {
    const visitor = await stranger.newPage();
    await withoutCamera(visitor);
    await visitor.goto("/login?next=%2Fapi%2Fv1%2Fitems");
    await visitor.getByLabel("Username").fill(OWNER_USERNAME);
    await visitor.getByLabel("Password").fill(e2eEnv("E2E_OWNER_PASSWORD"));
    await visitor.getByRole("button", { name: "Sign in" }).click();
    await expect(visitor).toHaveURL(/\/inventory$/);
    await expect(
      visitor.getByRole("heading", { name: "Inventory", level: 1 }).first(),
    ).toBeVisible();
    const { urls } = await entriesOf(visitor);
    expect(urls.filter((url) => url.startsWith("/api"))).toEqual([]);
    expect(urls.filter((url) => url.startsWith("/login"))).toEqual([]);
  } finally {
    await stranger.close();
  }
});

/**
 * Delete from the item's More actions: the visitor leaves the deleted item's page the way
 * Cancel does, and the page is never left behind.
 */
async function deleteFromMenu(page: Page, name: string) {
  const more = page
    .getByRole("button", { name: "More actions" })
    .filter({ visible: true });
  await reactReady(more);
  await more.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(
    sheet.getByRole("heading", { name: `Delete ${name}?` }),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Delete", exact: true }).click();
}

const rowOf = (page: Page, name: string) =>
  page.getByRole("link", { name: new RegExp(name) }).filter({ visible: true });

test("30. Delete an item opened from Inventory with a search and a filter: the visitor lands on that list, the item is not in it, no sheet is open, and the browser's back goes to the page before the list", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const gone = `Delete me ${id}`;
  const kept = `Keep me ${id}`;
  await createItem(app.api, { name: gone, spec: "M3" });
  await createItem(app.api, { name: kept, spec: "M3" });
  const list = `/inventory?q=${id}&filter=parts`;
  await app.visit(list);
  await expect(rowOf(page, gone)).toHaveCount(1);
  await openRow(page, gone);
  const itemEntry = await historyOf(page);

  await deleteFromMenu(page, gone);
  await expect(page).toHaveURL(list);
  await expectTraversed(page, itemEntry);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  // The list the router had kept is drawn again: the deleted item is not in it, the other one is.
  await expect(rowOf(page, kept)).toHaveCount(1);
  await expect(rowOf(page, gone)).toHaveCount(0);

  // The browser's back never shows the deleted item's page, and never "not found".
  await browserBackTo(page, /\/more$/);
  await expect(page.getByText(/not found|No item/i)).toHaveCount(0);
});

test("31. Delete an item opened from a box's compartment: the visitor lands on the box with the compartment chosen, the item is not in its card, and the browser's back goes to the page before the box", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const box = await createBox(app.api, {
    name: `Delete box ${id}`,
    rows: 1,
    cols: 2,
  });
  const gone = `Delete shim ${id}`;
  // Lives in the compartment with nothing in it yet, so it has no history and can be deleted.
  await createItem(app.api, {
    name: gone,
    spec: "M2",
    placement: { locationId: cell(box, "A1").id, quantity: 0 },
  });
  const place = `/places/${box.box.code}?cell=${cell(box, "A1").code}`;
  await app.visit(place);
  await page
    .getByRole("link", { name: new RegExp(`^Open ${gone}`) })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9]{6}\?from=/);
  await expect(heading(page, gone)).toBeVisible();
  const itemEntry = await historyOf(page);

  await deleteFromMenu(page, gone);
  await expect(page).toHaveURL(place);
  await expectTraversed(page, itemEntry);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: `Delete box ${id}`, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText(gone).filter({ visible: true })).toHaveCount(0);

  await browserBackTo(page, /\/more$/);
});

test("32. Delete an item opened cold by its code: its page is replaced by the list Back names, so nothing of it is left in the history", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const gone = `Delete cold ${id}`;
  const made = await createItem(app.api, { name: gone, spec: "M4" });
  const cold = await page.context().newPage();
  await withoutCamera(cold);
  await cold.goto(`/i/${made.code}`);
  await expect(heading(cold, gone)).toBeVisible();
  await cold.waitForFunction(() =>
    Object.keys(document).some((key) => key.startsWith("__reactContainer")),
  );
  const before = await historyOf(cold);

  await deleteFromMenu(cold, gone);
  await expect(cold).toHaveURL(/\/inventory$/);
  await expectReplaced(cold, before);
  await expect(cold.locator("dialog[open]")).toHaveCount(0);
  const { urls, index } = await entriesOf(cold);
  expect(
    urls.slice(0, index + 1).filter((url) => url.includes(made.code)),
    "the deleted item's page is not left behind",
  ).toEqual([]);
  await expect(rowOf(cold, gone)).toHaveCount(0);
  await cold.close();
});

test("33. a Delete that is refused keeps the item's page and shows its toast", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const gone = `Delete refused ${id}`;
  const made = await createItem(app.api, { name: gone, spec: "M5" });
  const list = `/inventory?q=${id}`;
  await app.visit(list);
  await openRow(page, gone);
  const itemEntry = await historyOf(page);
  const more = page.getByRole("button", { name: "More actions" });
  await reactReady(more);
  await more.click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(
    sheet.getByRole("heading", { name: `Delete ${gone}?` }),
  ).toBeVisible();
  // It gains stock history while the sheet is open, so the delete is refused.
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  await app.api.post("/api/v1/stock/adjust", {
    itemId: made.id,
    locationId: room.id,
    delta: 3,
    reason: "receive",
  });
  await sheet.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(
    alert(page, /has stock history and cannot be deleted/),
  ).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  const after = await historyOf(page);
  expect(after).toEqual(itemEntry);
  await expect(heading(page, gone)).toBeVisible();
});

test("a post without a script still saves and still reaches the item: Edit's form redirects (303)", async ({
  app,
  page,
  browser,
  baseURL,
}) => {
  await app.signIn("/more");
  const id = tag();
  const item = await createItem(app.api, { name: `Rivet ${id}`, spec: "M3" });
  const stranger = await browser.newContext({
    baseURL: baseURL as string,
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  try {
    const plain = await stranger.newPage();
    await plain.goto(`/i/${item.code}/edit`);
    await expect(nameField(plain)).toBeVisible();
    // Nothing the script fills in is posted: `after` is empty, so the action redirects.
    await expect(plain.locator('input[name="after"]')).toHaveValue("");
    await nameField(plain).fill(`Rivet renamed ${id}`);
    await save(plain).click();
    await plain.waitForURL(new RegExp(`/i/${item.code}$`));
    await expect(
      plain.getByRole("heading", { name: `Rivet renamed ${id}`, level: 1 }),
    ).toBeVisible();
  } finally {
    await stranger.close();
  }
});

test("a chosen picture still saves through the Save that goes back: Show no picture, Save, the item has none", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const item = await createItem(app.api, {
    name: "Heat-set insert",
    spec: "M2×4×3.2",
    tags: [id],
  });
  await app.visit(`/inventory?q=${id}`);
  await page
    .getByRole("link", { name: /Heat-set insert/ })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/i/${item.code}`));
  const itemEntry = await historyOf(page);
  const pictures = page
    .locator("main img[data-part-picture]")
    .locator("visible=true");
  await expect(pictures).toHaveCount(1);

  await openEditFromMenu(page);
  const edit = await historyOf(page);
  const choice = page.getByRole("group", { name: "Picture", exact: true });
  await choice.getByRole("button", { name: "Show no picture" }).click();
  await expect(choice).toContainText("No picture: your choice.");
  await reactReady(save(page));
  await save(page).click();
  await expect(page).toHaveURL(itemEntry.url);
  await expectTraversed(page, edit);
  // The item page that was kept behind the form shows the saved choice: no picture.
  await expect(pictures).toHaveCount(0);
  await expect(page.getByRole("img", { name: "No photo yet" })).toBeVisible();
});

test("add by hand from Put away: Save goes back to the scanner (nothing added), the scanner keeps its mode, and the same packet then finds the new item", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const box = await createBox(app.api, {
    name: `Hand box ${id}`,
    rows: 2,
    cols: 2,
  });
  const packet = ean13();
  await openPutAway(app);
  await typeCodeEnter(page, packet);
  const which = whichItemSheet(page);
  await expect(which).toBeVisible();
  await which.getByRole("link", { name: "Add by hand instead" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/inventory/new\\?barcode=${packet}&back=scan`),
  );
  const form = await historyOf(page);
  await nameField(page).fill(`Cable clip ${id}`);
  await choosePlace(page, {
    label: "Place",
    search: box.box.name,
    result: "Organiser box",
    cell: "A1",
  });
  await page.getByRole("spinbutton", { name: "Starting quantity" }).fill("10");
  await reactReady(save(page));
  await save(page).click();
  await expect(page).toHaveURL(/\/scan\?mode=put-away$/);
  await expectTraversed(page, form);
  await expect(codeField(page)).toBeVisible();
  await expect(which).toHaveCount(0);
  // The browser's back from the scanner goes to the page before the scanner, not to the form.
  await browserBackTo(page, /\/more$/);
});

/**
 * The half second after a Back that went back swallows what a finger
 * does and never what a key does. A hand-held reader types its code and Enter
 * the instant after Back; Enter in the code field is a click on Find that is
 * made by the browser, with no pointer.
 */
test("a typed code ended with Enter right after a Back that went back opens the sheet: the swallow is for a finger, not a key", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const world = await makeWorld(app);
  // Records every click with the time, whether it came from a pointer, and whether the page's own handlers still saw it.
  await page.addInitScript(() => {
    const log: Array<{
      at: number;
      target: string;
      pointer: boolean;
      reached: boolean;
    }> = [];
    (window as unknown as { __clicks: typeof log }).__clicks = log;
    window.addEventListener(
      "click",
      (event) => {
        const target = event.target as Element | null;
        const entry = {
          at: performance.now(),
          target:
            target?.closest("a[data-back]") !== null && target
              ? "back"
              : (target?.closest("button")?.textContent ?? "").trim(),
          pointer:
            event.detail > 0 ||
            ((event as PointerEvent).pointerType ?? "") !== "",
          reached: false,
        };
        log.push(entry);
        document.addEventListener(
          "click",
          () => {
            entry.reached = true;
          },
          { once: true },
        );
      },
      true,
    );
  });
  await app.visit("/scan");
  await page.getByRole("button", { name: "Look up", exact: true }).click();
  await typeCodeEnter(page, world.insert.code);
  const found = page.getByRole("dialog", { name: "Found it" });
  await expect(found).toContainText(world.insert.name);
  await found.getByRole("link", { name: "Open item" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/i/${world.insert.code}\\?from=%2Fscan`),
  );

  const second = await createItem(app.api, {
    name: `Second ${world.id}`,
    spec: "M2",
  });
  const back = await hydratedBack(page, "/scan");
  const before = await historyOf(page);
  await back.click();
  // At once: no wait, no retry. The field is typed into and Enter pressed as soon as the page is the scanner.
  await expect(codeField(page)).toBeVisible();
  await codeField(page).fill(second.code);
  await codeField(page).press("Enter");
  await expect(found).toContainText(second.name);
  expect((await historyOf(page)).index).toBe((before.index as number) - 1);

  // What the page saw: the Enter's click on Find was made well inside the half second after Back, and reached the page.
  const clicks = await page.evaluate(
    () =>
      (
        window as unknown as {
          __clicks: Array<{
            at: number;
            target: string;
            pointer: boolean;
            reached: boolean;
          }>;
        }
      ).__clicks,
  );
  const pressed = clicks.findLast((entry) => entry.target === "back");
  const find = clicks.findLast((entry) => entry.target === "Find");
  expect(pressed, "Back was pressed").toBeDefined();
  expect(find, "Find was clicked by Enter").toBeDefined();
  expect(find?.pointer, "that click had no pointer").toBe(false);
  expect(find?.reached, "and it was not swallowed").toBe(true);
  // How soon it came is not the test's to control: when the machine was slow the click came after the half second and proves nothing; say so.
  test.info().annotations.push({
    type: "enter-after-back-ms",
    description: String(Math.round((find?.at ?? 0) - (pressed?.at ?? 0))),
  });
});

/**
 * Back goes to the exact entry it chose, by its key, wherever the
 * browser's own steps would have been miscounted: entries added by a page load
 * with no gesture, by a redirect-like load from script, and by a push in code
 * long after a tap. The list is found where it was left, and the browser's
 * back afterwards goes further back, never forward.
 */
for (const kind of ["load", "assign", "push"] as const) {
  test(`an entry added with no gesture (${
    {
      load: "a page load between the list and the item",
      assign: "a load from script after a slow action",
      push: "a push in code two seconds after the tap",
    }[kind]
  }): Back lands on the list, found where it was left, and the browser's back goes further back`, async ({
    app,
    page,
  }) => {
    await app.signIn("/more");
    const { id } = await manyParts(app.api, 36);
    const list = `/inventory?q=${id}`;
    await app.visit(list);
    await scrollWindowTo(page, 400);
    // One frame, so the keeper has written the position.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const listEntry = await historyOf(page);
    const link = page
      .locator('a[href^="/i/"]')
      .filter({ visible: true })
      .nth(
        await page.locator('a[href^="/i/"]').evaluateAll((links) =>
          links.findIndex((l) => {
            const box = l.getBoundingClientRect();
            return box.top > 120 && box.bottom < 700;
          }),
        ),
      );
    await link.click();
    await expect(page).toHaveURL(/\/i\/[A-Za-z0-9-]+/);
    await app.hydrated();
    const itemUrl = (await historyOf(page)).url;

    if (kind === "load") {
      // A browser-made load of the same page: an entry no gesture made.
      await page.goto(`${itemUrl}&t=1`);
      await app.hydrated();
    } else if (kind === "assign") {
      await page.evaluate(() => {
        setTimeout(() => location.assign(`${location.href}&t=2`), 0);
      });
      await page.waitForURL(/t=2/);
      await app.hydrated();
    } else {
      // Two seconds after the tap, the page pushes an entry of its own (Next patches pushState into the router).
      await page.waitForTimeout(2300);
      await page.evaluate(() =>
        history.pushState(
          null,
          "",
          `${location.pathname}${location.search}&t=3`,
        ),
      );
    }
    const current = await historyOf(page);
    expect(current.index).toBe((listEntry.index as number) + 2);

    // Back names the list; the entry it lands on is the list's, exactly.
    await backAndCheck(page, { href: list, lands: list, steps: 2 });
    await expect
      .poll(() => page.evaluate(() => Math.round(window.scrollY)), {
        timeout: 4000,
      })
      .toBeGreaterThanOrEqual(398);
    expect(
      await page.evaluate(() => Math.round(window.scrollY)),
    ).toBeLessThanOrEqual(402);
    await browserBackTo(page, /\/more$/);
  });
}

test("an address loaded twice in a row (one entry or two, by engine): Back lands on that page and the browser's back goes further back, never forward", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const { id } = await manyParts(app.api, 3);
  const list = `/inventory?q=${id}`;
  await page.goto(list);
  await app.hydrated();
  // A second load of the same address, as a script's goto makes: WebKit lists two entries of one key.
  await page.goto(list);
  await app.hydrated();
  await page
    .locator('a[href^="/i/"]')
    .filter({ visible: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9-]+/);
  const before = await historyOf(page);
  const back = await hydratedBack(page, list);
  await back.click();
  await expect(page).toHaveURL(list);
  const after = await historyOf(page);
  expect(after.length).toBe(before.length);
  expect(after.index).toBeLessThan(before.index as number);
  await page.goBack();
  await expect(page).toHaveURL(/\/more$/);
});

test("the print page: its own Back button goes where the header's Back goes, with the same words, from an item, a place, the scanner and Labels", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const box = await createBox(app.api, {
    name: `Box ${id}`,
    rows: 1,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Stainless countersunk insert with a long descriptive name ${id}`,
    spec: "M3×5×4",
    placement: { locationId: box.compartments[0]?.id as string, quantity: 4 },
  });
  const cases: Array<{
    address: string;
    to: string;
    href: string | RegExp;
  }> = [
    {
      address: `/labels/print?item=${item.code}`,
      to: `Stainless countersunk insert with a long descriptive name ${id} M3×5×4`,
      href: `/i/${item.code}`,
    },
    {
      address: `/labels/print?place=${box.box.code}`,
      to: `Box ${id}`,
      href: `/places/${box.box.code}`,
    },
    {
      address: `/labels/print?item=${item.code}&from=${encodeURIComponent("/scan?mode=put-away")}`,
      to: "Scan",
      href: "/scan?mode=put-away",
    },
    {
      address: `/labels/print?item=${item.code}&from=${encodeURIComponent("/labels")}`,
      to: "Labels",
      href: "/labels",
    },
  ];
  for (const one of cases) {
    await app.visit(one.address);
    // The header's Back (an icon) and the toolbar's button (words) are two links to one page.
    const header = page.locator("a[data-back]").filter({ visible: true });
    await expect(header).toHaveAttribute("aria-label", `Back to ${one.to}`);
    await expect(header).toHaveAttribute("href", one.href as string);
    const button = page
      .locator("a:not([data-back])")
      .filter({
        hasText: new RegExp(
          `^Back to ${one.to.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
        ),
      })
      .filter({ visible: true });
    await expect(button).toHaveCount(1);
    await expect(button).toHaveAttribute("href", one.href as string);
  }

  // Pressed, the button goes back like the header's: from an item's page, a traversal.
  await app.visit(`/i/${item.code}`);
  await page
    .getByRole("link", { name: "Print in browser" })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/labels\/print\?item=/);
  const printed = await historyOf(page);
  const button = page
    .locator("a:not([data-back])")
    .filter({ hasText: /^Back to / })
    .filter({ visible: true });
  await reactReady(button);
  await button.click();
  await expect(page).toHaveURL(new RegExp(`/i/${item.code}$`));
  await expectTraversed(page, printed);
});

/** What a Save posts as `after` (a multipart body), for each action post the page makes. */
function afterOfPosts(page: Page): () => string[] {
  const bodies: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.headers()["next-action"]) {
      bodies.push(request.postData() ?? "");
    }
  });
  return () =>
    bodies.map(
      (body) =>
        /name="(?:_\d+_)?after"\r?\n\r?\n([^\r\n]*)/.exec(body)?.[1] ??
        "(none)",
    );
}

test("34. what Save posts as `after` is decided when the form is sent, not when it was drawn", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const id = tag();
  const name = `Rivet ${id}`;
  await createItem(app.api, { name, spec: "M3" });
  const list = `/inventory?q=${id}`;
  await app.visit(list);
  await openRow(page, name);
  const itemEntry = await historyOf(page);
  await openEditFromMenu(page);
  await reactReady(save(page));
  const after = page.locator('input[name="after"]');
  // Opened from the item, the form says "back" once the script has run.
  await expect(after).toHaveValue("back");
  // The value the form was drawn with is overwritten after that; the send reads the page as it is then.
  await after.evaluate((input) => {
    (input as HTMLInputElement).value = "";
  });
  const posted = afterOfPosts(page);
  await nameField(page).fill(`Rivet renamed ${id}`);
  await save(page).click();
  await expect(page).toHaveURL(itemEntry.url);
  expect(posted(), "the send refreshed `after` from the history").toEqual([
    "back",
  ]);

  // Opened cold the form has nothing to go back to: a value forced to "back" is read as it is sent, and is empty.
  const cold = await page.context().newPage();
  const code = itemEntry.url.match(/\/i\/([A-Za-z0-9-]+)/)?.[1] as string;
  await cold.goto(`/i/${code}/edit`);
  await reactReady(save(cold));
  const coldAfter = cold.locator('input[name="after"]');
  await expect(coldAfter).toHaveValue("");
  await coldAfter.evaluate((input) => {
    (input as HTMLInputElement).value = "back";
  });
  const coldPosted = afterOfPosts(cold);
  await nameField(cold).fill(`Rivet again ${id}`);
  await save(cold).click();
  await expect(cold).toHaveURL(new RegExp(`/i/${code}$`));
  expect(coldPosted()).toEqual([""]);
  await cold.close();
});
