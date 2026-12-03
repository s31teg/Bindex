import type { Page } from "@playwright/test";
import {
  backAndCheck,
  browserBackTo,
  entriesOf,
  historyOf,
  hydratedClose,
  manyParts,
  pressUntil,
} from "./support/back";
import { createBox, createItem, createPlace, tag } from "./support/data";
import {
  holdNext,
  installFlightHold,
  releaseAll,
  waitUntilHeld,
} from "./support/flight-hold";
import { expect, test } from "./support/test";

/**
 * Flow 62 (Back, desktop, 1440 x 900): every pushed page has a Back above its
 * title with the words of where it goes, in Index Blue as a link; the pages
 * that are the sidebar's own (Labels, Reorder, the settings) have none unless
 * they were reached from another page; and the Inventory panel replaces its
 * entry when another row is chosen and goes back, or replaces, on Close
 * details.
 */

/** The Back drawn above the title: its words, and the address it holds. */
async function desktopBack(page: Page) {
  const back = page.locator("a[data-back]").filter({ visible: true });
  await expect(back).toHaveCount(1);
  // A link the page is still replacing has no box for a moment: read the height once it has one.
  await expect
    .poll(async () => (await back.boundingBox())?.height ?? 0, {
      message: "the Back has a box",
    })
    .toBeGreaterThan(0);
  return {
    words: ((await back.innerText()) ?? "").trim(),
    href: await back.getAttribute("href"),
    name: await back.getAttribute("aria-label"),
    colour: await back.evaluate((el) => getComputedStyle(el).color),
    height: (await back.boundingBox())?.height ?? 0,
    aboveTitle: await back.evaluate((el) => {
      const title = [...document.querySelectorAll("h1")].find(
        (h) => h.getClientRects().length > 0,
      );
      return (
        title !== undefined &&
        (el.compareDocumentPosition(title) &
          Node.DOCUMENT_POSITION_FOLLOWING) !==
          0
      );
    }),
  };
}

async function expectBack(
  page: Page,
  path: string,
  expected: { words: string; href: string | RegExp; name?: string },
) {
  await page.goto(path);
  await page.waitForFunction(() =>
    Object.keys(document).some((key) => key.startsWith("__reactContainer")),
  );
  // The loading page has a Back of its own until the page has streamed in, and for a room, an item or a place
  // to print it is the same words and address as the page's: wait for the loading page to go before reading.
  await expect(
    page.locator("main [data-skeleton]"),
    `${path}: the page has streamed in`,
  ).toHaveCount(0);
  await expect(
    page.locator("a[data-back]").filter({ visible: true }),
    `${path}: Back names where it goes`,
  ).toHaveAttribute("href", expected.href);
  const back = await desktopBack(page);
  expect(back.words, `${path}: the words of Back`).toBe(expected.words);
  expect(back.name, `${path}: its name`).toBe(
    expected.name ?? `Back to ${expected.words}`,
  );
  if (expected.href instanceof RegExp) {
    expect(back.href, `${path}: where it goes`).toMatch(expected.href);
  } else {
    expect(back.href, `${path}: where it goes`).toBe(expected.href);
  }
  expect(back.aboveTitle, `${path}: above the title`).toBe(true);
  expect(back.height, `${path}: a 44 px target`).toBeGreaterThanOrEqual(43.5);
  return back;
}

