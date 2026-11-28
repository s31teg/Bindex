import type { Page } from "@playwright/test";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";
import { choosePlace, mapCells, startsWith } from "./support/ui";

/**
 * Flow 50: what a used compartment shows in the map, in words.
 *
 * A used cell names what it holds: the size first (the big line of the printed
 * label), the item's name under it and the quantity on the third line, with no
 * in-stock mark. Each cell is its own container, so a cell too narrow for the
 * name shows the size alone, and the size may take two lines (broken before a
 * ×). The owner's own case is Box 01, "Screws & Nuts", 5 x 5, with Hex Nut M3 x
 * 20 in A5, on a 375 px phone in the dark theme: the cell reads M3 / Hex Nut /
 * 20. At 320 px a 5-column box shows sizes only, the low glyph stays before a
 * low number, and nothing a cell holds runs out of its box.
 */

type CellFacts = {
  id: string;
  lines: string[];
  /** How many 16 px lines the size takes (0 when the cell has no size line). */
  sizeRows: number;
  overflowX: number;
  overflowY: number;
  width: number;
  height: number;
};

/** What each cell of the map shows, line by line, and by how much it overflows its own box. */
async function cellFacts(page: Page): Promise<CellFacts[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-map-cell]")].map((el) => {
      const box = el.getBoundingClientRect();
      // innerText follows what is displayed: a hidden name line is not in it.
      const lines = el.innerText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      // The size is the first bold code line of the cell.
      const size = el.querySelector<HTMLElement>(".type-code.font-bold");
      return {
        id: el.dataset.cellId ?? "",
        lines,
        sizeRows: size
          ? Math.round(size.getBoundingClientRect().height / 16)
          : 0,
        overflowX: el.scrollWidth - el.clientWidth,
        overflowY: el.scrollHeight - el.clientHeight,
        width: box.width,
        height: box.height,
      };
    }),
  );
}

/**
 * The box of the owner's screenshot: Box 01, "Screws & Nuts", 5 x 5, Hex Nut
 * M3 x 20 in A5. In a room of its own, because a name is unique where it is.
 */
async function ownersBox(app: Parameters<typeof createBox>[0]) {
  const room = await createPlace(app, { kind: "room", name: `Room ${tag()}` });
  const box = await createBox(app, {
    name: "Box 01",
    rows: 5,
    cols: 5,
    notes: "Screws & Nuts",
    parentId: room.id,
  });
  await createItem(app, {
    name: "Hex Nut",
    spec: "M3",
    placement: { locationId: cell(box, "A5").id, quantity: 20 },
  });
  return box;
}

