import type { Page } from "@playwright/test";
import {
  type BoxMade,
  cell,
  createBox,
  createItem,
  createPlace,
  tag,
} from "./support/data";
import type { App } from "./support/test";
import { expect, test } from "./support/test";

/**
 * Flow 71: Inventory by category on a phone (design-spec amendment "Categories
 * and tables of variants").
 *
 * - bag-named screws group into one table with nothing typed; a cell is one
 *   link with its spoken name; a dot says it is hidden by the search;
 * - a typed category shows whole tables with dashes, and a variant under
 *   another category is a dot, not a dash;
 * - a cell opens the item and Back returns to the category;
 * - the first table row is in the first screen, and at 320 px every target is
 *   44 px and the page does not scroll sideways;
 * - an item Bindex cannot read is under No category, and typing a category
 *   gives it a chip of its own;
 * - the search, the tabs, the size chips and Back keep the category.
 *
 * The specs share one database. Each finds its items by a tag (a search) or by
 * a typed category that is unique to it, and each uses lengths no other spec
 * uses, so a dash never turns into a dot because another spec holds the variant.
 */

type Screw = {
  head: "BHCS" | "SHCS" | "FHCS";
  length: number;
  quantity: number;
  where: string;
  minQty?: number;
  category?: string;
  /** The Size field when it is not just "M3×<length>". */
  spec?: string;
};

const group = (page: Page, name: string) => page.getByRole("group", { name });
const categoryRow = (page: Page) => group(page, "Category");
const chip = (page: Page, text: string) =>
  categoryRow(page).getByRole("link", { name: text });
const tableNamed = (page: Page, name: string) =>
  page.getByRole("table", { name });

async function makeScrews(
  app: App,
  box: BoxMade,
  tagId: string,
  screws: Screw[],
): Promise<void> {
  for (const s of screws) {
    await createItem(app.api, {
      name: `${s.head} Machine Screw`,
      spec: s.spec ?? `M3×${s.length}`,
      tags: [tagId],
      ...(s.category ? { category: s.category } : {}),
      ...(s.minQty ? { minQty: s.minQty } : {}),
      placement: { locationId: cell(box, s.where).id, quantity: s.quantity },
    });
  }
}