test("30. every pushed page has a visible Back with words, and the sidebar's own pages have none", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const id = tag();
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Garage ${id}`,
  });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Shelf ${id}`,
    parentId: room.id,
  });
  const box = await createBox(app.api, {
    name: `Box ${id}`,
    rows: 1,
    cols: 2,
    parentId: shelf.id,
  });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: room.id,
  });
  await app.api.post(`/api/v1/locations/${drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  const item = await createItem(app.api, {
    name: `Insert ${id}`,
    spec: "M3×5",
    placement: { locationId: shelf.id, quantity: 12 },
  });
  const itemWords = `Insert ${id} M3×5`;
  const panel = `/inventory?q=${id}&item=${item.code}`;

  // An item opened from the panel: the list, with that item's panel open.
  const fromPanel = await expectBack(
    page,
    `/i/${item.code}?from=${encodeURIComponent(panel)}`,
    { words: "Inventory", href: panel },
  );
  // Index Blue, a link (the accent token of the theme in force).
  expect(fromPanel.colour).not.toBe("rgb(0, 0, 0)");
  await expectBack(page, `/i/${item.code}`, {
    words: "Inventory",
    href: "/inventory",
  });
  // Edit and Movements: the item; Edit from the panel: the panel.
  await expectBack(page, `/i/${item.code}/edit`, {
    words: itemWords,
    href: `/i/${item.code}`,
  });
  await expectBack(
    page,
    `/i/${item.code}/edit?from=${encodeURIComponent(panel)}`,
    { words: "Inventory", href: panel },
  );
  await expectBack(page, `/i/${item.code}/movements`, {
    words: itemWords,
    href: `/i/${item.code}`,
  });
  // A place: the parent's name; the grid and bins pages: the place.
  await expectBack(page, `/places/${shelf.code}`, {
    words: room.name,
    href: `/places/${room.code}`,
  });
  await expectBack(page, `/places/${room.code}`, {
    words: "Places",
    href: "/places",
  });
  await expectBack(page, `/places/${box.box.code}/grid`, {
    words: box.box.name,
    href: `/places/${box.box.code}`,
  });
  await expectBack(page, `/places/${drawer.code}/bins`, {
    words: drawer.name,
    href: `/places/${drawer.code}`,
  });
  // Adding: the list, or the place it was opened from.
  await expectBack(page, "/inventory/new", {
    words: "Inventory",
    href: "/inventory",
  });
  await expectBack(page, `/inventory/new?place=${shelf.code}`, {
    words: shelf.name,
    href: `/places/${shelf.code}`,
  });
  await expectBack(page, "/add", { words: "Inventory", href: "/inventory" });
  await expectBack(page, `/add?place=${shelf.code}`, {
    words: shelf.name,
    href: `/places/${shelf.code}`,
  });
  // Print in browser: the page it was opened from, else the page of what it prints, else Labels.
  await expectBack(page, `/labels/print?item=${item.code}&copies=1`, {
    words: itemWords,
    href: `/i/${item.code}`,
  });
  await expectBack(
    page,
    `/labels/print?item=${item.code}&copies=1&from=${encodeURIComponent("/scan")}`,
    { words: "Scan", href: "/scan" },
  );
  await expectBack(page, `/labels/print?place=${shelf.code}&copies=1`, {
    words: shelf.name,
    href: `/places/${shelf.code}`,
  });
  // Stock checks: the stock-check pages go back to the list of checks.
  await expectBack(page, "/check/start?place=NOPLACE9", {
    words: "Stock checks",
    href: "/check",
  });
  const check = await app.api.post<{ id: string }>("/api/v1/stock-checks", {
    scopeLocationId: shelf.id,
  });
  await expectBack(page, `/check/${check.id}/review`, {
    words: "Counting",
    name: "Back to counting",
    href: `/check/${check.id}`,
  });
  await app.api.post(`/api/v1/stock-checks/${check.id}/abandon`, {});

  // The sidebar's own pages have none, and a settings page reached from a label sheet has one.
  for (const path of ["/labels", "/reorder", "/settings/printer"]) {
    await page.goto(path);
    await page.waitForFunction(() =>
      Object.keys(document).some((key) => key.startsWith("__reactContainer")),
    );
    await expect(
      page.locator("a[data-back]").filter({ visible: true }),
      `${path} has no desktop Back`,
    ).toHaveCount(0);
  }
  await expectBack(page, "/reorder?from=%2Fscan", {
    words: "Scan",
    href: "/scan",
  });
  await expectBack(
    page,
    `/settings/labels?from=${encodeURIComponent(`/places/${shelf.code}`)}`,
    { words: shelf.name, href: `/places/${shelf.code}` },
  );
  await page.goto("/settings/labels");
  await expect(
    page.locator("a[data-back]").filter({ visible: true }),
  ).toHaveCount(0);
});

test("31. the panel: another row replaces its entry, so choosing rows never stacks history", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const { id, names } = await manyParts(app.api, 34);
  await app.visit(`/inventory?q=${id}`);
  const rowLink = (name: string) =>
    page.getByRole("link", { name: new RegExp(name) }).first();

  // Row A pushes the panel's entry; row B replaces it: the length does not grow.
  await rowLink(names[0] as string).click();
  await expect(page).toHaveURL(/item=/);
  const withA = await historyOf(page);
  await rowLink(names[1] as string).click();
  await expect(
    page.getByRole("complementary", { name: names[1] }),
  ).toBeVisible();
  const withB = await historyOf(page);
  expect(withB.length, "row B replaced row A's entry").toBe(withA.length);
  expect(withB.index).toBe(withA.index);
});

test("31 (close). Close details returns to the list as it was, and the browser's back goes to the page before it", async ({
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
  await expect(page).toHaveURL(/item=/);
  await page
    .getByRole("link", { name: new RegExp(names[1] as string) })
    .first()
    .click();
  await expect(
    page.getByRole("complementary", { name: names[1] }),
  ).toBeVisible();
  const before = await historyOf(page);
  await (await hydratedClose(page, `/inventory?q=${id}`)).click();
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  await expect(page.getByRole("complementary")).toHaveCount(0);
  const after = await historyOf(page);
  expect(after.length, "Close details went back: no entry added").toBe(
    before.length,
  );
  expect(after.index).toBe((before.index as number) - 1);
  await browserBackTo(page, /\/more$/);
});

test("31 (more). row A, Load more, Close details: the entry is replaced, no panel, the pages kept", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const { id, names } = await manyParts(app.api, 34);
  await app.visit(`/inventory?q=${id}`);
  await page
    .getByRole("link", { name: new RegExp(names[0] as string) })
    .first()
    .click();
  await expect(page).toHaveURL(/item=/);
  await page.getByRole("link", { name: "Load more" }).click();
  await expect(page).toHaveURL(/pages=2/);
  await expect(page).toHaveURL(/item=/);
  const before = await historyOf(page);
  await (await hydratedClose(page, `/inventory?q=${id}&pages=2`)).click();
  await expect(page).toHaveURL(`/inventory?q=${id}&pages=2`);
  await expect(page.getByRole("complementary")).toHaveCount(0);
  const after = await historyOf(page);
  expect(after.length, "replaced, not pushed").toBe(before.length);
  expect(after.index).toBe(before.index);
});

test("31b. a panel opened cold and scrolled: Close details, pressed where it is, keeps the list there", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const { id, names, codes } = await manyParts(app.api, 34);
  const cold = await page.context().newPage();
  await cold.goto(`/inventory?q=${id}&pages=2&item=${codes[0]}`);
  await expect(
    cold.getByRole("complementary", { name: names[0] }),
  ).toBeVisible();
  await cold.evaluate(() => window.scrollTo(0, 600));
  await expect
    .poll(() => cold.evaluate(() => Math.round(window.scrollY)))
    .toBeGreaterThan(500);
  const before = await historyOf(cold);
  const at = await cold.evaluate(() => Math.round(window.scrollY));
  // Not Playwright's click(): it would scroll the out-of-view X into view first.
  await (await hydratedClose(cold, `/inventory?q=${id}&pages=2`)).evaluate(
    (link) => (link as HTMLElement).click(),
  );
  await expect(cold).toHaveURL(`/inventory?q=${id}&pages=2`);
  await expect(cold.getByRole("complementary")).toHaveCount(0);
  const after = await historyOf(cold);
  expect(after.length).toBe(before.length);
  expect(after.index).toBe(before.index);
  expect(await cold.evaluate(() => Math.round(window.scrollY))).toBeGreaterThan(
    at - 100,
  );
  await cold.close();
});

test("32. the panel's Open the item page, then the item's Back (Inventory) goes back to the panel open on that item", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const { id, names, codes } = await manyParts(app.api, 3);
  await app.visit(`/inventory?q=${id}`);
  await page
    .getByRole("link", { name: new RegExp(names[0] as string) })
    .first()
    .click();
  const panel = `/inventory?q=${id}&item=${codes[0]}`;
  await expect(page).toHaveURL(panel);
  await page.getByRole("link", { name: "Open the item page" }).click();
  await expect(page).toHaveURL(new RegExp(`/i/${codes[0]}\\?from=`));
  const back = page
    .getByRole("link", { name: "Back to Inventory" })
    .filter({ visible: true });
  await expect(back).toHaveText("Inventory");
  await expect(back).toHaveAttribute("href", panel);
  await backAndCheck(page, { href: panel, lands: panel });
  await expect(
    page.getByRole("complementary", { name: names[0] }),
  ).toBeVisible();
});

/**
 * Where the page's first row and the Back stand against the sticky top bar:
 * the window's scroll, the bottom of the bar, and the top of the first visible
 * Back and of the title.
 */
function againstTopBar(page: Page) {
  return page.evaluate(() => {
    let bar: Element | null = document.querySelector("search");
    while (bar && getComputedStyle(bar).position !== "sticky") {
      bar = bar.parentElement;
    }
    const top = (selector: string) =>
      [...document.querySelectorAll(selector)]
        .find((el) => el.getClientRects().length > 0)
        ?.getBoundingClientRect().top ?? null;
    return {
      scrollY: Math.round(window.scrollY),
      height: document.documentElement.scrollHeight,
      barBottom: bar ? Math.round(bar.getBoundingClientRect().bottom) : null,
      back: top("a[data-back]"),
      title: top("h1"),
      loading: document.querySelectorAll("[data-skeleton]").length,
    };
  });
}

test("32c. a page the panel's Open the item page pushes starts at the top even where its loading page is only a little taller than the window: the Back is not under the top bar", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  await installFlightHold(page);
  const { id, names, codes } = await manyParts(app.api, 40);
  let next = 0;

  // The list scrolled a long way, a row chosen, then a real click on the
  // panel's link with the page's answer held at its loading page.
  async function openHeld(): Promise<ReturnType<typeof againstTopBar>> {
    const at = next % names.length;
    next += 1;
    await app.visit(`/inventory?q=${id}`);
    const row = page
      .getByRole("link", { name: new RegExp(names[at] as string) })
      .first();
    await expect(row).toBeAttached();
    await expect
      .poll(async () => {
        await page.evaluate(() => window.scrollTo(0, 900));
        return page.evaluate(() => Math.round(window.scrollY));
      })
      .toBeGreaterThan(800);
    await row.click();
    await expect(page).toHaveURL(new RegExp(`item=${codes[at]}`));
    const open = page.getByRole("link", { name: "Open the item page" });
    await expect(open).toBeVisible();
    // The answer up to the item's name is the loading page; the rest waits.
    await holdNext(page, {
      request: "navigation",
      url: "/i/",
      cuts: [{ pattern: JSON.stringify(names[at]), at: "start" }],
    });
    await open.click();
    await waitUntilHeld(page);
    await expect(page).toHaveURL(new RegExp(`/i/${codes[at]}`));
    await expect
      .poll(() =>
        page.evaluate(
          () => document.querySelectorAll("[data-skeleton]").length,
        ),
      )
      .toBeGreaterThan(0);
    return againstTopBar(page);
  }

  // How tall the loading page is: a window much shorter than it shows all of it.
  await page.setViewportSize({ width: 1440, height: 500 });
  const probe = await openHeld();
  await releaseAll(page);
  expect(
    probe.height,
    "the loading page is taller than the probe window",
  ).toBeGreaterThan(500);

  // A window 38 px shorter than the loading page: the browser leaves the page
  // 38 px down when it replaces the long list with it.
  await page.setViewportSize({ width: 1440, height: probe.height - 38 });
  for (let round = 0; round < 3; round += 1) {
    const loading = await openHeld();
    expect(loading.scrollY, "the loading page starts at the top").toBe(0);
    expect(loading.back, "its Back is below the bar").toBeGreaterThanOrEqual(
      loading.barBottom ?? 0,
    );
    await releaseAll(page);
    await expect.poll(async () => (await againstTopBar(page)).loading).toBe(0);
    const arrived = await againstTopBar(page);
    expect(arrived.scrollY, "the page starts at the top").toBe(0);
    expect(arrived.back, "its Back is below the bar").toBeGreaterThanOrEqual(
      arrived.barBottom ?? 0,
    );
    expect(arrived.title).toBeGreaterThan(arrived.back ?? 0);
  }
});

test("32b. Edit from the item page that the panel's Open the item page led to: its Back is the item, and Cancel and Save go back to the item page, not to the panel", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const { id, names, codes } = await manyParts(app.api, 2);
  const name = names[0] as string;
  const code = codes[0] as string;
  await app.visit(`/inventory?q=${id}`);
  await page
    .getByRole("link", { name: new RegExp(name) })
    .first()
    .click();
  const panel = `/inventory?q=${id}&item=${code}`;
  await expect(page).toHaveURL(panel);
  await page.getByRole("link", { name: "Open the item page" }).click();
  await expect(page).toHaveURL(new RegExp(`/i/${code}\\?from=`));
  const itemEntry = await historyOf(page);

  const openEdit = async () => {
    // A press within half a second of a Back that went back is swallowed on purpose: press again, as a person would.
    const more = page
      .getByRole("button", { name: "More actions" })
      .filter({ visible: true })
      .first();
    await pressUntil(
      page,
      () => more.click({ timeout: 2000 }),
      () => expect(page.getByRole("dialog")).toBeVisible({ timeout: 1500 }),
    );
    await page
      .getByRole("dialog")
      .getByRole("link", { name: "Edit", exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/i/${code}/edit`));
    await page.waitForFunction(() => {
      const form = document.querySelector("form");
      return (
        form !== null &&
        Object.keys(form).some((key) => key.startsWith("__reactProps"))
      );
    });
  };
  const cancel = page
    .getByRole("link", { name: "Cancel", exact: true })
    .filter({ visible: true });

  // Cancel: Edit's Back names the item (the page the visitor came from), and Cancel goes back to it.
  await openEdit();
  await expect(
    page.locator("a[data-back]").filter({ visible: true }),
  ).toHaveAttribute("href", `/i/${code}`);
  const edit = await historyOf(page);
  await pressUntil(
    page,
    () => cancel.click({ timeout: 2000 }),
    () => expect(page).toHaveURL(itemEntry.url, { timeout: 1500 }),
  );
  const cancelled = await historyOf(page);
  expect(cancelled.length, "Cancel went back: no entry was added").toBe(
    edit.length,
  );
  expect(cancelled.index, "one entry back, the item page").toBe(
    (edit.index as number) - 1,
  );

  // Save: the item page shows the new name, one entry back again, and the browser's back then goes to the panel.
  await openEdit();
  const form = await historyOf(page);
  const renamed = `${name} saved`;
  await page
    .getByLabel("Name", { exact: true })
    .locator("visible=true")
    .fill(renamed);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(itemEntry.url);
  await expect(
    page
      .getByRole("heading", { name: renamed, level: 1 })
      .filter({ visible: true }),
  ).toBeVisible();
  const saved = await historyOf(page);
  expect(saved.length, "Save went back: no entry was added").toBe(form.length);
  expect(saved.index, "one entry back, the item page").toBe(
    (form.index as number) - 1,
  );
  await browserBackTo(page, panel);
});