test.describe("phone 375, dark: the owner's Box 01", () => {
  test.use({
    colorScheme: "dark",
    viewport: { width: 375, height: 812 },
  });

  test("A5 reads M3, Hex Nut, 20; no cell overflows; the key has no Occupied", async ({
    app,
    page,
  }) => {
    await app.signIn("/places");
    const box = await ownersBox(app.api);
    await app.visit(`/places/${box.box.code}`);
    await expect(mapCells(page)).toHaveCount(25);

    const a5 = page.getByRole("button", { name: startsWith("A5,") });
    await expect(a5).toHaveAccessibleName(/^A5, Hex Nut M3, 20 left/);
    const facts = await cellFacts(page);
    const mine = facts.find((c) => c.id === cell(box, "A5").id);
    // The part has a picture (design-spec amendment 30): the strip stands where the name was.
    expect(mine?.lines).toEqual(["M3", "20"]);
    await expect(a5.locator("img[data-part-picture]")).toHaveCount(1);

    // No in-stock mark in the cell.
    await expect(a5.locator("svg")).toHaveCount(0);

    // Nothing runs out of its cell, and every cell is a target of 44 px or more.
    for (const c of facts) {
      expect(
        c.overflowX,
        `cell ${c.id} overflows sideways`,
      ).toBeLessThanOrEqual(0);
      expect(c.overflowY, `cell ${c.id} overflows down`).toBeLessThanOrEqual(0);
      expect(c.width, `cell ${c.id} width`).toBeGreaterThanOrEqual(44);
      expect(c.height, `cell ${c.id} height`).toBeGreaterThanOrEqual(44);
    }
    // A used cell is 60 px tall.
    expect(mine?.height).toBeGreaterThanOrEqual(59.5);

    // The key: Empty, Low, Out, Selected, and no Occupied.
    const key = page.getByRole("list", { name: "Key" });
    await expect(key.getByRole("listitem")).toHaveText([
      "Empty",
      "Low",
      "Out",
      "Selected",
    ]);
    await expect(key).not.toContainText("Occupied");

    // The map does not scroll sideways for 5 columns.
    const scrolls = await page
      .getByRole("group", { name: /compartments$/ })
      .evaluate((group) => {
        const frame = group.firstElementChild as HTMLElement;
        return frame.scrollWidth > frame.clientWidth + 1;
      });
    expect(scrolls).toBe(false);
  });

  test("the words follow the state: low and out keep a glyph, several items say so, a part without a size shows its name", async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/places");
    const box = await createBox(app.api, {
      name: `Words ${id}`,
      rows: 3,
      cols: 5,
    });
    await createItem(app.api, {
      name: "Socket Head Cap Screw",
      spec: "M3×10",
      minQty: 10,
      placement: { locationId: cell(box, "A1").id, quantity: 6 },
    });
    await createItem(app.api, {
      name: "BHCS Machine Screw",
      spec: "M4×10",
      minQty: 10,
      placement: { locationId: cell(box, "B1").id, quantity: 0 },
    });
    await createItem(app.api, {
      name: "Compression Spring",
      placement: { locationId: cell(box, "C1").id, quantity: 4 },
    });
    await createItem(app.api, {
      name: "Hex Nut",
      spec: "M5",
      placement: { locationId: cell(box, "D1").id, quantity: 30 },
    });
    await createItem(app.api, {
      name: "Washer",
      spec: "M5",
      placement: { locationId: cell(box, "D1").id, quantity: 50 },
    });
    await app.visit(`/places/${box.box.code}`);
    await expect(mapCells(page)).toHaveCount(15);

    const facts = await cellFacts(page);
    const lines = (name: string) =>
      facts.find((c) => c.id === cell(box, name).id)?.lines;

    // Low: the glyph (named, so not colour alone) before the number.
    const low = page.getByRole("button", { name: startsWith("A1,") });
    await expect(low).toHaveAccessibleName(
      "A1, Socket Head Cap Screw M3×10, 6 left, low",
    );
    await expect(low.getByRole("img", { name: "Low stock" })).toBeVisible();
    expect(lines("A1")?.[0]).toBe("M3×10");
    expect(lines("A1")?.at(-1)).toBe("6");

    // Out: the empty-bin glyph and a 0.
    const out = page.getByRole("button", { name: startsWith("B1,") });
    await expect(out).toHaveAccessibleName("B1, BHCS Machine Screw M4×10, out");
    await expect(out.getByRole("img", { name: "Out of stock" })).toBeVisible();
    expect(lines("B1")?.at(-1)).toBe("0");

    // No size: the name is the words, first word then the rest.
    expect(lines("C1")).toEqual(["Compression", "Spring", "4"]);

    // Two items: the first size with +1, "2 items", no quantity.
    const two = page.getByRole("button", { name: startsWith("D1,") });
    await expect(two).toHaveAccessibleName(
      "D1, 2 items: Hex Nut M5, Washer M5, occupied",
    );
    expect(lines("D1")?.join(" ")).toMatch(/^M5\s*\+1/);
    expect(lines("D1")).toContain("2 items");

    for (const c of facts) {
      expect(
        c.overflowX,
        `cell ${c.id} overflows sideways`,
      ).toBeLessThanOrEqual(0);
      expect(c.overflowY, `cell ${c.id} overflows down`).toBeLessThanOrEqual(0);
    }
  });

  test("the place picker's map shows the same words as the box page, as far as its own width holds them", async ({
    app,
    page,
  }) => {
    await app.signIn("/places");
    const box = await ownersBox(app.api);
    const a5 = cell(box, "A5").id;
    const wordsOf = async () =>
      (await cellFacts(page)).find((c) => c.id === a5)?.lines;

    /** The A5 cell of the box page, then of the picker after choosing the box. */
    const both = async () => {
      await app.visit(`/places/${box.box.code}`);
      await expect(mapCells(page)).toHaveCount(25);
      const onPage = await wordsOf();
      await app.visit("/inventory/new");
      await choosePlace(page, {
        label: "Place",
        search: box.box.code ?? "",
        result: "Organiser box Box 01",
      });
      await expect(
        page.getByRole("group", { name: /compartments$/ }),
      ).toBeVisible();
      return { onPage, inPicker: await wordsOf() };
    };

    // A Hex Nut M3 has a picture, which needs less room than a name (36 px
    // inside the cell, a name 48): the picker's cells at 375 px, a few pixels
    // narrower than the box page's, show it as the box page does.
    let shown = await both();
    expect(shown.onPage).toEqual(["M3", "20"]);
    expect(shown.inPicker).toEqual(["M3", "20"]);

    // From a 430 px phone the picker's cells have room for the same words.
    await page.setViewportSize({ width: 430, height: 900 });
    shown = await both();
    expect(shown.onPage).toEqual(["M3", "20"]);
    expect(shown.inPicker).toEqual(shown.onPage);
  });
});

