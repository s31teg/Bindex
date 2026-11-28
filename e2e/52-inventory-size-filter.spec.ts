import type { Locator, Page } from "@playwright/test";
import { createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";

/**
 * Flow 52: the Inventory size filter and the table's columns (design-spec
 * amendment 29).
 *
 * - the owner's case: one Hex Nut, M3, Carbon Steel, 20 pieces in A5: the row
 *   of size chips is All sizes and M3 1, the table has no empty State column
 *   and "Carbon Steel" is whole;
 * - 15 sizes at 320 px: the row scrolls sideways inside itself, the document
 *   does not, and an address with a size shows that chip in view;
 * - a size together with Load more, the tabs and the search;
 * - the empty states that name the size;
 * - every target is 44 px and nothing is cut that must not be.
 *
 * Every spec finds its own items by a tag in their names (a search), so the
 * counts do not depend on what other specs left in the database.
 */

const SIZES = [
  "M2",
  "M2.5",
  "M3",
  "M4",
  "M5",
  "M6",
  "M8",
  "M10",
  "M12",
  "M14",
  "M16",
  "M20",
  "M24",
  "M30",
  "M36",
];

const sizeGroup = (page: Page) => page.getByRole("group", { name: "Size" });
const tabGroup = (page: Page) =>
  page.getByRole("group", { name: "Filter inventory" });

/** A size chip by its label ("M3"): its name reads ", 18 items" after it. */
const chip = (page: Page, size: string) =>
  sizeGroup(page).getByRole("link", {
    name: new RegExp(`^${size}, \\d+ items?$`),
  });

/** The visible rows of the phone list. */
async function phoneRows(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLAnchorElement>('a[href^="/i/"]')]
      .filter((a) => a.offsetParent !== null)
      .map((a) => a.textContent ?? ""),
  );
}

