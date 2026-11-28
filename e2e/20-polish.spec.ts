import { randomInt } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import sharp from "sharp";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";

/**
 * Flow 20: small layout faults found on real screens, each measured with the
 * boxes the browser lays out. Every check here failed before its fix:
 *
 * - the desktop inventory table scrolled sideways between 1024 and about 1200
 *   px, hiding the Place column's "+1" and the Code column;
 * - the stock-check review cut an item's spec ("Heat-set insert M...");
 * - the item page's place breadcrumb links were narrower than 44 px;
 * - the reorder control's second label wrapped to two lines at 390 px;
 * - the add-from-photo draft's remove button stuck out of its thumbnail.
 */

const PLACE_WIDTHS = [1024, 1100, 1180, 1280, 1440, 1920];

test.describe("inventory table, desktop widths", () => {
  // The phone project is touch and mobile; a desktop window is neither.
  test.use({
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
    viewport: { width: 1280, height: 800 },
  });

  /** The table wrapper's scroll and client widths, and where the first row's "+1" and place sit. */
  async function measure(page: Page, name: string) {
    const table = page.getByRole("table", { name: "Inventory" });
    await expect(table).toBeVisible();
    const row = table.getByRole("row").filter({ hasText: name });
    await expect(row).toBeVisible();
    const wrapper = table.locator("xpath=..");
    const more = row.getByText("+1", { exact: true });
    const place = row.getByText("Box 01 / D1", { exact: true });
    return {
      wrapper: await wrapper.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return {
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
          left: box.left,
          right: box.right,
        };
      }),
      more: await more.boundingBox(),
      place: await place.evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        text: el.textContent,
      })),
    };
  }

  test("never scrolls sideways from 1024 px up, and shows the '+1' of an item kept in two places", async ({
    app,
    page,
  }) => {
    const id = tag();
    const name = `Wide table insert ${id}`;
    await app.signIn("/inventory");
    // The path the table shows is "Box 01 / D1": a box with a short name, in a room of its own.
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Workshop ${id}`,
    });
    const box = await createBox(app.api, {
      name: "Box 01",
      rows: 2,
      cols: 4,
      parentId: room.id,
    });
    const item = await createItem(app.api, {
      name,
      spec: "M3 x 5 x 4",
      material: "Brass",
      minQty: 10,
      placement: { locationId: cell(box, "D1").id, quantity: 40 },
    });
    // A smaller share in a second compartment: the row says "+1".
    await app.api.post("/api/v1/stock/adjust", {
      itemId: item.id,
      locationId: cell(box, "A1").id,
      delta: 5,
      reason: "receive",
    });

    for (const width of PLACE_WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      await app.visit(`/inventory?q=${encodeURIComponent(name)}`);
      const without = await measure(page, name);
      expect(
        without.wrapper.scrollWidth,
        `no panel at ${width} px: the table scrolls sideways`,
      ).toBeLessThanOrEqual(without.wrapper.clientWidth);
      expect(without.more, `no panel at ${width} px: no "+1"`).not.toBeNull();
      expect(
        (without.more?.x ?? 0) + (without.more?.width ?? 0),
        `no panel at ${width} px: the "+1" is outside the table`,
      ).toBeLessThanOrEqual(without.wrapper.right);
      expect(
        (without.more?.x ?? 0) + (without.more?.width ?? 0),
        `no panel at ${width} px: the "+1" is outside the window`,
      ).toBeLessThanOrEqual(width);
      // The place is shown whole, not cut with an ellipsis.
      expect(
        without.place.scrollWidth,
        `no panel at ${width} px: "${without.place.text}" is cut`,
      ).toBeLessThanOrEqual(without.place.clientWidth);

      // The detail panel open: docked from 1440 px, over the table below it.
      await app.visit(
        `/inventory?q=${encodeURIComponent(name)}&item=${item.code}`,
      );
      const withPanel = await measure(page, name);
      expect(
        withPanel.wrapper.scrollWidth,
        `panel open at ${width} px: the table scrolls sideways`,
      ).toBeLessThanOrEqual(withPanel.wrapper.clientWidth);
      expect(
        (withPanel.more?.x ?? 0) + (withPanel.more?.width ?? 0),
        `panel open at ${width} px: the "+1" is outside the table`,
      ).toBeLessThanOrEqual(withPanel.wrapper.right);
      expect(
        withPanel.place.scrollWidth,
        `panel open at ${width} px: "${withPanel.place.text}" is cut`,
      ).toBeLessThanOrEqual(withPanel.place.clientWidth);
    }
  });
});

/** Whether a text element is shown whole: no ellipsis, nothing cut, inside its row. */
async function shownWhole(element: Locator, row: Locator) {
  const rowBox = await row.boundingBox();
  return element.evaluate((el, bounds) => {
    const box = el.getBoundingClientRect();
    return {
      ellipsis: getComputedStyle(el).textOverflow === "ellipsis",
      cut: el.scrollWidth > el.clientWidth + 1,
      visible: box.width > 0 && box.height > 0,
      inside: box.right <= (bounds?.x ?? 0) + (bounds?.width ?? 0) + 0.5,
    };
  }, rowBox);
}

test("320 px: the stock-check review shows the whole name and spec of a part, in both lists", async ({
  app,
  page,
}) => {
  const id = tag();
  const name = `Heat-set insert ${id}`;
  const spec = "M3×5×4 knurled long-body";
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Review box ${id}`,
    rows: 2,
    cols: 2,
  });
  await createItem(app.api, {
    name,
    spec,
    placement: { locationId: cell(box, "A1").id, quantity: 20 },
  });
  await page.setViewportSize({ width: 320, height: 700 });
  await app.visit(`/places/${box.box.code}`);
  await page.getByRole("link", { name: "Start stock check" }).click();
  await expect(page).toHaveURL(/\/check\/[0-9a-f-]{36}/);
  await app.hydrated();
  await page.getByRole("spinbutton", { name: `Counted ${name}` }).fill("17");
  await page.getByRole("button", { name: /^Save/ }).click();
  await expect(
    page.getByRole("heading", { name: "Review", level: 1 }),
  ).toBeVisible();

  const differences = page.getByRole("region", { name: "Differences" });
  const row = differences.getByRole("listitem").first();
  for (const text of [name, spec]) {
    const shown = await shownWhole(row.getByText(text, { exact: true }), row);
    expect(shown, `review row, "${text}"`).toEqual({
      ellipsis: false,
      cut: false,
      visible: true,
      inside: true,
    });
  }
  await app.check();

  await page
    .getByRole("button", { name: /^Finish/ })
    .first()
    .click();
  await page
    .getByRole("dialog", { name: "Finish and update stock?" })
    .getByRole("button", { name: "Finish and update stock" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Stock updated" }),
  ).toBeVisible();
  const changed = page.getByRole("region", { name: "What changed" });
  const changedRow = changed.getByRole("listitem").first();
  for (const text of [name, spec]) {
    const shown = await shownWhole(
      changedRow.getByText(text, { exact: true }),
      changedRow,
    );
    expect(shown, `result row, "${text}"`).toEqual({
      ellipsis: false,
      cut: false,
      visible: true,
      inside: true,
    });
  }
  await app.check();
});

