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
 * Flow 72: Inventory by category on a desktop (1440 px, and 1024 px where it
 * says so).
 *
 * - a cell opens the item's page (not the detail panel) and Back returns to
 *   the category;
 * - the tables never make the page scroll sideways, with the panel docked or
 *   not;
 * - the Category row wraps instead of scrolling;
 * - the top bar's search keeps the category;
 * - the items that are not in a table are a table captioned "Also in <category>".
 *
 * Each spec has a typed category of its own (and lengths of its own), so the
 * counts do not depend on what other specs left in the shared database.
 */

const group = (page: Page, name: string) => page.getByRole("group", { name });
const keyOf = (text: string) => text.toLowerCase().replace(/ /g, "-");

async function setup(
  app: App,
  id: string,
  category: string,
  lengths: [number, number],
): Promise<{ box: BoxMade; codes: string[] }> {
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const box = await createBox(app.api, {
    name: `Box ${id}`,
    rows: 4,
    cols: 6,
    parentId: room.id,
  });
  const codes: string[] = [];
  for (const [n, head] of (["BHCS", "SHCS"] as const).entries()) {
    const made = await createItem(app.api, {
      name: `${head} Machine Screw`,
      spec: `M3×${lengths[n] as number}`,
      category,
      placement: {
        locationId: cell(box, n === 0 ? "A1" : "B1").id,
        quantity: 9,
      },
    });
    codes.push(made.code);
  }
  return { box, codes };
}

test("a cell opens the item page and Back returns to the category", async ({
  app,
  page,
}) => {
  const id = tag();
  const category = `Cat72 ${id}`;
  await app.signIn("/inventory");
  await setup(app, id, category, [100, 105]);
  const address = `/inventory?category=${keyOf(category)}`;
  await app.visit(address);

  const table = page.getByRole("table", {
    name: `M3 machine screws · Box ${id}`,
  });
  await expect(table).toBeVisible();
  // The title and the count line lead on a desktop, and the bottom copy is hidden.
  await expect(
    page.getByRole("heading", { name: category, level: 2 }),
  ).toBeVisible();
  await expect(
    page
      .getByText(`2 items in ${category}, typed on each item.`)
      .filter({ visible: true }),
  ).toHaveCount(1);
  // Count and place share a line with a gap between them: "9  A1".
  const link = table.getByRole("link", {
    name: `BHCS M3×100, 9, in Box ${id} / A1`,
  });
  await expect(link).toHaveText(/^9\s*A1$/);
  // Rows are 56 px tall and data columns at least 88 px wide.
  const size = await link.evaluate((el) => {
    const td = el.closest("td") as HTMLElement;
    const b = td.getBoundingClientRect();
    return { width: b.width, height: b.height };
  });
  expect(size.height).toBeGreaterThanOrEqual(56);
  expect(size.width).toBeGreaterThanOrEqual(88);

  await link.click();
  // It opens the item's page, not the detail panel.
  await expect(page).toHaveURL(/\/i\/[A-Z0-9]{6}\?from=/);
  await expect(
    page.getByRole("heading", { name: "BHCS Machine Screw" }).first(),
  ).toBeVisible();
  // The phone's Back link is not drawn from 1024 px, but it holds the address; the browser's Back returns there too.
  await expect(
    page.getByRole("link", { name: "Back", includeHidden: true }),
  ).toHaveAttribute("href", address);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`category=${keyOf(category)}$`));
  await expect(table).toBeVisible();
});