test("33. at 1280 px, where the panel overlays the list, Escape closes it as Close details does", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  await page.setViewportSize({ width: 1280, height: 900 });
  const { id, names } = await manyParts(app.api, 3);
  await app.visit(`/inventory?q=${id}`);
  await page
    .getByRole("link", { name: new RegExp(names[0] as string) })
    .first()
    .click();
  await expect(page).toHaveURL(/item=/);
  await expect(
    page.getByRole("complementary", { name: names[0] }),
  ).toBeVisible();
  await hydratedClose(page, `/inventory?q=${id}`);
  const before = await historyOf(page);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  await expect(page.getByRole("complementary")).toHaveCount(0);
  const after = await historyOf(page);
  expect(after.length).toBe(before.length);
  expect(after.index).toBe((before.index as number) - 1);
});

/** Deletes the open item page's item from More actions, as a person does (the sheet asks first). */
async function deleteFromMenu(page: Page, name: string) {
  const more = page
    .getByRole("button", { name: "More actions" })
    .filter({ visible: true });
  await expect
    .poll(() =>
      more.evaluate((element) =>
        Object.keys(element).some((key) => key.startsWith("__reactProps")),
      ),
    )
    .toBe(true);
  await more.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(
    sheet.getByRole("heading", { name: `Delete ${name}?` }),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Delete", exact: true }).click();
}

/** Two items with no stock history (so either can be deleted) that the search `id` finds. */
async function twoDeletable(app: { api: Parameters<typeof createItem>[0] }) {
  const id = tag();
  const gone = `Delete panel ${id}`;
  const kept = `Keep panel ${id}`;
  const made = await createItem(app.api, { name: gone, spec: "M3" });
  await createItem(app.api, { name: kept, spec: "M3" });
  return { id, gone, kept, code: made.code };
}

test("34. Delete from the item page opened from the docked panel: the list is left as it stands with the panel closed, the entry that showed the panel is not left behind, the item is not in the list, and the browser's back goes to the page before the list", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const { id, gone, kept, code } = await twoDeletable(app);
  const list = `/inventory?q=${id}`;
  await app.visit(list);
  await page
    .getByRole("link", { name: new RegExp(gone) })
    .first()
    .click();
  const panel = `${list}&item=${code}`;
  await expect(page).toHaveURL(panel);
  await page.getByRole("link", { name: "Open the item page" }).click();
  await expect(page).toHaveURL(new RegExp(`/i/${code}\\?from=`));
  await expect(
    page
      .getByRole("heading", { name: gone, level: 1 })
      .filter({ visible: true }),
  ).toBeVisible();
  const before = await historyOf(page);

  await deleteFromMenu(page, gone);
  await expect(page).toHaveURL(list);
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  const after = await historyOf(page);
  expect(after.length, "Delete went back: no entry was added").toBe(
    before.length,
  );
  expect(
    after.index,
    "over the panel's entry, to the list as it stood before the panel opened",
  ).toBe((before.index as number) - 2);
  await expect(
    page.getByRole("link", { name: new RegExp(kept) }).first(),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(gone) })).toHaveCount(
    0,
  );
  await browserBackTo(page, /\/more$/);
});