for (const width of [320, 390]) {
  test(`${width} px: the place breadcrumb links on the item page are at least 44 px tall and not clipped`, async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/inventory");
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Office ${id}`,
    });
    const shelf = await createPlace(app.api, {
      kind: "shelf",
      name: `Shelf ${id}`,
      parentId: room.id,
    });
    const box = await createBox(app.api, {
      name: "Box 01",
      rows: 2,
      cols: 2,
      parentId: shelf.id,
    });
    const item = await createItem(app.api, {
      name: `Crumb insert ${id}`,
      placement: { locationId: cell(box, "B2").id, quantity: 8 },
    });
    await page.setViewportSize({ width, height: 800 });
    await app.visit(`/i/${item.code}`);

    const links = page.locator('nav[aria-label^="Location"] a');
    await expect(links.first()).toBeVisible();
    const found = await links.evaluateAll((anchors) =>
      anchors.map((a) => {
        const box = a.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(a);
        const text = range.getBoundingClientRect();
        return {
          name: a.textContent,
          height: box.height,
          clipped:
            a.scrollWidth > a.clientWidth ||
            text.left < box.left - 0.5 ||
            text.right > box.right + 0.5,
        };
      }),
    );
    expect(found.length).toBeGreaterThanOrEqual(3);
    // A link is as wide as its text; its 44 px wide target is a pseudo-element,
    // hit-tested in 23-polish.spec.ts.
    for (const link of found) {
      expect(link.height, `"${link.name}" height`).toBeGreaterThanOrEqual(44);
      expect(link.clipped, `"${link.name}" is clipped`).toBe(false);
    }
    await app.check();
  });
}

for (const width of [320, 390]) {
  test(`${width} px: the reorder control's two labels each sit on one line`, async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    await page.setViewportSize({ width, height: 800 });
    await app.visit("/reorder");
    const control = page.getByRole("group", { name: "What to list" });
    await expect(control).toBeVisible();
    await expect(
      control.getByRole("link", { name: "All with a link" }),
    ).toBeVisible();
    await expect(
      control.getByRole("link", { name: "Low and out" }),
    ).toBeVisible();
    const segments = await control.getByRole("link").evaluateAll((anchors) =>
      anchors.map((a) => {
        const box = a.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(a);
        const text = range.getBoundingClientRect();
        return {
          label: a.textContent,
          lines: range.getClientRects().length,
          left: text.left - box.left,
          right: box.right - text.right,
        };
      }),
    );
    expect(segments).toHaveLength(2);
    for (const segment of segments) {
      expect(segment.lines, `"${segment.label}" lines`).toBe(1);
      // Not touching the segment's edges.
      expect(
        segment.left,
        `"${segment.label}" left room`,
      ).toBeGreaterThanOrEqual(8);
      expect(
        segment.right,
        `"${segment.label}" right room`,
      ).toBeGreaterThanOrEqual(8);
    }
    await app.check();
  });
}