test.describe("phone 320, dark: sizes only, a low glyph, nothing cut", () => {
  test.use({
    colorScheme: "dark",
    viewport: { width: 320, height: 700 },
  });

  test("a 5 x 5 box with M3×10 low shows its size and the low glyph, and no name", async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/places");
    const box = await createBox(app.api, {
      name: `Narrow ${id}`,
      rows: 5,
      cols: 5,
    });
    await createItem(app.api, {
      name: "Socket Head Cap Screw",
      spec: "M3×10",
      minQty: 10,
      placement: { locationId: cell(box, "A1").id, quantity: 6 },
    });
    await createItem(app.api, {
      name: "Heat-Insert Nut",
      spec: "M3×5×4",
      placement: { locationId: cell(box, "B1").id, quantity: 132 },
    });
    await createItem(app.api, {
      name: "Hex Nut",
      spec: "M2×3.5×4",
      placement: { locationId: cell(box, "C1").id, quantity: 9 },
    });
    await app.visit(`/places/${box.box.code}`);
    await expect(mapCells(page)).toHaveCount(25);

    const facts = await cellFacts(page);
    const find = (name: string) =>
      facts.find((c) => c.id === cell(box, name).id);

    // M3×10 low: the size, the glyph before the number; the name is not there.
    const low = page.getByRole("button", { name: startsWith("A1,") });
    expect(find("A1")?.lines).toEqual(["M3×10", "6"]);
    await expect(low.getByRole("img", { name: "Low stock" })).toBeVisible();
    await expect(low.getByText("Socket Head Cap Screw")).toBeHidden();
    await expect(low).toHaveAccessibleName(/Socket Head Cap Screw M3×10/);

    // A longer size takes two lines, broken before a × (innerText does not
    // show a soft break, so the lines are counted from the size's height), and
    // shows no name.
    expect(find("B1")?.lines).toEqual(["M3×5×4", "132"]);
    expect(find("B1")?.sizeRows).toBe(2);
    expect(find("C1")?.lines).toEqual(["M2×3.5×4", "9"]);
    expect(find("C1")?.sizeRows).toBe(2);
    expect(find("A1")?.sizeRows).toBe(1);

    // The cells are as wide as the map allows, never narrower than 44 px, and
    // nothing in them runs out.
    for (const c of facts) {
      expect(
        c.overflowX,
        `cell ${c.id} overflows sideways`,
      ).toBeLessThanOrEqual(0);
      expect(c.overflowY, `cell ${c.id} overflows down`).toBeLessThanOrEqual(0);
      expect(c.width, `cell ${c.id} width`).toBeGreaterThanOrEqual(44);
      expect(c.height, `cell ${c.id} height`).toBeGreaterThanOrEqual(44);
    }
    // 5 columns still fit a 320 px phone without sideways scrolling.
    const scrolls = await page
      .getByRole("group", { name: /compartments$/ })
      .evaluate((group) => {
        const frame = group.firstElementChild as HTMLElement;
        return frame.scrollWidth > frame.clientWidth + 1;
      });
    expect(scrolls).toBe(false);
  });
});

test.describe("desktop width: names everywhere", () => {
  test.use({
    colorScheme: "dark",
    viewport: { width: 1280, height: 900 },
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
  });

  test("a 6 x 4 box shows size, name and quantity in every used cell, with 64 px rows", async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/places");
    const parent = await createPlace(app.api, {
      kind: "room",
      name: `Room ${id}`,
    });
    const box = await createBox(app.api, {
      name: `Wide ${id}`,
      rows: 4,
      cols: 6,
      parentId: parent.id,
    });
    await createItem(app.api, {
      name: "Heat-Insert Nut",
      spec: "M2×3.5×4",
      placement: { locationId: cell(box, "B1").id, quantity: 20 },
    });
    await app.visit(`/places/${box.box.code}`);
    await expect(mapCells(page)).toHaveCount(24);
    const found = (await cellFacts(page)).find(
      (c) => c.id === cell(box, "B1").id,
    );
    // The insert has a picture: the strip stands where the name was.
    expect(found?.lines).toEqual(["M2×3.5×4", "20"]);
    expect(found?.sizeRows).toBe(1);
    expect(found?.height).toBeGreaterThanOrEqual(63.5);
    expect(found?.overflowX).toBeLessThanOrEqual(0);
  });
});