test("35. Delete from the item page of a panel opened cold: the panel's entry is replaced by the closed list, so no entry shows a deleted item", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const { id, gone, kept, code } = await twoDeletable(app);
  const list = `/inventory?q=${id}`;
  const cold = await page.context().newPage();
  await cold.goto(`${list}&item=${code}`);
  await expect(cold.getByRole("complementary", { name: gone })).toBeVisible();
  await cold.getByRole("link", { name: "Open the item page" }).click();
  await expect(cold).toHaveURL(new RegExp(`/i/${code}\\?from=`));
  await expect(
    cold
      .getByRole("heading", { name: gone, level: 1 })
      .filter({ visible: true }),
  ).toBeVisible();

  await deleteFromMenu(cold, gone);
  await expect(cold).toHaveURL(list);
  await expect(cold.getByRole("complementary")).toHaveCount(0);
  await expect(
    cold.getByRole("link", { name: new RegExp(kept) }).first(),
  ).toBeVisible();
  await expect(cold.getByRole("link", { name: new RegExp(gone) })).toHaveCount(
    0,
  );
  const { urls, index } = await entriesOf(cold);
  // The deleted page may be ahead of the visitor (the browser's forward); never at or behind them.
  expect(
    urls.slice(0, index + 1).filter((url) => url.includes(code)),
    "no entry at or behind the visitor shows the deleted item",
  ).toEqual([]);
  await cold.close();
});