/** A small JPEG made on the spot, in a random colour. */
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

test("add from a photo: the remove badge's target lies inside its thumbnail and touches no neighbour", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await app.visit("/add");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose photos" }).click();
  await (await chooser).setFiles([
    { name: "one.jpg", mimeType: "image/jpeg", buffer: await packagingPhoto() },
    { name: "two.jpg", mimeType: "image/jpeg", buffer: await packagingPhoto() },
  ]);
  await expect(page).toHaveURL(/\/add\/[0-9a-f-]{36}$/);
  await app.hydrated();
  await expect(
    page.getByRole("img", { name: "Packaging photo 2" }),
  ).toBeVisible();

  const strip = page
    .getByRole("button", { name: "Add photo" })
    .locator("xpath=ancestor::ul[1]");
  const tiles = await strip.locator("> li").evaluateAll((items) =>
    items.map((li) => {
      const box = li.getBoundingClientRect();
      const remove = li.querySelector<HTMLElement>(
        'button[aria-label^="Remove photo"]',
      );
      const target = remove?.getBoundingClientRect();
      const dot = remove?.firstElementChild?.getBoundingClientRect();
      return {
        tile: { x: box.x, y: box.y, right: box.right, bottom: box.bottom },
        target: target
          ? {
              x: target.x,
              y: target.y,
              right: target.right,
              bottom: target.bottom,
              width: target.width,
              height: target.height,
            }
          : null,
        dot: dot
          ? {
              width: dot.width,
              height: dot.height,
              fromRight: box.right - dot.right,
              fromTop: dot.top - box.top,
            }
          : null,
        name: remove?.getAttribute("aria-label") ?? null,
      };
    }),
  );
  const photos = tiles.filter((t) => t.target !== null);
  expect(photos).toHaveLength(2);
  for (const t of photos) {
    const target = t.target;
    if (!target) continue;
    // 44 x 44, wholly inside the thumbnail's box.
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    expect(target.x).toBeGreaterThanOrEqual(t.tile.x - 0.5);
    expect(target.y).toBeGreaterThanOrEqual(t.tile.y - 0.5);
    expect(target.right).toBeLessThanOrEqual(t.tile.right + 0.5);
    expect(target.bottom).toBeLessThanOrEqual(t.tile.bottom + 0.5);
    // The badge: a 28 px disc, 4 px in from the top-right corner.
    expect(t.dot?.width).toBeCloseTo(28, 0);
    expect(t.dot?.height).toBeCloseTo(28, 0);
    expect(t.dot?.fromRight).toBeCloseTo(4, 0);
    expect(t.dot?.fromTop).toBeCloseTo(4, 0);
  }
  // No target reaches another tile.
  for (const t of photos) {
    for (const other of tiles) {
      if (other === t || !t.target) continue;
      const overlaps =
        t.target.x < other.tile.right &&
        t.target.right > other.tile.x &&
        t.target.y < other.tile.bottom &&
        t.target.bottom > other.tile.y;
      expect(overlaps, `${t.name} reaches another tile`).toBe(false);
    }
  }
  await app.check();
});
