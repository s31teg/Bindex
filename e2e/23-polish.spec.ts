import type { Locator } from "@playwright/test";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { type Api, expect, test } from "./support/test";

/**
 * Flow 23: the faults the screen-by-screen verification still found after
 * flow 22, each measured with the boxes the browser lays out:
 *
 * - a shelf's summary on its parent's page counted rows, so an item that is low
 *   and kept in two places inside it was "2 low" (the place tree said 1);
 * - the breadcrumb left a gap before the "/" after a short name ("Office   /")
 *   that the other crumbs did not have: a link was a box at least 44 px wide.
 *   Now the link is as wide as its text, the space either side of every "/" is
 *   the same, and the 44 x 44 px target is a pseudo-element (so it is measured
 *   with elementFromPoint, not with the link's box).
 *
 * The table's condensing rule and the docked panel's bottom edge are measured
 * in flow 22.
 */

test.describe("a place's summary on its parent's page", () => {
  test("counts an item that is low and kept in two places inside it once", async ({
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
      name: "Shelf A",
      parentId: room.id,
    });
    const upper = await createPlace(app.api, {
      kind: "shelf",
      name: "Upper",
      parentId: shelf.id,
    });
    const lower = await createPlace(app.api, {
      kind: "shelf",
      name: "Lower",
      parentId: shelf.id,
    });
    // Low as a whole (4 and 2 against 20) and kept in two places inside Shelf A.
    const nut = await createItem(app.api, {
      name: `Hex nut ${id}`,
      minQty: 20,
      placement: { locationId: upper.id, quantity: 4 },
    });
    await app.api.post("/api/v1/stock/adjust", {
      itemId: nut.id,
      locationId: lower.id,
      delta: 2,
      reason: "receive",
    });
    // Plenty of a second item, in the same shelf.
    await createItem(app.api, {
      name: `Bolt ${id}`,
      minQty: 5,
      placement: { locationId: lower.id, quantity: 50 },
    });

    // Two items, one of them low: the nut has two rows inside Shelf A, but it
    // is one item and low once, as the Places tree says.
    await app.visit(`/places/${room.code}`);
    await expect(
      page.locator("summary").getByText("2 items · 1 low", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/2 low/)).toHaveCount(0);
    // Inventory agrees: one low item in this room.
    await app.visit(`/inventory?filter=low&q=${encodeURIComponent(id)}`);
    await expect(page.getByText(`Hex nut ${id}`).first()).toBeVisible();
  });
});

type CrumbMeasure = {
  pairs: { left: number; right: number; sameLine: boolean; text: string }[];
  links: string[];
  overflow: number;
};

