import type { Locator, Page } from "@playwright/test";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";

/**
 * Flow 22: more small faults found on real screens, each measured with the
 * boxes the browser lays out. Every check here failed before its fix:
 *
 * - the desktop inventory table cut "Garage / Wall rack +1" while it still showed
 *   Material and Code (it now gives those up before it cuts a place);
 * - an item row on a place page had its LOW chip lying over the place chip at
 *   320 px, and its spec cut at 390 px;
 * - a row for one place of an item kept in two places said LOW although the
 *   item, as a whole, is not low;
 * - the Inventory page with the detail panel docked was 12 px taller than the
 *   window (and a tall panel made it taller still), and the docked panel ended
 *   24 px above the bottom of the window, leaving a strip under it;
 * - the first breadcrumb link's text started to the right of the text around it.
 */

type Rect = { l: number; r: number; t: number; b: number };

const overlap = (a: Rect, b: Rect) =>
  a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;

/** A short unique place name that keeps the path as short as "Garage / Wall rack". */
function shortName(prefix: string): string {
  return `${prefix}${tag().slice(-3)}`;
}

/** A room name as long as "Garage": six characters, unique. */
function garageName(): string {
  return shortName("Gar");
}

test.describe("desktop, 1440 px", () => {
  // The phone project is touch and mobile; a desktop window is neither.
  test.use({
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
    viewport: { width: 1440, height: 900 },
  });

  /** Where the first row's place sits in the table, and how wide Name is. */
  async function placeOf(page: Page, name: string) {
    const table = page.getByRole("table", { name: "Inventory" });
    await expect(table).toBeVisible();
    const row = table.getByRole("row").filter({ hasText: name });
    await expect(row).toBeVisible();
    return {
      table: await table.locator("xpath=..").evaluate((el) => ({
        scroll: el.scrollWidth - el.clientWidth,
        width: el.clientWidth,
      })),
      place: await row
        .locator("[title]")
        .first()
        .evaluate((el) => ({
          text: el.textContent,
          cut: el.scrollWidth - el.clientWidth,
        })),
      more: await row.getByText("+1", { exact: true }).boundingBox(),
      nameWidth: await table
        .getByRole("columnheader", { name: "Name" })
        .evaluate((el) => el.getBoundingClientRect().width),
      // The full set shows Material and Code; the condensed set drops both.
      material: await table
        .getByRole("columnheader", { name: "Material" })
        .isVisible(),
      code: await table.getByRole("columnheader", { name: "Code" }).isVisible(),
    };
  }

  test("the table gives up Material and Code before it cuts a place: 'Garage / Wall rack +1' shows whole at every width, with the panel docked or not", async ({
    app,
    page,
  }) => {
    const id = tag();
    const name = `Wall plug ${id}`;
    await app.signIn("/inventory");
    // "<room> / Wall rack": 18 characters, as long as "Garage / Wall rack".
    const room = await createPlace(app.api, {
      kind: "room",
      name: garageName(),
    });
    const rack = await createPlace(app.api, {
      kind: "shelf",
      name: "Wall rack",
      parentId: room.id,
    });
    const bench = await createPlace(app.api, {
      kind: "shelf",
      name: "Bench",
      parentId: room.id,
    });
    const item = await createItem(app.api, {
      name,
      spec: "6 mm",
      material: "Nylon",
      minQty: 10,
      placement: { locationId: rack.id, quantity: 40 },
    });
    await app.api.post("/api/v1/stock/adjust", {
      itemId: item.id,
      locationId: bench.id,
      delta: 5,
      reason: "receive",
    });

    const seen: string[] = [];
    for (const width of [1024, 1180, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      for (const withPanel of [false, true]) {
        await app.visit(
          `/inventory?q=${encodeURIComponent(name)}${withPanel ? `&item=${item.code}` : ""}`,
        );
        const found = await placeOf(page, name);
        const where = `${width} px ${withPanel ? "with" : "without"} the panel`;
        seen.push(
          `${where}: ${found.table.width} px of table, ${found.material ? "seven columns" : "condensed"}`,
        );
        expect(found.table.scroll, `${where}: the table scrolls sideways`).toBe(
          0,
        );
        expect(found.more, `${where}: no "+1"`).not.toBeNull();
        expect(found.place.text, where).toContain("Wall rack");
        // The place is whole, in whichever set is shown.
        expect(
          found.place.cut,
          `${where}: "${found.place.text}" is cut by ${found.place.cut} px (${found.table.width} px of table, Material ${found.material ? "shown" : "hidden"})`,
        ).toBeLessThanOrEqual(0);
        // Material and Code go together, and Name keeps its minimum.
        expect(found.material, `${where}: Material and Code differ`).toBe(
          found.code,
        );
        expect(found.nameWidth, `${where}: Name`).toBeGreaterThanOrEqual(199);
      }
    }
    // Both sets were met on the way: the rule is in use, not only the wide case.
    expect(seen.some((line) => line.endsWith("seven columns"))).toBe(true);
    expect(seen.some((line) => line.endsWith("condensed"))).toBe(true);

    // The case the report is about: 1180 px, no panel, 890 px of table: the
    // seven columns need 890 px for this place, so Material and Code are gone
    // (the table is condensed under the next fixed step, 920 px).
    await page.setViewportSize({ width: 1180, height: 900 });
    await app.visit(`/inventory?q=${encodeURIComponent(name)}`);
    const report = await placeOf(page, name);
    expect(report.table.width).toBeLessThan(920);
    expect(report.material, "Material at 890 px of table").toBe(false);
    expect(report.code, "Code at 890 px of table").toBe(false);
    expect(
      report.place.cut,
      `"${report.place.text}" is cut`,
    ).toBeLessThanOrEqual(0);
    // And as soon as the table has the room, the seven columns are back.
    await page.setViewportSize({ width: 1440, height: 900 });
    await app.visit(`/inventory?q=${encodeURIComponent(name)}`);
    const wide = await placeOf(page, name);
    expect(wide.table.width).toBeGreaterThan(1000);
    expect(wide.material, "Material at 1440 px without the panel").toBe(true);
    expect(wide.code).toBe(true);
    expect(wide.place.cut).toBeLessThanOrEqual(0);
  });

  test("a place longer than even the condensed set holds is cut, its +1 never, and the wide table shows it whole", async ({
    app,
    page,
  }) => {
    const id = tag();
    const name = `Long place tool ${id}`;
    await app.signIn("/inventory");
    const room = await createPlace(app.api, {
      kind: "room",
      name: garageName(),
    });
    const drawer = await createPlace(app.api, {
      kind: "drawer",
      name: `Drawer for the long things on the far bench ${id}`,
      parentId: room.id,
    });
    const other = await createPlace(app.api, {
      kind: "drawer",
      name: "Spare",
      parentId: room.id,
    });
    const item = await createItem(app.api, {
      kind: "tool",
      name,
      placement: { locationId: drawer.id, quantity: 3 },
    });
    await app.api.post("/api/v1/stock/adjust", {
      itemId: item.id,
      locationId: other.id,
      delta: 1,
      reason: "receive",
    });
    // 1440 px with the panel: 736 px of table. The condensed set holds 212 px of place.
    await page.setViewportSize({ width: 1440, height: 900 });
    await app.visit(
      `/inventory?q=${encodeURIComponent(name)}&item=${item.code}`,
    );
    const narrow = await placeOf(page, name);
    expect(narrow.material).toBe(false);
    expect(narrow.place.cut, "cut in the narrow table").toBeGreaterThan(0);
    expect(narrow.more, "the +1").not.toBeNull();
    expect(narrow.table.scroll).toBe(0);
    expect(narrow.nameWidth).toBeGreaterThanOrEqual(199);
    // 1920 px without the panel: 1616 px of table, room for the whole of it.
    await page.setViewportSize({ width: 1920, height: 900 });
    await app.visit(`/inventory?q=${encodeURIComponent(name)}`);
    const wide = await placeOf(page, name);
    expect(wide.material).toBe(true);
    expect(wide.place.cut, "cut in the wide table").toBeLessThanOrEqual(0);
    expect(wide.more).not.toBeNull();
    expect(wide.table.scroll).toBe(0);
  });

  test("the Inventory page with the panel docked is as tall as the window, not 12 px taller, and the panel's surface runs to the window's bottom edge", async ({
    app,
    page,
  }) => {
    const id = tag();
    const name = `Tall window part ${id}`;
    await app.signIn("/inventory");
    const item = await createItem(app.api, { name, minQty: 5 });
    const heights = () =>
      page.evaluate(() => ({
        document: document.documentElement.scrollHeight,
        window: window.innerHeight,
      }));
    /**
     * Where the panel ends, and what is drawn on its surface along the bottom of
     * the window: the element at a point 2 px above the bottom edge, at the
     * panel's middle and at both of its sides, must be the panel or inside it
     * (a strip of page background under it would be something else).
     */
    const panelBottom = async (aside: ReturnType<Page["getByRole"]>) => {
      const box = await aside.boundingBox();
      if (!box) throw new Error("the panel has no box");
      const covered = await aside.evaluate((el) => {
        const edge = el.getBoundingClientRect();
        const y = window.innerHeight - 2;
        return [edge.left + 2, edge.left + edge.width / 2, edge.right - 2].map(
          (x) => {
            const at = document.elementFromPoint(x, y);
            return at !== null && el.contains(at);
          },
        );
      });
      return { bottom: box.y + box.height, covered };
    };

    // A list of one row, so the content is shorter than the window.
    for (const size of [
      { width: 1440, height: 900 },
      { width: 1440, height: 1100 },
      { width: 1440, height: 1606 },
    ]) {
      await page.setViewportSize(size);
      await app.visit(`/inventory?q=${encodeURIComponent(name)}`);
      await expect(
        page.getByRole("table", { name: "Inventory" }),
      ).toBeVisible();
      const without = await heights();
      expect(without.document, `no panel at ${size.height} px`).toBe(
        without.window,
      );

      await app.visit(
        `/inventory?q=${encodeURIComponent(name)}&item=${item.code}`,
      );
      const aside = page.getByRole("complementary", {
        name: new RegExp(name),
      });
      await expect(aside).toBeVisible();
      const withPanel = await heights();
      expect(withPanel.document, `panel docked at ${size.height} px`).toBe(
        withPanel.window,
      );
      // The panel's surface reaches the bottom of the window: no strip under it.
      const found = await panelBottom(aside);
      expect(
        Math.abs(found.bottom - size.height),
        `the panel ends at ${found.bottom}, the window at ${size.height}`,
      ).toBeLessThanOrEqual(0.5);
      expect(found.covered, `bottom edge at ${size.height} px`).toEqual([
        true,
        true,
        true,
      ]);
    }

    // A panel taller than the window scrolls inside itself; the page stays put,
    // and the panel still runs to the bottom edge.
    await page.setViewportSize({ width: 1440, height: 700 });
    await app.visit(
      `/inventory?q=${encodeURIComponent(name)}&item=${item.code}`,
    );
    const aside = page.getByRole("complementary", { name: new RegExp(name) });
    await expect(aside).toBeVisible();
    const short = await heights();
    expect(short.document).toBe(short.window);
    expect(
      await aside.evaluate((el) => el.scrollHeight > el.clientHeight),
    ).toBe(true);
    const tall = await panelBottom(aside);
    expect(Math.abs(tall.bottom - 700)).toBeLessThanOrEqual(0.5);
    expect(tall.covered).toEqual([true, true, true]);
  });

  test("below 1440 px the panel laid over the list and its scrim run to the bottom edge of the window, with no strip of page background under them", async ({
    app,
    page,
  }) => {
    const id = tag();
    const name = `Overlay part ${id}`;
    await app.signIn("/inventory");
    const item = await createItem(app.api, { name, minQty: 5 });
    for (const size of [
      { width: 1024, height: 700 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(size);
      await app.visit(
        `/inventory?q=${encodeURIComponent(name)}&item=${item.code}`,
      );
      const aside = page.getByRole("complementary", {
        name: new RegExp(name),
      });
      await expect(aside).toBeVisible();
      const found = await aside.evaluate((el) => {
        const edge = el.getBoundingClientRect();
        const y = window.innerHeight - 2;
        const under = (x: number) => document.elementFromPoint(x, y);
        // The scrim is the aria-hidden layer behind the panel: look at 300 px,
        // right of the 240 px sidebar and left of the panel, over the list.
        const scrim = under(300);
        return {
          panelBottom: edge.bottom,
          panel: [
            edge.left + 2,
            edge.left + edge.width / 2,
            edge.right - 2,
          ].map((x) => {
            const at = under(x);
            return at !== null && el.contains(at);
          }),
          scrimBottom: scrim?.getBoundingClientRect().bottom ?? null,
          scrimHidden: scrim?.getAttribute("aria-hidden") ?? null,
          document: document.documentElement.scrollHeight,
          window: window.innerHeight,
        };
      });
      const where = `${size.width} x ${size.height}`;
      expect(found.panelBottom, `${where}: the panel ends`).toBeCloseTo(
        size.height,
        0,
      );
      expect(found.panel, `${where}: the panel's bottom edge`).toEqual([
        true,
        true,
        true,
      ]);
      // What lies along the bottom edge beside the panel is the scrim, which
      // reaches the bottom too: not the page background.
      expect(found.scrimHidden, `${where}: the scrim covers the edge`).toBe(
        "true",
      );
      expect(found.scrimBottom, `${where}: the scrim ends`).toBeCloseTo(
        size.height,
        0,
      );
      expect(found.document, `${where}: the page is not taller`).toBe(
        found.window,
      );
    }
  });

  test("a place page and the printer settings are as tall as the window too", async ({
    app,
    page,
  }) => {
    await app.signIn("/places");
    const room = await createPlace(app.api, {
      kind: "room",
      name: shortName("Empty "),
    });
    // Each page in a window taller than its content, measured once the content
    // is there: a page streams in after the load event, so measuring at once
    // would measure its placeholder. With a printer set up (an earlier spec
    // adds one) the printer settings are about 2,900 px tall, so their window
    // is taller still.
    const pages = [
      {
        path: `/places/${room.code}`,
        height: 1606,
        ready: page.getByText("Nothing here yet"),
      },
      {
        path: "/settings/printer",
        height: 4000,
        ready: page.getByText(/^(Connection|Add a printer)$/).first(),
      },
    ];
    for (const { path, height, ready } of pages) {
      await page.setViewportSize({ width: 1440, height });
      await app.visit(path);
      await expect(ready, `${path}: its content`).toBeVisible();
      const found = await page.evaluate(() => ({
        document: document.documentElement.scrollHeight,
        window: window.innerHeight,
      }));
      expect(found.document, path).toBe(found.window);
    }
    // And the empty place at the common 1440 x 900.
    await page.setViewportSize({ width: 1440, height: 900 });
    await app.visit(`/places/${room.code}`);
    await expect(page.getByText("Nothing here yet")).toBeVisible();
    const common = await page.evaluate(() => ({
      document: document.documentElement.scrollHeight,
      window: window.innerHeight,
    }));
    expect(common.document).toBe(common.window);
  });
});

test.describe("item rows on a place page", () => {
  test("a place row of an item that is not low overall carries no LOW chip, and one that is low does", async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/inventory");
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Office ${id}`,
    });
    const first = await createPlace(app.api, {
      kind: "shelf",
      name: "Shelf A",
      parentId: room.id,
    });
    const second = await createPlace(app.api, {
      kind: "shelf",
      name: "Shelf B",
      parentId: room.id,
    });
    // 132 in one place and 10 in the other, minimum 20: not low as a whole.
    const inserts = await createItem(app.api, {
      name: `Heat-set insert ${id}`,
      spec: "M3×5×4",
      minQty: 20,
      placement: { locationId: first.id, quantity: 132 },
    });
    await app.api.post("/api/v1/stock/adjust", {
      itemId: inserts.id,
      locationId: second.id,
      delta: 10,
      reason: "receive",
    });
    // Low as a whole (4 and 6 against 20): every row of it says so.
    const nuts = await createItem(app.api, {
      name: `Hex nut ${id}`,
      spec: "M4",
      minQty: 20,
      placement: { locationId: second.id, quantity: 4 },
    });
    await app.api.post("/api/v1/stock/adjust", {
      itemId: nuts.id,
      locationId: first.id,
      delta: 6,
      reason: "receive",
    });

    await app.visit(`/places/${second.code}`);
    const insertRow = page.getByRole("link", {
      name: new RegExp(`Heat-set insert ${id}`),
    });
    await expect(insertRow).toBeVisible();
    // The quantity shown is the one in this place ...
    await expect(insertRow).toContainText("10");
    // ... and the state is the item's: in stock, not low.
    await expect(insertRow.getByLabel("In stock")).toBeVisible();
    await expect(insertRow).not.toContainText(/low/i);
    const nutRow = page.getByRole("link", {
      name: new RegExp(`Hex nut ${id}`),
    });
    await expect(nutRow).toContainText("Low · min 20");

    // The same agreement as Inventory's own low-stock list.
    await app.visit(`/inventory?filter=low&q=${encodeURIComponent(id)}`);
    await expect(page.getByText(`Hex nut ${id}`).first()).toBeVisible();
    await expect(page.getByText(`Heat-set insert ${id}`)).toHaveCount(0);
  });

  test("a compartment of a box says what its item says, not what this compartment holds", async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/inventory");
    const box = await createBox(app.api, {
      name: `Box ${id}`,
      rows: 1,
      cols: 2,
    });
    const item = await createItem(app.api, {
      name: `Spacer ${id}`,
      spec: "M3×5",
      minQty: 20,
      placement: { locationId: cell(box, "A1").id, quantity: 132 },
    });
    await app.api.post("/api/v1/stock/adjust", {
      itemId: item.id,
      locationId: cell(box, "B1").id,
      delta: 10,
      reason: "receive",
    });
    await app.visit(`/places/${box.box.code}`);
    // The summary line of the box counts parts, not stock rows: one spacer in
    // two compartments is one part, and it is not low.
    await expect(page.getByText(/^1 part$/)).toBeVisible();
    await expect(page.getByText(/2 parts/)).toHaveCount(0);
    await app.visit(`/places/${box.box.code}?cell=B1`);
    await expect(page.getByText(`Spacer ${id}`).first()).toBeVisible();
    await expect(page.getByText(/low · min/i)).toHaveCount(0);
  });

  test("a low part kept in two compartments of a box is one part and one low, as the Places tree and the shelf say", async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/inventory");
    const shelf = await createPlace(app.api, {
      kind: "shelf",
      name: `Shelf ${id}`,
    });
    const box = await createBox(app.api, {
      name: `Box ${id}`,
      rows: 1,
      cols: 2,
      parentId: shelf.id,
    });
    // Low as a whole (4 and 2 against 20), in two compartments of one box.
    const item = await createItem(app.api, {
      name: `Spacer ${id}`,
      minQty: 20,
      placement: { locationId: cell(box, "A1").id, quantity: 4 },
    });
    await app.api.post("/api/v1/stock/adjust", {
      itemId: item.id,
      locationId: cell(box, "B1").id,
      delta: 2,
      reason: "receive",
    });

    await app.visit(`/places/${box.box.code}`);
    await expect(
      page.getByText("1 part · 1 low", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/2 parts|2 low/)).toHaveCount(0);

    // The shelf's page, beside it, says the same of the box.
    await app.visit(`/places/${shelf.code}`);
    const row = page
      .getByRole("link", { name: new RegExp(`Box ${id}`) })
      .filter({ visible: true })
      .first();
    await expect(row).toContainText("1 item · 1 low");
    await expect(row).not.toContainText(/2 items|2 low/);

    // And so does the Places tree.
    await app.visit("/places");
    await expect(
      page
        .getByRole("link", { name: new RegExp(`Organiser box Box ${id}`) })
        .first(),
    ).toContainText("1 item · 1 low");
  });

  for (const width of [320, 390]) {
    test(`${width} px: nothing in an item row overlaps, and the spec is whole`, async ({
      app,
      page,
    }) => {
      const id = tag();
      await app.signIn("/inventory");
      const room = await createPlace(app.api, {
        kind: "room",
        name: `Workshop ${id}`,
      });
      const item = await createItem(app.api, {
        name: `Heat-set insert ${id}`,
        spec: "608-2RS M2×3.5×4",
        material: "Brass",
        minQty: 50,
        placement: { locationId: room.id, quantity: 6 },
      });
      await page.setViewportSize({ width, height: 800 });
      await app.visit(`/places/${room.code}`);
      const row = page.getByRole("link", { name: new RegExp(item.name) });
      await expect(row).toBeVisible();
      await expect(row).toContainText("Low · min 50");

      const parts = await row.evaluate((a) => {
        const rect = (el: Element | null) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { l: b.left, r: b.right, t: b.top, b: b.bottom };
        };
        const find = (text: string) =>
          [...a.querySelectorAll("span")].find(
            (s) => s.children.length === 0 && s.textContent?.trim() === text,
          ) ?? null;
        const spec = find("608-2RS M2×3.5×4");
        const chip = a.querySelector(".type-code");
        const low = [...a.querySelectorAll("span")].find(
          (s) => s.textContent === "Low · min 50",
        );
        const column = a.lastElementChild;
        const text = a.querySelector(":scope > span");
        const own = (el: Element | null) =>
          el
            ? {
                cut: el.scrollWidth - el.clientWidth,
                ellipsis: getComputedStyle(el).textOverflow === "ellipsis",
              }
            : null;
        return {
          row: rect(a),
          spec: rect(spec),
          specOwn: own(spec),
          chip: rect(chip),
          low: rect(low ?? null),
          column: rect(column),
          text: rect(text),
        };
      });
      for (const key of ["row", "spec", "chip", "low", "column", "text"]) {
        expect(parts[key as keyof typeof parts], key).not.toBeNull();
      }
      const r = (k: "row" | "spec" | "chip" | "low" | "column" | "text") =>
        parts[k] as Rect;
      // The state column (glyph, quantity, LOW chip) lies clear of everything in the text column.
      expect(overlap(r("low"), r("chip")), "LOW chip over the place chip").toBe(
        false,
      );
      expect(overlap(r("low"), r("spec")), "LOW chip over the spec").toBe(
        false,
      );
      expect(overlap(r("spec"), r("chip")), "spec over the place chip").toBe(
        false,
      );
      expect(
        overlap(r("column"), r("chip")),
        "state column over the place chip",
      ).toBe(false);
      expect(
        overlap(r("column"), r("spec")),
        "state column over the spec",
      ).toBe(false);
      // Everything stays inside the row, and the text column stops where the state column starts.
      for (const key of ["chip", "spec", "low"] as const) {
        expect(r(key).r, `${key} leaves the row`).toBeLessThanOrEqual(
          r("row").r + 0.5,
        );
      }
      expect(r("text").r).toBeLessThanOrEqual(r("column").l + 0.5);
      expect(r("chip").r).toBeLessThanOrEqual(r("text").r + 0.5);
      // The spec is whole: no ellipsis, nothing hidden.
      expect(parts.specOwn).toEqual({ cut: 0, ellipsis: false });
    });
  }
});

/**
 * Whether the 44 x 44 px target of a link is its own: the element under the
 * pointer at the target's four edges (1 px inside) and middle is the link, or
 * something inside it. The target is centred on the text, at least 44 px wide
 * and the height of the link's box (44 px). Returns what missed.
 */
async function targetHits(link: Locator) {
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
      ["bottom-right", right, bottom],
    ];
    const misses = points
      .filter(([, x, y]) => {
        const at = document.elementFromPoint(x, y);
        return !(at && a.contains(at));
      })
      .map(([name]) => name);
    return { name: a.textContent, misses, height: box.height, width };
  });
}

for (const width of [320, 390]) {
  test(`${width} px: the first breadcrumb link's text starts at the card's content edge`, async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/inventory");
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Den ${id}`,
    });
    const shelf = await createPlace(app.api, {
      kind: "shelf",
      name: "Shelf",
      parentId: room.id,
    });
    const item = await createItem(app.api, {
      name: `Crumb part ${id}`,
      placement: { locationId: shelf.id, quantity: 8 },
    });
    await page.setViewportSize({ width, height: 800 });
    await app.visit(`/i/${item.code}`);

    const nav = page.locator('nav[aria-label^="Location"]').first();
    await expect(nav).toBeVisible();
    const first = nav.locator("a").first();
    const edges = await first.evaluate((a) => {
      const range = document.createRange();
      range.selectNodeContents(a);
      const card = a.closest("section");
      const style = card ? getComputedStyle(card) : null;
      const box = card?.getBoundingClientRect();
      return {
        link: a.getBoundingClientRect(),
        text: range.getBoundingClientRect().left,
        content:
          box && style
            ? box.left +
              Number.parseFloat(style.borderLeftWidth) +
              Number.parseFloat(style.paddingLeft)
            : null,
      };
    });
    expect(edges.content).not.toBeNull();
    expect(
      Math.abs(edges.text - (edges.content ?? 0)),
      `the link's text starts at ${edges.text}, the card's content at ${edges.content}`,
    ).toBeLessThanOrEqual(1);
    // Still a 44 x 44 px target: measured with the element under the pointer
    // at the target's edges, since the link's own box is only as wide as its text.
    const hits = await targetHits(first);
    expect(hits.misses, `"${hits.name}" target`).toEqual([]);
    await app.check();
  });
}