for (const width of [1440, 1024]) {
  test(`the tables never make the page scroll sideways, docked or not (${width} px)`, async ({
    app,
    page,
  }) => {
    const id = tag();
    const category = `Cat72 ${id}`;
    await app.signIn("/inventory");
    const { box, codes } = await setup(app, id, category, [110, 115]);
    // A wide table too: six nut styles.
    for (const [n, style] of [
      "Hex",
      "Nyloc",
      "Square",
      "Flange",
      "Thin",
      "Wing",
    ].entries()) {
      await createItem(app.api, {
        name: `${style} Nut`,
        spec: "M3",
        category,
        placement: {
          locationId: cell(box, `${"ABCDEF"[n]}2`).id,
          quantity: 4 + n,
        },
      });
    }
    await page.setViewportSize({ width, height: 900 });
    for (const path of [
      `/inventory?category=${keyOf(category)}`,
      `/inventory?category=${keyOf(category)}&item=${codes[0]}`,
    ]) {
      await app.visit(path);
      await expect(
        page.getByRole("table", { name: `M3 machine screws · Box ${id}` }),
      ).toBeVisible();
      const measure = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        window: document.documentElement.clientWidth,
      }));
      expect(measure.page, `the page at ${path}`).toBeLessThanOrEqual(
        measure.window,
      );
      // Each card holds its table: nothing sticks out of it, and the "Swipe" line is for a phone.
      const cards = await page.locator("table").evaluateAll((tables) =>
        tables
          .filter((t) => (t as HTMLElement).offsetParent !== null)
          .map((t) => {
            const wrapper = t.parentElement as HTMLElement;
            const right = wrapper.getBoundingClientRect().right;
            return {
              overflowX: getComputedStyle(wrapper).overflowX,
              cardRight: right,
              window: document.documentElement.clientWidth,
            };
          }),
      );
      for (const card of cards)
        expect(card.cardRight).toBeLessThanOrEqual(card.window);
      await expect(
        page.getByText("Swipe sideways for more columns."),
      ).toBeHidden();
    }
    // The wide table scrolls inside its own card when it must.
    const nuts = page.getByRole("table", { name: `Nuts · Box ${id}` });
    await expect(nuts).toBeVisible();
    await expect(nuts.getByRole("columnheader")).toHaveCount(6);
  });
}

test("the chip rows wrap", async ({ app, page }) => {
  test.setTimeout(180_000);
  const id = tag();
  await app.signIn("/inventory");
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  // Twelve typed categories with long names: more than a line of 1136 px holds.
  for (let n = 1; n <= 12; n++) {
    await createItem(app.api, {
      name: "Thing",
      tags: [id],
      category: `Workshop supplies number ${String(n).padStart(2, "0")} ${id}`,
      placement: { locationId: room.id, quantity: 2 },
    });
  }
  await app.visit(`/inventory?q=${id}`);
  const row = group(page, "Category");
  await expect(row.getByRole("link")).toHaveCount(13);
  const style = await row.evaluate((el) => ({
    wrap: getComputedStyle(el).flexWrap,
    overflow: getComputedStyle(el).overflowX,
    cut: el.scrollWidth - el.clientWidth,
    lines: new Set(
      [...el.querySelectorAll("a")].map((a) =>
        Math.round(a.getBoundingClientRect().top),
      ),
    ).size,
  }));
  expect(style).toMatchObject({ wrap: "wrap", overflow: "visible", cut: 0 });
  expect(style.lines).toBeGreaterThanOrEqual(2);
  // A label over 24 characters is cut in the string; its spoken name is whole.
  const first = row.getByRole("link", {
    name: new RegExp(`^Workshop supplies number 01 ${id}, 1 item$`),
  });
  await expect(first).toBeVisible();
  await expect(first).toContainText("…");
  const cut = await first.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(cut).toBeLessThanOrEqual(0);
});

test("the top bar's search keeps the category", async ({ app, page }) => {
  const id = tag();
  const category = `Cat72 ${id}`;
  await app.signIn("/inventory");
  await setup(app, id, category, [120, 125]);
  await app.visit(`/inventory?category=${keyOf(category)}`);
  // The top bar's field hydrates a moment after the page: type again until
  // the address follows (the first keystrokes can land before it listens).
  const field = page
    .getByRole("searchbox", { name: "Search inventory" })
    .first();
  await expect(async () => {
    await field.fill("");
    await field.fill("screw");
    await expect(page).toHaveURL(
      new RegExp(`q=screw&category=${keyOf(category)}$`),
      { timeout: 2_000 },
    );
  }).toPass({ timeout: 15_000 });
  await expect(
    page.getByRole("table", { name: `M3 machine screws · Box ${id}` }),
  ).toBeVisible();
});

test("the Also in rows are a table captioned Also in …", async ({
  app,
  page,
}) => {
  const id = tag();
  const category = `Cat72 ${id}`;
  await app.signIn("/inventory");
  const { box } = await setup(app, id, category, [130, 135]);
  await createItem(app.api, {
    name: "Spacer",
    category,
    placement: { locationId: cell(box, "C1").id, quantity: 5 },
  });
  await app.visit(`/inventory?category=${keyOf(category)}`);
  await expect(
    page.getByRole("heading", { name: `Also in ${category}`, level: 3 }),
  ).toBeVisible();
  const also = page.getByRole("table", { name: `Also in ${category}` });
  await expect(also).toBeVisible();
  await expect(
    also.getByRole("row").filter({ hasText: "Spacer" }),
  ).toBeVisible();
  // Everywhere else the caption stays "Inventory".
  await app.visit(`/inventory?q=${id}`);
  await expect(page.getByRole("table", { name: "Inventory" })).toBeVisible();
});