/** The space either side of every "/" in a breadcrumb, measured between the text and the slash. */
async function measureCrumb(nav: Locator): Promise<CrumbMeasure> {
  return nav.evaluate((el) => {
    const textOf = (node: Element) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const pairs: CrumbMeasure["pairs"] = [];
    for (const slash of el.querySelectorAll('[aria-hidden="true"]')) {
      const before =
        slash.previousElementSibling ??
        slash.parentElement?.previousElementSibling?.lastElementChild ??
        null;
      const after = slash.nextElementSibling;
      if (!before || !after) continue;
      const s = slash.getBoundingClientRect();
      const b = textOf(before);
      const a = textOf(after);
      pairs.push({
        left: s.left - b.right,
        right: a.left - s.right,
        sameLine: Math.abs(b.top - s.top) < 10 && Math.abs(a.top - s.top) < 10,
        text: `${before.textContent} / ${after.textContent}`,
      });
    }
    return {
      pairs,
      links: [...el.querySelectorAll("a")].map((a) => a.textContent ?? ""),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

/**
 * Whether each link's 44 x 44 px target is its own: the element under the
 * pointer at the target's edges, 1 px inside, is the link or inside it. The
 * target is centred on the text, at least 44 px wide, the height of the link.
 */
async function targetMisses(link: Locator) {
  await link.scrollIntoViewIfNeeded();
  return link.evaluate((a) => {
    const text = document.createRange();
    text.selectNodeContents(a);
    const t = text.getBoundingClientRect();
    const box = a.getBoundingClientRect();
    const width = Math.max(44, t.width);
    const cx = (t.left + t.right) / 2;
    const cy = (box.top + box.bottom) / 2;
    const left = cx - width / 2 + 1;
    const right = cx + width / 2 - 1;
    const top = cy - 22 + 1;
    const bottom = cy + 22 - 1;
    const points: [string, number, number][] = [
      ["left", left, cy],
      ["right", right, cy],
      ["top", cx, top],
      ["bottom", cx, bottom],
      ["middle", cx, cy],
      ["top-left", left, top],
      ["top-right", right, top],
      ["bottom-left", left, bottom],
      ["bottom-right", right, bottom],
    ];
    return {
      name: a.textContent ?? "",
      height: box.height,
      misses: points
        .filter(([, x, y]) => {
          const at = document.elementFromPoint(x, y);
          return !(at && a.contains(at));
        })
        .map(([name]) => name),
    };
  });
}

/** Where a one-letter and a long name are in the path, in one tree. */
async function makeItems(api: Api, letter: string) {
  const id = tag();
  const room = await createPlace(api, { kind: "room", name: letter });
  const shelf = await createPlace(api, {
    kind: "shelf",
    name: "W",
    parentId: room.id,
  });
  const box = await createBox(api, {
    name: "Box 01",
    rows: 1,
    cols: 2,
    parentId: shelf.id,
  });
  const short = await createItem(api, {
    name: `One letter ${id}`,
    placement: { locationId: cell(box, "B1").id, quantity: 8 },
  });
  const longRoom = await createPlace(api, {
    kind: "room",
    name: `Long named workshop room ${id}`,
  });
  const longShelf = await createPlace(api, {
    kind: "shelf",
    name: `Shelf with a long name ${id}`,
    parentId: longRoom.id,
  });
  const longBox = await createBox(api, {
    name: "Box 02",
    rows: 1,
    cols: 2,
    parentId: longShelf.id,
  });
  const long = await createItem(api, {
    name: `Long path ${id}`,
    placement: { locationId: cell(longBox, "B1").id, quantity: 8 },
  });
  return { short, long, id };
}

async function checkCrumb(
  nav: Locator,
  where: string,
  expectSameLine: boolean,
) {
  await expect(nav).toBeVisible();
  const found = await measureCrumb(nav);
  expect(found.links.length, `${where}: links`).toBeGreaterThanOrEqual(3);
  expect(found.pairs.length, `${where}: slashes`).toBeGreaterThanOrEqual(3);
  const same = found.pairs.filter((p) => p.sameLine);
  if (expectSameLine) {
    expect(same.length, `${where}: slashes on one line`).toBe(
      found.pairs.length,
    );
  }
  for (const pair of same) {
    // The same visible space either side of the slash, and not a hair of it.
    expect(
      Math.abs(pair.left - pair.right),
      `${where}: "${pair.text}" has ${pair.left} px before the slash and ${pair.right} px after`,
    ).toBeLessThanOrEqual(1);
    expect(pair.left, `${where}: "${pair.text}"`).toBeGreaterThanOrEqual(8);
  }
  // Every link is a 44 x 44 px target of its own.
  for (const link of await nav.locator("a").all()) {
    const hit = await targetMisses(link);
    expect(hit.height, `${where}: "${hit.name}" height`).toBeGreaterThanOrEqual(
      44,
    );
    expect(hit.misses, `${where}: "${hit.name}" target`).toEqual([]);
  }
  expect(
    found.overflow,
    `${where}: the page scrolls sideways`,
  ).toBeLessThanOrEqual(0);
}

for (const width of [320, 390]) {
  test(`${width} px: the same space either side of every slash, a one-letter name and a long one, and every link a 44 x 44 px target`, async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    const { short, long } = await makeItems(app.api, width === 320 ? "M" : "N");
    await page.setViewportSize({ width, height: 800 });
    await app.visit(`/i/${short.code}`);
    await checkCrumb(
      page.locator('nav[aria-label^="Location"]').first(),
      `${width} px, one-letter names`,
      true,
    );
    await app.visit(`/i/${long.code}`);
    await checkCrumb(
      page.locator('nav[aria-label^="Location"]').first(),
      `${width} px, long names`,
      false,
    );
  });
}

test.describe("desktop, 1440 px", () => {
  test.use({
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
    viewport: { width: 1440, height: 900 },
  });

  test("the item page and the detail panel keep the same space either side of every slash, and every link a 44 x 44 px target", async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    const { short, long } = await makeItems(app.api, "H");
    await app.visit(`/i/${short.code}`);
    await checkCrumb(
      page.locator('nav[aria-label^="Location"]').first(),
      "1440 px item page, one-letter names",
      true,
    );
    await app.visit(`/i/${long.code}`);
    await checkCrumb(
      page.locator('nav[aria-label^="Location"]').first(),
      "1440 px item page, long names",
      false,
    );
    // The detail panel, docked beside the table.
    await app.visit(
      `/inventory?q=${encodeURIComponent(short.name)}&item=${short.code}`,
    );
    const aside = page.getByRole("complementary", {
      name: new RegExp(short.name),
    });
    await expect(aside).toBeVisible();
    await checkCrumb(
      aside.locator('nav[aria-label^="Location"]').first(),
      "1440 px panel, one-letter names",
      true,
    );
  });
});