test("the owner's case on a phone: one Hex Nut gives All sizes and M3 1, and M3 filters", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Workshop ${id}`,
  });
  await createItem(app.api, {
    name: `Hex Nut ${id}`,
    spec: "M3",
    material: "Carbon Steel",
    placement: { locationId: room.id, quantity: 20 },
  });
  // Something with no thread size gets no chip and is found under All sizes.
  await createItem(app.api, {
    name: `Bearing ${id}`,
    spec: "608-2RS",
    placement: { locationId: room.id, quantity: 4 },
  });

  await app.visit(`/inventory?q=${id}`);
  const row = sizeGroup(page);
  await expect(row).toBeVisible();
  await expect(row.getByRole("link")).toHaveCount(2);
  await expect(row.getByRole("link", { name: "All sizes" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(chip(page, "M3")).toHaveText(/^M3\s*1$/);
  await expect(chip(page, "M3")).toHaveAccessibleName("M3, 1 item");
  await expect(
    page.getByText("2 results", { exact: true }).filter({ visible: true }),
  ).toBeVisible();

  // A search that finds only a part with no thread size leaves the row out.
  const other = tag();
  await createItem(app.api, {
    name: `Idler ${other}`,
    spec: "608-2RS",
    placement: { locationId: room.id, quantity: 2 },
  });
  await app.visit(`/inventory?q=${other}`);
  await expect(
    page.getByText("1 result", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await expect(sizeGroup(page)).toHaveCount(0);
  await app.visit(`/inventory?q=${id}`);

  // M3 narrows the list, keeps the search and shows the chip chosen.
  await chip(page, "M3").click();
  await expect(page).toHaveURL(new RegExp(`q=${id}&size=M3$`));
  await expect(chip(page, "M3")).toHaveAttribute("aria-current", "true");
  await expect(
    page.getByText("1 result", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await expect.poll(() => phoneRows(page)).toHaveLength(1);
  expect((await phoneRows(page))[0]).toContain(`Hex Nut ${id}`);
  // The chosen chip is ink, never Index Blue.
  await expect(chip(page, "M3")).toHaveClass(/bg-inverse/);
  await expect(chip(page, "M3")).not.toHaveClass(/bg-accent/);

  // All sizes clears it.
  await row.getByRole("link", { name: "All sizes" }).click();
  await expect(page).toHaveURL(new RegExp(`q=${id}$`));
  await expect.poll(() => phoneRows(page)).toHaveLength(2);
});

test("a size is kept by the tabs and the search, and the tab counts follow it", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Shed ${id}`,
  });
  // M3: one low, one fine. M4: one out (no stock), one low.
  await createItem(app.api, {
    name: `Nut ${id} low`,
    spec: "M3",
    minQty: 10,
    placement: { locationId: room.id, quantity: 2 },
  });
  await createItem(app.api, {
    name: `Nut ${id} fine`,
    spec: "M3×8",
    minQty: 10,
    placement: { locationId: room.id, quantity: 50 },
  });
  await createItem(app.api, {
    name: `Washer ${id} out`,
    spec: "M4",
    minQty: 5,
  });
  await createItem(app.api, {
    name: `Washer ${id} low`,
    spec: "M4",
    minQty: 10,
    placement: { locationId: room.id, quantity: 3 },
  });

  await app.visit(`/inventory?q=${id}`);
  await expect(
    tabGroup(page).getByRole("link", { name: "Low 2" }),
  ).toBeVisible();
  await expect(
    tabGroup(page).getByRole("link", { name: "Out 1" }),
  ).toBeVisible();
  await expect(chip(page, "M3")).toHaveAccessibleName("M3, 2 items");
  await expect(chip(page, "M4")).toHaveAccessibleName("M4, 2 items");

  // With M4 chosen, Low and Out count M4 only.
  await chip(page, "M4").click();
  await expect(page).toHaveURL(/size=M4/);
  await expect(
    tabGroup(page).getByRole("link", { name: "Low 1" }),
  ).toBeVisible();
  await expect(
    tabGroup(page).getByRole("link", { name: "Out 1" }),
  ).toBeVisible();

  // The tab keeps the size, and the size chips follow the tab: M3 has no
  // out item, so with Out chosen only M4 is left (the chosen one stays).
  await tabGroup(page).getByRole("link", { name: "Out 1" }).click();
  await expect(page).toHaveURL(/filter=out&size=M4/);
  await expect(chip(page, "M4")).toHaveAccessibleName("M4, 1 item");
  await expect(sizeGroup(page).getByRole("link")).toHaveCount(2);
  await expect.poll(() => phoneRows(page)).toHaveLength(1);

  // Typing in the search keeps the tab and the size, and the page.
  await page.getByRole("searchbox", { name: "Search inventory" }).fill(id);
  await expect(page).toHaveURL(new RegExp(`q=${id}&filter=out&size=M4`));
  // Change the tab while the search is mounted, then type again: the new tab
  // is kept (the search does not remember the first one).
  await tabGroup(page).getByRole("link", { name: /^Low/ }).click();
  await expect(page).toHaveURL(/filter=low/);
  await page
    .getByRole("searchbox", { name: "Search inventory" })
    .fill(`Washer ${id}`);
  await expect(page).toHaveURL(/filter=low&size=M4/);
  await expect.poll(() => phoneRows(page)).toHaveLength(1);

  // Clear search keeps the size: search for nothing, then clear.
  await page
    .getByRole("searchbox", { name: "Search inventory" })
    .fill(`zzzzqqq`);
  await expect(
    page.getByText(`No results for “zzzzqqq” in M4`, { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Clear search" }).click();
  await expect(page).toHaveURL(/filter=low&size=M4$/);
});

test("the empty states name the size and give a way out", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Garage ${id}`,
  });
  await createItem(app.api, {
    name: `Hex nut ${id}`,
    spec: "M4",
    placement: { locationId: room.id, quantity: 9 },
  });

  // A size nothing has: it is kept (with 0) so it can be seen and cleared.
  await app.visit("/inventory?filter=parts&size=M99");
  await expect(page.getByText("Nothing here", { exact: true })).toBeVisible();
  await expect(
    page.getByText("No M99 item matches this filter."),
  ).toBeVisible();
  await expect(chip(page, "M99")).toHaveAccessibleName("M99, 0 items");
  await expect(chip(page, "M99")).toHaveAttribute("aria-current", "true");
  await page.getByRole("link", { name: "Show all sizes" }).click();
  // The tab stays; only the size goes.
  await expect(page).toHaveURL(/\/inventory\?filter=parts$/);
  await expect(page.getByText("Nothing here", { exact: true })).toHaveCount(0);

  // A search with a size: the title ends with the size.
  await app.visit(`/inventory?q=zzzzqqq&size=M4`);
  await expect(
    page.getByText(`No results for “zzzzqqq” in M4`, { exact: true }),
  ).toBeVisible();

  // An address with a size that is not one is ignored.
  await app.visit(`/inventory?q=${id}&size=bogus`);
  await expect(
    sizeGroup(page).getByRole("link", { name: "All sizes" }),
  ).toHaveAttribute("aria-current", "true");
  await expect(
    page.getByText("1 result", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
});

test("Load more keeps the size: every row shown is that size and the count matches the chip", async ({
  app,
  page,
}) => {
  test.setTimeout(180_000);
  const id = tag();
  await app.signIn("/inventory");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Store ${id}`,
  });
  const total = 33;
  for (let n = 1; n <= total; n++) {
    await createItem(app.api, {
      name: `Screw ${id} ${String(n).padStart(2, "0")}`,
      spec: `M3×${n}`,
      placement: { locationId: room.id, quantity: 5 },
    });
  }
  // Neighbours that must never show under M3: M30, M4 and no thread.
  for (const [name, spec] of [
    ["Big", "M30"],
    ["Other", "M4×8"],
    ["Bearing", "608-2RS"],
  ] as const) {
    await createItem(app.api, {
      name: `${name} ${id}`,
      spec,
      placement: { locationId: room.id, quantity: 5 },
    });
  }

  await app.visit(`/inventory?q=${id}`);
  await expect(chip(page, "M3")).toHaveAccessibleName(`M3, ${total} items`);
  await expect(chip(page, "M30")).toHaveAccessibleName("M30, 1 item");
  await chip(page, "M3").click();
  await expect(page).toHaveURL(/size=M3$/);
  await expect(page.getByText(`Showing 30 of ${total}`)).toBeVisible();

  await page.getByRole("link", { name: "Load more" }).click();
  await expect(page).toHaveURL(/size=M3&pages=2$/);
  await expect.poll(async () => (await phoneRows(page)).length).toBe(total);
  for (const text of await phoneRows(page)) {
    expect(text, "a row that is not M3").toMatch(/M3×\d+/);
    expect(text).not.toMatch(/M30|M4|608/);
  }
  // Everything shown: no "Showing" line, the total is the chip's count.
  await expect(page.getByText(/^Showing /)).toHaveCount(0);
  await expect(
    page
      .getByText(`${total} results`, { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  // A chip starts again at the first page.
  await chip(page, "M30").click();
  await expect(page).toHaveURL(/size=M30$/);
});

test("at 320 px the size row scrolls sideways inside itself, and every target is 44 px", async ({
  app,
  page,
}) => {
  test.setTimeout(180_000);
  const id = tag();
  await app.signIn("/inventory");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Rack ${id}`,
  });
  for (const [n, spec] of SIZES.entries()) {
    await createItem(app.api, {
      name: `Part ${id} ${String(n).padStart(2, "0")}`,
      spec: `${spec}×10`,
      material: "Stainless Steel",
      placement: { locationId: room.id, quantity: 7 },
    });
  }
  await page.setViewportSize({ width: 320, height: 700 });
  await app.visit(`/inventory?q=${id}`);

  const row = sizeGroup(page);
  await expect(row.getByRole("link")).toHaveCount(SIZES.length + 1);
  const measure = () =>
    row.evaluate((el) => ({
      scroll: el.scrollWidth,
      client: el.clientWidth,
      left: el.scrollLeft,
      overflowX: getComputedStyle(el).overflowX,
      page: document.documentElement.scrollWidth,
      window: document.documentElement.clientWidth,
    }));
  const first = await measure();
  expect(first.overflowX).toBe("auto");
  expect(first.scroll, "the row holds more than it shows").toBeGreaterThan(
    first.client,
  );
  expect(first.left).toBe(0);
  expect(
    first.page,
    "the document does not scroll sideways",
  ).toBeLessThanOrEqual(first.window);
  // One line: every chip sits at the same height.
  const tops = await row
    .getByRole("link")
    .evaluateAll((els) =>
      els.map((el) => Math.round(el.getBoundingClientRect().top)),
    );
  expect(new Set(tops).size).toBe(1);
  // The row bleeds into the gutter: its first chip starts 16 px in, and a chip
  // cut at the screen edge shows there is more.
  const edges = await row.getByRole("link").evaluateAll((els) =>
    els.map((el) => {
      const b = el.getBoundingClientRect();
      return { left: b.left, right: b.right };
    }),
  );
  expect(edges[0]?.left).toBeCloseTo(16, 0);
  expect(edges.some((e) => e.right > 320)).toBe(true);

  // Swiping it moves the row, never the page.
  await row.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  const end = await measure();
  expect(end.left).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollX)).toBe(0);
  await app.check();

  // Every target is at least 44 x 44 and no chip's label is cut.
  const boxes = await page.locator("fieldset a").evaluateAll((els) =>
    els.map((el) => {
      const b = el.getBoundingClientRect();
      return {
        name: el.textContent?.trim() ?? "",
        width: b.width,
        height: b.height,
        cut: el.scrollWidth - el.clientWidth,
      };
    }),
  );
  expect(boxes.length).toBeGreaterThanOrEqual(SIZES.length + 1 + 5);
  for (const b of boxes) {
    expect(b.height, `"${b.name}" height`).toBeGreaterThanOrEqual(44);
    expect(b.width, `"${b.name}" width`).toBeGreaterThanOrEqual(44);
    expect(b.cut, `"${b.name}" is cut`).toBeLessThanOrEqual(0);
  }

  // Choosing a chip that is partly in view moves the row only as far as that
  // chip needs: "All sizes", the way back, stays on screen.
  await app.visit(`/inventory?q=${id}`);
  await chip(page, "M3").click();
  await expect(chip(page, "M3")).toHaveAttribute("aria-current", "true");
  const inView = (link: Locator) =>
    link.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return {
        left: b.left,
        right: b.right,
        visible: Math.min(b.right, innerWidth) - Math.max(b.left, 0),
      };
    });
  await expect
    .poll(async () => (await inView(chip(page, "M3"))).right, {
      message: "M3 whole in view, 16 px from the edge",
    })
    .toBeLessThanOrEqual(320 - 16 + 1);
  const chosenAt = await inView(chip(page, "M3"));
  expect(chosenAt.left).toBeGreaterThanOrEqual(0);
  const back = await inView(row.getByRole("link", { name: "All sizes" }));
  expect(
    back.visible,
    "All sizes stays at least 44 px in view",
  ).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => window.scrollX)).toBe(0);

  // The last chip, chosen, ends 16 px clear of the screen edge.
  await app.visit(`/inventory?q=${id}&size=M36`);
  await expect
    .poll(async () => (await measure()).left, { message: "row scrolled" })
    .toBeGreaterThan(0);
  const lastAt = await inView(chip(page, "M36"));
  expect(lastAt.right).toBeLessThanOrEqual(320 - 16 + 1);

  // An address with a size far along the row opens with that chip in view.
  await app.visit(`/inventory?q=${id}&size=M30`);
  const chosen = chip(page, "M30");
  await expect(chosen).toHaveAttribute("aria-current", "true");
  await expect
    .poll(async () => (await measure()).left, { message: "row scrolled" })
    .toBeGreaterThan(0);
  const where = await chosen.evaluate((el) => {
    const b = el.getBoundingClientRect();
    return { left: b.left, right: b.right };
  });
  expect(where.left).toBeGreaterThanOrEqual(0);
  expect(where.right).toBeLessThanOrEqual(320);
  expect(await page.evaluate(() => window.scrollX)).toBe(0);
  const after = await measure();
  expect(after.page).toBeLessThanOrEqual(after.window);
});

test.describe("desktop at 1280 px", () => {
  test.use({
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
    viewport: { width: 1280, height: 800 },
  });

  test("the owner's case: no State column, Carbon Steel whole, the state beside the number, the size row wraps", async ({
    app,
    page,
  }) => {
    test.setTimeout(180_000);
    const id = tag();
    await app.signIn("/inventory");
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Bench ${id}`,
    });
    await createItem(app.api, {
      name: `Hex Nut ${id}`,
      spec: "M3",
      material: "Carbon Steel",
      minQty: 10,
      placement: { locationId: room.id, quantity: 20 },
    });
    await createItem(app.api, {
      name: `Hex Bolt ${id}`,
      spec: "M4×10",
      material: "Black Oxide Steel",
      minQty: 30,
      placement: { locationId: room.id, quantity: 12 },
    });
    await createItem(app.api, {
      name: `Hex Washer ${id}`,
      spec: "M5",
      material: "Stainless Steel",
      minQty: 5,
    });

    await app.visit(`/inventory?q=${id}`);
    const table = page.getByRole("table", { name: "Inventory" });
    await expect(table).toBeVisible();
    const heads = await table
      .getByRole("columnheader")
      .evaluateAll((els) => els.map((el) => el.textContent?.trim() ?? ""));
    expect(heads.filter((h) => h && h !== "Selected")).toEqual([
      "Name",
      "Spec",
      "Material",
      "Quantity",
      "Minimum",
      "Place",
      "Code",
    ]);
    const quantity = heads.indexOf("Quantity");

    // The state sits beside the number: none in stock, LOW low, OUT out.
    const cellOf = (name: string) =>
      table
        .getByRole("row")
        .filter({ hasText: name })
        .getByRole("cell")
        .nth(quantity);
    await expect(cellOf(`Hex Nut ${id}`)).toHaveText(/^20$/);
    await expect(cellOf(`Hex Nut ${id}`).getByRole("img")).toHaveAccessibleName(
      "In stock",
    );
    await expect(cellOf(`Hex Bolt ${id}`)).toHaveText(/^12\s*Low$/);
    await expect(cellOf(`Hex Washer ${id}`)).toHaveText(/^0\s*Out$/);
    await expect(
      cellOf(`Hex Washer ${id}`).getByRole("img"),
    ).toHaveAccessibleName("Out of stock");

    // The chip fits its cell: nothing of the glyph, number and chip is cut or
    // sticks out into the Minimum column.
    for (const name of [
      `Hex Nut ${id}`,
      `Hex Bolt ${id}`,
      `Hex Washer ${id}`,
    ]) {
      const fit = await cellOf(name).evaluate((td) => {
        const cell = td.getBoundingClientRect();
        const inner = [...td.querySelectorAll("*")].map(
          (el) => el.getBoundingClientRect().right,
        );
        return {
          cut: td.scrollWidth - td.clientWidth,
          overhang: Math.max(...inner) - cell.right,
        };
      });
      expect(fit.cut, `${name}: quantity cell cut`).toBeLessThanOrEqual(0);
      expect(fit.overhang, `${name}: sticks out`).toBeLessThanOrEqual(0);
    }

    // Material is whole: "Carbon Steel", "Black Oxide Steel", "Stainless Steel".
    for (const [row, material] of [
      [`Hex Nut ${id}`, "Carbon Steel"],
      [`Hex Bolt ${id}`, "Black Oxide Steel"],
      [`Hex Washer ${id}`, "Stainless Steel"],
    ] as const) {
      const text = table
        .getByRole("row")
        .filter({ hasText: row })
        .getByText(material, { exact: true });
      await expect(text).toBeVisible();
      const cut = await text.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(cut, `"${material}" is cut by ${cut} px`).toBeLessThanOrEqual(0);
    }
    const widths = await table.evaluate((el) => {
      const wrapper = el.parentElement as HTMLElement;
      return {
        scroll: wrapper.scrollWidth - wrapper.clientWidth,
        columns: [...el.querySelectorAll("th")].map((th) => ({
          text: th.textContent?.trim(),
          width: Math.round(th.getBoundingClientRect().width),
        })),
      };
    });
    expect(widths.scroll, "the table scrolls sideways").toBe(0);
    expect(widths.columns.find((c) => c.text === "Material")?.width).toBe(128);
    expect(widths.columns.find((c) => c.text === "Quantity")?.width).toBe(132);

    // The size row, from 1024 px, wraps and does not scroll.
    const row = sizeGroup(page);
    await expect(row.getByRole("link")).toHaveCount(4);
    const style = await row.evaluate((el) => ({
      wrap: getComputedStyle(el).flexWrap,
      overflow: getComputedStyle(el).overflowX,
      cut: el.scrollWidth - el.clientWidth,
    }));
    expect(style).toEqual({ wrap: "wrap", overflow: "visible", cut: 0 });

    // M3 narrows the table.
    await chip(page, "M3").click();
    await expect(page).toHaveURL(new RegExp(`q=${id}&size=M3$`));
    await expect(
      table.getByRole("row").filter({ hasText: `Hex Nut ${id}` }),
    ).toBeVisible();
    await expect(
      table.getByRole("row").filter({ hasText: `Hex Bolt ${id}` }),
    ).toHaveCount(0);
    await expect(
      page.getByText("1 result", { exact: true }).filter({ visible: true }),
    ).toBeVisible();

    // The top bar's search keeps the size.
    await page
      .getByRole("searchbox", { name: "Search inventory" })
      .first()
      .fill(`Hex Nut ${id}`);
    await expect(page).toHaveURL(/size=M3/);
  });

  test("many sizes wrap into a few lines and fit the width", async ({
    app,
    page,
  }) => {
    test.setTimeout(180_000);
    const id = tag();
    await app.signIn("/inventory");
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Wall ${id}`,
    });
    for (const [n, spec] of SIZES.entries()) {
      await createItem(app.api, {
        name: `Part ${id} ${String(n).padStart(2, "0")}`,
        spec,
        placement: { locationId: room.id, quantity: 3 },
      });
    }
    await page.setViewportSize({ width: 1024, height: 768 });
    await app.visit(`/inventory?q=${id}`);
    const row = sizeGroup(page);
    await expect(row.getByRole("link")).toHaveCount(SIZES.length + 1);
    const found = await row.evaluate((el) => {
      const rows = new Set(
        [...el.querySelectorAll("a")].map((a) =>
          Math.round(a.getBoundingClientRect().top),
        ),
      );
      return { lines: rows.size, cut: el.scrollWidth - el.clientWidth };
    });
    expect(found.cut).toBeLessThanOrEqual(0);
    expect(found.lines).toBeGreaterThanOrEqual(1);
    expect(found.lines).toBeLessThanOrEqual(2);
  });
});