async function makeBox(app: App, id: string): Promise<BoxMade> {
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Shop ${id}`,
  });
  return createBox(app.api, {
    name: `Box ${id}`,
    rows: 4,
    cols: 6,
    parentId: room.id,
  });
}

/** The category's key, as the address writes it. */
const keyOf = (text: string) => text.toLowerCase().replace(/ /g, "-");

test("groups bag-named screws into one table with nothing typed", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id);
  await makeScrews(app, box, id, [
    { head: "BHCS", length: 6, quantity: 48, where: "A1" },
    { head: "BHCS", length: 8, quantity: 120, where: "B1" },
    { head: "SHCS", length: 8, quantity: 35, where: "A2" },
    { head: "SHCS", length: 12, quantity: 80, where: "C2" },
    { head: "FHCS", length: 6, quantity: 20, where: "A3" },
    { head: "FHCS", length: 12, quantity: 40, where: "B3", minQty: 50 },
  ]);
  await createItem(app.api, {
    name: "Hex Nut",
    spec: "M3",
    tags: [id],
    placement: { locationId: cell(box, "D1").id, quantity: 210 },
  });

  await app.visit(`/inventory?q=${id}`);
  const row = categoryRow(page);
  await expect(row.getByRole("link")).toHaveCount(3);
  await expect(
    row.getByRole("link", { name: "All categories" }),
  ).toHaveAttribute("aria-current", "true");
  await expect(chip(page, "Machine screws, 6 items")).toBeVisible();
  await expect(chip(page, "Nuts, 1 item")).toBeVisible();

  await chip(page, "Machine screws, 6 items").click();
  await expect(page).toHaveURL(new RegExp(`q=${id}&category=machine-screw$`));
  // The chosen chip is ink, never Index Blue.
  await expect(chip(page, "Machine screws, 6 items")).toHaveClass(/bg-inverse/);
  await expect(chip(page, "Machine screws, 6 items")).not.toHaveClass(
    /bg-accent/,
  );

  const table = tableNamed(page, `M3 machine screws · Box ${id}`);
  await expect(table).toBeVisible();
  for (const head of [
    "Button head (BHCS)",
    "Socket head (SHCS)",
    "Flat head (FHCS)",
  ]) {
    await expect(table.getByRole("columnheader", { name: head })).toBeVisible();
  }
  // Each item in a cell is one link with its spoken name.
  const low = table.getByRole("link", {
    name: `FHCS M3×12, 40 left, low, in Box ${id} / B3`,
  });
  await expect(low).toBeVisible();
  await expect(low).toHaveAttribute("href", /^\/i\/[A-Z0-9]{6}\?from=/);
  await expect(
    table.getByRole("link", {
      name: `BHCS M3×8, 120, in Box ${id} / B1`,
    }),
  ).toBeVisible();
  // The search hides the rest of the crossings: a dot, named, not a link.
  const dot = table.getByRole("img", {
    name: "SHCS M3×6, not in these results",
  });
  await expect(dot).toBeVisible();
  await expect(dot).toHaveText("·");
  await expect(dot).toHaveJSProperty("tagName", "SPAN");
  await expect(page.getByText(`Only items that match “${id}”.`)).toBeVisible();
  await expect(
    page.getByText("· means none among these results."),
  ).toBeVisible();
  // The legend's dot is the cell's dot (type-dot, 36 px bold) and does not
  // make its line taller than a line of small text.
  const legendDot = page.locator("p > span.type-dot");
  await expect(legendDot).toHaveText("·");
  await expect(legendDot).toHaveCSS("font-size", "36px");
  await expect(legendDot).toHaveCSS("font-weight", "700");
  await expect(dot).toHaveCSS("font-size", "36px");
  await expect(dot).toHaveCSS("font-weight", "700");
  const legendBox = await legendDot.locator("..").boundingBox();
  expect(legendBox?.height).toBeLessThanOrEqual(24);
  await expect(
    page.getByRole("link", { name: "Show the whole category" }),
  ).toBeVisible();
  // The count line is the last line of the view on a phone.
  await expect(
    page
      .getByText("6 items in Machine screws, grouped by their names and sizes.")
      .filter({ visible: true }),
  ).toBeVisible();
  // The low item shows its glyph in the cell.
  await expect(low.getByRole("img", { name: "Low stock" })).toBeVisible();
});

test("a size with a standard or a grade after it fills its cell, with no dash beside it", async ({
  app,
  page,
}) => {
  const id = tag();
  const category = `Cat71s ${id}`;
  await app.signIn("/inventory");
  const box = await makeBox(app, id);
  const screw = (
    head: Screw["head"],
    length: number,
    where: string,
    spec?: string,
  ): Screw => ({ head, length, where, quantity: 10, category, spec });
  await makeScrews(app, box, id, [
    screw("BHCS", 26, "A1"),
    screw("SHCS", 26, "A2", "M3×26 DIN912"),
    screw("BHCS", 28, "B1", "M3×28 A2"),
    screw("SHCS", 28, "B2", "M3x28 ISO 4762 A4"),
  ]);
  await app.visit(`/inventory?category=${keyOf(category)}`);
  const table = tableNamed(page, `M3 machine screws · Box ${id}`);
  await expect(table).toBeVisible();
  for (const [name, where] of [
    ["BHCS M3×26", "A1"],
    ["SHCS M3×26", "A2"],
    ["BHCS M3×28", "B1"],
    ["SHCS M3×28", "B2"],
  ]) {
    await expect(
      table.getByRole("link", { name: `${name}, 10, in Box ${id} / ${where}` }),
    ).toBeVisible();
  }
  await expect(table.getByRole("img", { name: /^No / })).toHaveCount(0);
  await expect(page.getByText("– means none in this table.")).toHaveCount(0);
  // Every screw is in the table: nothing is listed under "Also in".
  await expect(page.getByText(`Also in ${category}`)).toHaveCount(0);
});

test("a typed category shows whole tables with dashes", async ({
  app,
  page,
}) => {
  const id = tag();
  const category = `Cat71 ${id}`;
  await app.signIn("/inventory");
  const box = await makeBox(app, id);
  await makeScrews(
    app,
    box,
    id,
    (
      [
        ["BHCS", 14, "A1"],
        ["BHCS", 18, "B1"],
        ["SHCS", 18, "A2"],
        ["SHCS", 22, "C2"],
        ["FHCS", 14, "A3"],
        ["FHCS", 22, "B3"],
      ] as const
    ).map(([head, length, where]) => ({
      head,
      length,
      where,
      quantity: 10,
      category,
    })),
  );

  await app.visit(`/inventory?category=${keyOf(category)}`);
  const table = tableNamed(page, `M3 machine screws · Box ${id}`);
  await expect(table).toBeVisible();
  await expect(chip(page, `${category}, 6 items`)).toHaveAttribute(
    "aria-current",
    "true",
  );
  // A dash says nothing anywhere reads as that variant. It is not a link.
  const dash = table.getByRole("img", { name: "No SHCS M3×14 in this table" });
  await expect(dash).toBeVisible();
  await expect(dash).toHaveText("–");
  await expect(dash).toHaveJSProperty("tagName", "SPAN");
  await expect(table.getByRole("link", { name: /^No / })).toHaveCount(0);
  await expect(page.getByText("– means none in this table.")).toBeVisible();
  await expect(page.getByText("· means none among these results.")).toHaveCount(
    0,
  );
  await expect(
    page
      .getByText(`6 items in ${category}, typed on each item.`)
      .filter({ visible: true }),
  ).toBeVisible();
  // Not narrowed: there is no "Only items that" line.
  await expect(page.getByText(/^Only items that/)).toHaveCount(0);
  // The heading is for a screen reader on a phone: it is there but not drawn.
  const heading = page.getByRole("heading", { name: category, level: 2 });
  await expect(heading).toHaveCount(1);
  const drawn = await heading.evaluate((el) => {
    const b = el.getBoundingClientRect();
    return { width: b.width, height: b.height };
  });
  expect(drawn.width).toBeLessThanOrEqual(1);
  expect(drawn.height).toBeLessThanOrEqual(1);
});

test("a variant under another category is a dot, not a dash", async ({
  app,
  page,
}) => {
  const id = tag();
  const category = `Cat71 ${id}`;
  await app.signIn("/inventory");
  const box = await makeBox(app, id);
  await makeScrews(app, box, id, [
    { head: "BHCS", length: 30, quantity: 9, where: "A1", category },
    { head: "SHCS", length: 35, quantity: 9, where: "B1", category },
    // The same variant as the dash would be, but under another typed category.
    {
      head: "SHCS",
      length: 30,
      quantity: 4,
      where: "C1",
      category: `Other71 ${id}`,
    },
  ]);
  await app.visit(`/inventory?category=${keyOf(category)}`);
  const table = tableNamed(page, `M3 machine screws · Box ${id}`);
  await expect(table).toBeVisible();
  const dot = table.getByRole("img", {
    name: "SHCS M3×30, you have it under another category",
  });
  await expect(dot).toBeVisible();
  await expect(dot).toHaveText("·");
  await expect(dot).toHaveJSProperty("tagName", "SPAN");
  await expect(
    page.getByText("· means you have it, under another category."),
  ).toBeVisible();
  // The crossing nobody has stays a dash.
  await expect(
    table.getByRole("img", { name: "No BHCS M3×35 in this table" }),
  ).toBeVisible();
});

test("a cell opens the item and Back returns to the category", async ({
  app,
  page,
}) => {
  const id = tag();
  const category = `Cat71 ${id}`;
  await app.signIn("/inventory");
  const box = await makeBox(app, id);
  await makeScrews(app, box, id, [
    { head: "BHCS", length: 40, quantity: 9, where: "A1", category },
    { head: "SHCS", length: 45, quantity: 7, where: "B1", category },
  ]);
  const address = `/inventory?category=${keyOf(category)}`;
  await app.visit(address);
  const table = tableNamed(page, `M3 machine screws · Box ${id}`);
  await table
    .getByRole("link", { name: `SHCS M3×45, 7, in Box ${id} / B1` })
    .click();
  await expect(page).toHaveURL(/\/i\/[A-Z0-9]{6}\?from=/);
  await expect(
    page.getByRole("heading", { name: "SHCS Machine Screw" }),
  ).toBeVisible();
  // A typed category is a chip as it always was: no "read from" words.
  await expect(page.getByText("read from its name and size")).toHaveCount(0);
  const back = page.getByRole("link", { name: "Back" });
  await expect(back).toHaveAttribute("href", address);
  await back.click();
  await expect(page).toHaveURL(new RegExp(`category=${keyOf(category)}$`));
  await expect(tableNamed(page, `M3 machine screws · Box ${id}`)).toBeVisible();
});

test("an item read from its name says so on its page", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id);
  const item = await createItem(app.api, {
    name: "BHCS Machine Screw",
    spec: "M3×50",
    tags: [id],
    placement: { locationId: cell(box, "A1").id, quantity: 3 },
  });
  await app.visit(`/i/${item.code}`);
  await expect(page.getByText("Machine screws", { exact: true })).toBeVisible();
  await expect(page.getByText("read from its name and size")).toBeVisible();
  // Typing a category replaces the reading, and the words go.
  await app.api.patch(`/api/v1/items/${item.id}`, { category: `Own ${id}` });
  await app.visit(`/i/${item.code}`);
  await expect(page.getByText(`Own ${id}`, { exact: true })).toBeVisible();
  await expect(page.getByText("read from its name and size")).toHaveCount(0);
  // Clearing it brings the reading back.
  await app.api.patch(`/api/v1/items/${item.id}`, { category: "" });
  await app.visit(`/i/${item.code}`);
  await expect(page.getByText("read from its name and size")).toBeVisible();
});

test("the five tabs and the size row are as before, and the first table row is in the first screen", async ({
  app,
  page,
}) => {
  const id = tag();
  const category = `Cat71 ${id}`;
  await app.signIn("/inventory");
  const box = await makeBox(app, id);
  await makeScrews(app, box, id, [
    { head: "BHCS", length: 52, quantity: 9, where: "A1", category },
    { head: "SHCS", length: 55, quantity: 7, where: "B1", category },
  ]);
  await app.visit(`/inventory?category=${keyOf(category)}`);
  const tabs = group(page, "Filter inventory").getByRole("link");
  await expect(tabs).toHaveCount(5);
  const tops = await tabs.evaluateAll((els) =>
    els.map((el) => Math.round(el.getBoundingClientRect().top)),
  );
  expect(new Set(tops).size, "the five tabs sit on one line").toBe(1);
  await expect(group(page, "Size")).toBeVisible();
  await expect(
    group(page, "Size").getByRole("link", { name: "All sizes" }),
  ).toBeVisible();

  // The Category row sits right under the tabs, and the Size row right under it.
  const boxes = await page.evaluate(() => {
    const top = (name: string) =>
      [...document.querySelectorAll("fieldset")]
        .find((f) => f.querySelector("legend")?.textContent === name)
        ?.getBoundingClientRect();
    const tabsBox = top("Filter inventory");
    const categoryBox = top("Category");
    const sizeBox = top("Size");
    return {
      tabsBottom: tabsBox?.bottom ?? 0,
      categoryTop: categoryBox?.top ?? 0,
      categoryBottom: categoryBox?.bottom ?? 0,
      sizeTop: sizeBox?.top ?? 0,
    };
  });
  expect(boxes.categoryTop - boxes.tabsBottom).toBeCloseTo(8, 0);
  expect(boxes.sizeTop - boxes.categoryBottom).toBeCloseTo(0, 0);

  // The first data row is in the first screen: 646 px is 844 less the 47 px
  // status inset, 99 px for the tab bar and 52 px for one row. These are the
  // insets of an iPhone 14, which Playwright does not apply.
  const firstRow = tableNamed(page, `M3 machine screws · Box ${id}`)
    .getByRole("row")
    .nth(1);
  await expect(firstRow).toBeVisible();
  const rowTop = await firstRow.evaluate(
    (el) => el.getBoundingClientRect().top,
  );
  expect(rowTop, "the first data row's top").toBeLessThanOrEqual(646);
});

test("at 320 px every target is 44 px, a wide table scrolls inside its card and the page does not scroll sideways", async ({
  app,
  page,
}) => {
  const id = tag();
  const category = `Cat71 ${id}`;
  await app.signIn("/inventory");
  const box = await makeBox(app, id);
  const styles = ["Hex", "Nyloc", "Square", "Flange", "Thin", "Wing"];
  for (const [n, style] of styles.entries()) {
    await createItem(app.api, {
      name: `${style} Nut`,
      spec: "M3",
      tags: [id],
      category,
      placement: {
        locationId: cell(box, `${"ABCDEF"[n]}1`).id,
        quantity: 20 + n,
      },
    });
  }
  await page.setViewportSize({ width: 320, height: 700 });
  await app.visit(`/inventory?category=${keyOf(category)}`);
  const table = tableNamed(page, `Nuts · Box ${id}`);
  await expect(table).toBeVisible();
  await expect(table.getByRole("columnheader")).toHaveCount(styles.length);
  // The Square column's head has a picture now that a square nut is drawn.
  await expect(
    table.getByRole("columnheader").nth(2).locator("img[data-part-picture]"),
  ).toHaveCount(1);
  // The Nyloc column's head has a picture now that a nylon-insert nut is drawn.
  await expect(
    table.getByRole("columnheader").nth(1).locator("img[data-part-picture]"),
  ).toHaveCount(1);
  await expect(
    page.getByText("Swipe sideways for more columns."),
  ).toBeVisible();

  const card = await table.evaluate((el) => {
    const wrapper = el.parentElement as HTMLElement;
    return {
      scroll: wrapper.scrollWidth,
      client: wrapper.clientWidth,
      overflowX: getComputedStyle(wrapper).overflowX,
      page: document.documentElement.scrollWidth,
      window: document.documentElement.clientWidth,
    };
  });
  expect(card.overflowX).toBe("auto");
  expect(card.scroll, "the card holds more than it shows").toBeGreaterThan(
    card.client,
  );
  expect(card.page, "the page does not scroll sideways").toBeLessThanOrEqual(
    card.window,
  );
  // The row head stays in view when the card is scrolled.
  const head = table.getByRole("rowheader").first();
  const before = await head.evaluate((el) => el.getBoundingClientRect().left);
  await table.evaluate((el) => {
    (el.parentElement as HTMLElement).scrollLeft = 10_000;
  });
  const after = await head.evaluate((el) => el.getBoundingClientRect().left);
  expect(Math.abs(after - before)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => window.scrollX)).toBe(0);

  const targets = await page.locator("main a, fieldset a").evaluateAll((els) =>
    els
      .filter((el) => (el as HTMLElement).offsetParent !== null)
      .map((el) => {
        const b = el.getBoundingClientRect();
        return {
          name: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "",
          width: b.width,
          height: b.height,
          inFieldset: el.closest("fieldset") !== null,
          cut: el.scrollWidth - el.clientWidth,
        };
      }),
  );
  expect(targets.length).toBeGreaterThan(10);
  for (const t of targets) {
    expect(t.height, `"${t.name}" height`).toBeGreaterThanOrEqual(44);
    expect(t.width, `"${t.name}" width`).toBeGreaterThanOrEqual(44);
    if (t.inFieldset)
      expect(t.cut, `"${t.name}" is cut`).toBeLessThanOrEqual(0);
  }
  await app.check();
});

test("an unread item is under No category, and typing a category makes its own chip", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id);
  // One part Bindex reads (so the Category row shows) and one it cannot.
  await makeScrews(app, box, id, [
    { head: "BHCS", length: 60, quantity: 5, where: "A1" },
  ]);
  const glue = await createItem(app.api, {
    name: "Glue stick",
    tags: [id],
    placement: { locationId: cell(box, "B1").id, quantity: 4 },
  });

  await app.visit(`/inventory?q=${id}`);
  await expect(chip(page, "Machine screws, 1 item")).toBeVisible();
  await expect(chip(page, "No category, 1 item")).toBeVisible();
  // "No category" is the last chip.
  const names = await categoryRow(page)
    .getByRole("link")
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
  expect(names.at(-1)).toBe("No category, 1 item");

  await chip(page, "No category, 1 item").click();
  await expect(page).toHaveURL(new RegExp(`q=${id}&category=_none$`));
  await expect(
    page.getByText("Glue stick", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page
      .getByText(
        "1 item with no category. Bindex cannot group these by their names. Type a category on an item to group it.",
      )
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);

  // Typing a category on it gives that category a chip after the built-in ones.
  await app.api.patch(`/api/v1/items/${glue.id}`, {
    category: `Adhesives ${id}`,
  });
  await app.visit(`/inventory?q=${id}`);
  await expect(chip(page, `Adhesives ${id}, 1 item`)).toBeVisible();
  await expect(chip(page, "Machine screws, 1 item")).toBeVisible();
  // Nothing is left without a category, so that chip is gone.
  await expect(chip(page, "No category, 1 item")).toHaveCount(0);
  const order = await categoryRow(page)
    .getByRole("link")
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
  expect(order.slice(-2)).toEqual([
    "Machine screws, 1 item",
    `Adhesives ${id}, 1 item`,
  ]);
  // Clearing the typed category brings back what it was.
  await app.api.patch(`/api/v1/items/${glue.id}`, { category: "" });
  await app.visit(`/inventory?q=${id}`);
  await expect(chip(page, "No category, 1 item")).toBeVisible();
});

test("the search, the tabs, the size chips and Back keep the category", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id);
  await makeScrews(app, box, id, [
    { head: "BHCS", length: 70, quantity: 3, where: "A1", minQty: 10 },
    { head: "SHCS", length: 75, quantity: 30, where: "B1" },
  ]);
  await app.visit(`/inventory?q=${id}&category=machine-screw`);
  const tabs = group(page, "Filter inventory");
  await expect(tabs.getByRole("link", { name: "Low 1" })).toBeVisible();

  // A tab keeps the category, and the line says what narrows the view.
  await tabs.getByRole("link", { name: "Low 1" }).click();
  await expect(page).toHaveURL(
    new RegExp(`q=${id}&filter=low&category=machine-screw$`),
  );
  await expect(
    page.getByText(`Only low items that match “${id}”.`),
  ).toBeVisible();
  await expect(chip(page, "Machine screws, 1 item")).toHaveAttribute(
    "aria-current",
    "true",
  );

  // A size chip keeps it too.
  await group(page, "Size")
    .getByRole("link", { name: /^M3, \d+ items?$/ })
    .click();
  await expect(page).toHaveURL(/filter=low&category=machine-screw&size=M3$/);

  // Typing in the search keeps the tab, the category and the size.
  await page.getByRole("searchbox", { name: "Search inventory" }).fill(id);
  await expect(page).toHaveURL(
    new RegExp(`q=${id}&filter=low&category=machine-screw&size=M3$`),
  );

  // "Show the whole category" clears the search and the tab, keeps the rest.
  await page.getByRole("link", { name: "Show the whole category" }).click();
  await expect(page).toHaveURL(/\/inventory\?category=machine-screw&size=M3$/);

  // All categories clears only the category.
  await page.goto(`/inventory?q=${id}&filter=parts&category=machine-screw`);
  await categoryRow(page).getByRole("link", { name: "All categories" }).click();
  await expect(page).toHaveURL(new RegExp(`q=${id}&filter=parts$`));
});

test("the Low tab alone, with no search, makes the empty crossings dots", async ({
  app,
  page,
}) => {
  const id = tag();
  const category = `Cat71 ${id}`;
  await app.signIn("/inventory");
  const box = await makeBox(app, id);
  await makeScrews(app, box, id, [
    {
      head: "BHCS",
      length: 100,
      quantity: 3,
      where: "A1",
      minQty: 10,
      category,
    },
    {
      head: "SHCS",
      length: 105,
      quantity: 3,
      where: "B1",
      minQty: 10,
      category,
    },
    { head: "BHCS", length: 105, quantity: 30, where: "C1", category },
  ]);
  // No q: only the tab narrows. The two crossings the tab hides are dots that say so,
  // never "under another category" (nothing is in another category).
  await app.visit(`/inventory?filter=low&category=${keyOf(category)}`);
  const table = tableNamed(page, `M3 machine screws · Box ${id}`);
  await expect(table).toBeVisible();
  await expect(
    table.getByRole("img", { name: "BHCS M3×105, not in these results" }),
  ).toBeVisible();
  await expect(
    table.getByRole("img", { name: "SHCS M3×100, not in these results" }),
  ).toBeVisible();
  await expect(
    page.getByText("· means none among these results."),
  ).toBeVisible();
  await expect(
    page.getByText("· means you have it, under another category."),
  ).toHaveCount(0);
  // The Low count is the category's, and stays 2 on the tab.
  await expect(
    group(page, "Filter inventory").getByRole("link", { name: /^Low 2$/ }),
  ).toBeVisible();
});

test("the empty states name the category and give a way out", async ({
  app,
  page,
}) => {
  const id = tag();
  const category = `Cat71 ${id}`;
  await app.signIn("/inventory");
  const box = await makeBox(app, id);
  await makeScrews(app, box, id, [
    { head: "BHCS", length: 80, quantity: 3, where: "A1", category },
    { head: "SHCS", length: 85, quantity: 3, where: "B1", category },
  ]);
  const key = keyOf(category);

  await app.visit(`/inventory?category=${key}&size=M9`);
  await expect(page.getByText("Nothing here", { exact: true })).toBeVisible();
  await expect(
    page.getByText(`No M9 item in ${category} matches this filter.`),
  ).toBeVisible();
  await page.getByRole("link", { name: "Show all sizes" }).click();
  await expect(page).toHaveURL(new RegExp(`/inventory\\?category=${key}$`));
  await expect(tableNamed(page, `M3 machine screws · Box ${id}`)).toBeVisible();

  await app.visit(`/inventory?category=${key}&filter=out`);
  await expect(
    page.getByText(`No item in ${category} matches this filter.`),
  ).toBeVisible();
  await page.getByRole("link", { name: "Show everything" }).click();
  await expect(page).toHaveURL(new RegExp(`/inventory\\?category=${key}$`));

  // Nothing matches, yet the category is named as the owner typed it, never by its key.
  await app.visit(`/inventory?q=zzzzqqq&category=${key}`);
  await expect(
    page.getByText(`No results for “zzzzqqq” in ${category}`, { exact: true }),
  ).toBeVisible();
  await expect(chip(page, `${category}, 0 items`)).toBeVisible();
  await page.getByRole("link", { name: "Clear search" }).click();
  await expect(page).toHaveURL(new RegExp(`/inventory\\?category=${key}$`));

  await app.visit("/inventory?category=nothing-has-this-71");
  await expect(
    page.getByText("No item is in nothing-has-this-71 now."),
  ).toBeVisible();
  await page.getByRole("link", { name: "Show all categories" }).click();
  await expect(page).toHaveURL(/\/inventory$/);
});

test("items that are not in a table are listed under Also in, paged by 30 with Load more", async ({
  app,
  page,
}) => {
  test.setTimeout(180_000);
  const id = tag();
  const category = `Cat71 ${id}`;
  await app.signIn("/inventory");
  const box = await makeBox(app, id);
  await makeScrews(app, box, id, [
    { head: "BHCS", length: 90, quantity: 3, where: "A1", category },
    { head: "SHCS", length: 95, quantity: 3, where: "B1", category },
  ]);
  const total = 31;
  for (let n = 1; n <= total; n++) {
    await createItem(app.api, {
      name: `Spacer ${String(n).padStart(2, "0")}`,
      category,
      placement: { locationId: cell(box, "C1").id, quantity: 5 },
    });
  }
  await app.visit(`/inventory?category=${keyOf(category)}`);
  await expect(tableNamed(page, `M3 machine screws · Box ${id}`)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: `Also in ${category}`, level: 3 }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Not in a table: Bindex could not read their size or type, or there is only one of their kind.",
    ),
  ).toBeVisible();
  const list = page.getByRole("list", { name: `Also in ${category}` });
  await expect(list.getByRole("link")).toHaveCount(30);
  await expect(page.getByText(`Showing 30 of ${total}`)).toBeVisible();

  await page.getByRole("link", { name: "Load more" }).click();
  await expect(page).toHaveURL(/pages=2$/);
  await expect(list.getByRole("link")).toHaveCount(total);
  await expect(page.getByText(/^Showing /)).toHaveCount(0);
  await expect(
    page
      .getByText(`${total + 2} items in ${category}, typed on each item.`)
      .filter({ visible: true }),
  ).toBeVisible();
});
