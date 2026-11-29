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
 * name shows the size alone, and the size may take two or three lines (set by
 * Bindex, broken only before a ×, at a space or after a hyphen, never inside a
 * number, and never cut while a cell can show it whole). The owner's own case is Box 01, "Screws & Nuts", 5 x 5, with Hex Nut M3 x
 * 20 in A5, on a 375 px phone in the dark theme: the cell reads M3 / Hex Nut /
 * 20. At 320 px a 5-column box shows sizes only, the low glyph stays before a
 * low number, and nothing a cell holds runs out of its box.
 */

type CellFacts = {
  id: string;
  lines: string[];
  /** The lines of the size that are shown, one string each (none when the cell has no size). */
  sizeLines: string[];
  /** How many lines the size takes (0 when the cell has no size line). */
  sizeRows: number;
  /** The shown size lines that are cut, drawn with an ellipsis or spill out of the cell's inside. */
  clipped: string[];
  /** The size's own type: the 12/16, 12/12 or 10/12 role of its first shown line. */
  sizeFace: string;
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
      // The size is set in lines of its own, each a block that never wraps; the
      // levels the cell is too narrow for are not displayed (no boxes at all).
      const sizeEls = [
        ...el.querySelectorAll<HTMLElement>(
          "[data-cell-size] .whitespace-nowrap",
        ),
      ].filter((line) => line.getClientRects().length > 0);
      const inner = {
        left: box.left + 4 - 0.6,
        right: box.right - 4 + 0.6,
      };
      const clipped = sizeEls
        .filter((line) => {
          const text = document.createRange();
          text.selectNodeContents(line);
          const rect = text.getBoundingClientRect();
          return (
            line.scrollWidth > line.clientWidth ||
            getComputedStyle(line).textOverflow === "ellipsis" ||
            rect.left < inner.left ||
            rect.right > inner.right
          );
        })
        .map((line) => line.textContent ?? "");
      return {
        id: el.dataset.cellId ?? "",
        lines,
        sizeLines: sizeEls.map((line) => line.textContent ?? ""),
        sizeRows: sizeEls.length,
        clipped,
        sizeFace: sizeEls[0]?.className ?? "",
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

    // A longer size takes two lines, broken before a × (each line is its own
    // block, so innerText lists them), and shows no name. M2×3.5×4 takes
    // three, the whole size in 38.8 px of cell (it used to be cut after ×3.5).
    expect(find("B1")?.lines).toEqual(["M3×5", "×4", "132"]);
    expect(find("B1")?.sizeRows).toBe(2);
    expect(find("C1")?.lines).toEqual(["M2", "×3.5", "×4", "9"]);
    expect(find("C1")?.sizeRows).toBe(3);
    expect(find("A1")?.sizeRows).toBe(1);
    for (const c of facts) expect(c.clipped, `cell ${c.id}`).toEqual([]);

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
    expect(found?.clipped).toEqual([]);
    expect(found?.height).toBeGreaterThanOrEqual(63.5);
    expect(found?.overflowX).toBeLessThanOrEqual(0);
  });
});

/**
 * A box of 4 rows with the sizes the owner's fault was about, each in stock,
 * low and out where it matters: M2×3.5×4 (the one that was cut), M3×5×4 and
 * M10×100. In a room of its own.
 */
async function sizesBox(app: Parameters<typeof createBox>[0], cols: number) {
  const id = tag();
  const room = await createPlace(app, { kind: "room", name: `Room ${id}` });
  const box = await createBox(app, {
    name: `Sizes ${id}`,
    rows: 4,
    cols,
    parentId: room.id,
  });
  const put = (name: string, spec: string, at: string, quantity: number) =>
    createItem(app, {
      name,
      spec,
      minQty: 20,
      placement: { locationId: cell(box, at).id, quantity },
    });
  await put("Heat-Insert Nut", "M2×3.5×4", "A1", 120);
  await put("Heat-Insert Low", "M2×3.5×4", "B1", 5);
  await put("Heat-Insert Out", "M2×3.5×4", "C1", 0);
  await put("Insert Nut", "M3×5×4", "A2", 132);
  await put("Insert Nut Low", "M3×5×4", "B2", 4);
  await put("Hex Bolt", "M10×100", "A3", 40);
  await put("Hex Bolt Out", "M10×100", "C3", 0);
  return box;
}

/** What a narrow cell shows of the three sizes: the whole size, on the lines the rule gives. */
async function expectWholeSizes(
  page: Page,
  box: Awaited<ReturnType<typeof sizesBox>>,
) {
  const facts = await cellFacts(page);
  const find = (name: string) => facts.find((c) => c.id === cell(box, name).id);
  const narrow: [string, string[], string][] = [
    ["A1", ["M2", "×3.5", "×4"], "120"],
    ["B1", ["M2", "×3.5", "×4"], "5"],
    ["C1", ["M2", "×3.5", "×4"], "0"],
    ["A2", ["M3×5", "×4"], "132"],
    ["B2", ["M3×5", "×4"], "4"],
    ["A3", ["M10", "×100"], "40"],
    ["C3", ["M10", "×100"], "0"],
  ];
  for (const [name, size, quantity] of narrow) {
    const found = find(name);
    // The whole size, line by line, then the quantity last, and no name or picture.
    expect(found?.sizeLines, `${name} size`).toEqual(size);
    expect(found?.lines, `${name} words`).toEqual([...size, quantity]);
    expect(found?.clipped, `${name} is cut`).toEqual([]);
    expect(found?.lines.join(""), `${name} has an ellipsis`).not.toContain("…");
    expect(found?.overflowX, `${name} overflows sideways`).toBeLessThanOrEqual(
      0,
    );
    expect(found?.overflowY, `${name} overflows down`).toBeLessThanOrEqual(0);
    expect(found?.width, `${name} width`).toBeGreaterThanOrEqual(44);
    expect(found?.height, `${name} height`).toBeGreaterThanOrEqual(59.5);
    expect(found?.height, `${name} height`).toBeLessThanOrEqual(60.5);
  }
  // Three lines are the 12/12 role; two lines keep the 12/16 one.
  expect(find("A1")?.sizeFace).toContain("type-code-stack");
  expect(find("A2")?.sizeFace).toContain("type-code font-bold");
  // Low and out still carry their glyph (named), in front of the number.
  for (const [name, glyph] of [
    ["B1", "Low stock"],
    ["B2", "Low stock"],
    ["C1", "Out of stock"],
    ["C3", "Out of stock"],
  ] as const) {
    await expect(
      page
        .getByRole("button", { name: startsWith(`${name},`) })
        .getByRole("img", { name: glyph }),
    ).toBeVisible();
  }
  // In stock has no glyph and still says its quantity.
  await expect(
    page.getByRole("button", { name: startsWith("A1,") }).locator("svg"),
  ).toHaveCount(0);
  for (const c of facts) {
    expect(c.clipped, `cell ${c.id} is cut`).toEqual([]);
    expect(c.overflowX, `cell ${c.id} overflows sideways`).toBeLessThanOrEqual(
      0,
    );
    expect(c.overflowY, `cell ${c.id} overflows down`).toBeLessThanOrEqual(0);
  }
}

test.describe("phone 390: a 6-column box names whole sizes (the owner's narrow box)", () => {
  test.use({ colorScheme: "light", viewport: { width: 390, height: 844 } });

  test("M2×3.5×4, M3×5×4 and M10×100 show whole, in stock, low and out", async ({
    app,
    page,
  }) => {
    await app.signIn("/places");
    const box = await sizesBox(app.api, 6);
    await app.visit(`/places/${box.box.code}`);
    await expect(mapCells(page)).toHaveCount(24);
    await expectWholeSizes(page, box);
    // The spoken label is the whole name and size.
    await expect(
      page.getByRole("button", { name: startsWith("B1,") }),
    ).toHaveAccessibleName("B1, Heat-Insert Low M2×3.5×4, 5 left, low");
  });
});

test.describe("phone 375: a 6-column box names whole sizes", () => {
  test.use({ colorScheme: "dark", viewport: { width: 375, height: 812 } });

  test("M2×3.5×4, M3×5×4 and M10×100 show whole, in stock, low and out", async ({
    app,
    page,
  }) => {
    await app.signIn("/places");
    const box = await sizesBox(app.api, 6);
    await app.visit(`/places/${box.box.code}`);
    await expect(mapCells(page)).toHaveCount(24);
    await expectWholeSizes(page, box);
  });
});

test.describe("phone 430: an 8-column box (44 px cells, the map scrolls sideways)", () => {
  test.use({ colorScheme: "dark", viewport: { width: 430, height: 932 } });

  test("M2×3.5×4, M3×5×4 and M10×100 show whole in the 44 px cells", async ({
    app,
    page,
  }) => {
    await app.signIn("/places");
    const box = await sizesBox(app.api, 8);
    await app.visit(`/places/${box.box.code}`);
    await expect(mapCells(page)).toHaveCount(32);
    await expectWholeSizes(page, box);
    const widths = (await cellFacts(page)).map((c) => Math.round(c.width));
    expect(Math.min(...widths)).toBe(44);
  });
});

test.describe("desktop 1440: a wide cell keeps its size on the lines the rule gives", () => {
  test.use({
    colorScheme: "light",
    viewport: { width: 1440, height: 900 },
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
  });

  test("M2×3.5×4 reads M2×3.5 over ×4 (or on one line where the cell is 57.6 px inside)", async ({
    app,
    page,
  }) => {
    await app.signIn("/places");
    const box = await sizesBox(app.api, 6);
    await app.visit(`/places/${box.box.code}`);
    await expect(mapCells(page)).toHaveCount(24);
    const facts = await cellFacts(page);
    const find = (name: string) =>
      facts.find((c) => c.id === cell(box, name).id);
    // The cell's inside, from its width less 8 px: one line needs 8 × 7.2 = 57.6 px.
    const inner = (find("A1")?.width ?? 0) - 8;
    const want = inner >= 57.6 ? ["M2×3.5×4"] : ["M2×3.5", "×4"];
    for (const name of ["A1", "B1", "C1"]) {
      expect(find(name)?.sizeLines, `${name} at ${inner} px inside`).toEqual(
        want,
      );
      expect(find(name)?.clipped).toEqual([]);
      expect(find(name)?.height).toBeGreaterThanOrEqual(63.5);
    }
    // Two lines keep the 12/16 role; M3×5×4 (6 characters, 43.2 px) is whole on one line.
    expect(find("A1")?.sizeFace).toContain("type-code font-bold");
    expect(find("A2")?.sizeLines).toEqual(["M3×5×4"]);
    expect(find("A3")?.sizeLines).toEqual(
      inner >= 50.4 ? ["M10×100"] : ["M10", "×100"],
    );
    for (const c of facts) expect(c.clipped, `cell ${c.id}`).toEqual([]);
  });
});

/**
 * Long codes and cells with several items: the 10 px type, a code broken
 * between letters and digits, a cut at the end that drops whole parts, and a
 * "+1" beside the first line.
 */
async function codesBox(app: Parameters<typeof createBox>[0], cols: number) {
  const id = tag();
  const room = await createPlace(app, { kind: "room", name: `Room ${id}` });
  const box = await createBox(app, {
    name: `Codes ${id}`,
    rows: 3,
    cols,
    parentId: room.id,
  });
  const put = (name: string, spec: string, at: string, quantity: number) =>
    createItem(app, {
      name,
      spec,
      placement: { locationId: cell(box, at).id, quantity },
    });
  await put("Diode", "1N4007", "A1", 40);
  await put("Shift Register", "SN74HC595N", "A2", 6);
  await put("Letters", "ABCDEFGHIJ", "A3", 9);
  await put("Fast Diode", "1N4148", "B1", 30);
  await put("Fast Diode Spare", "1N4148", "B1", 20);
  await put("Standoff", "M3×5.7×10.55 mm", "B2", 8);
  await put("Standoff Spare", "M3×5.7×10.55 mm", "B2", 4);
  return box;
}

async function expectCodes(
  page: Page,
  box: Awaited<ReturnType<typeof codesBox>>,
) {
  const facts = await cellFacts(page);
  const find = (name: string) => facts.find((c) => c.id === cell(box, name).id);

  // A code of six characters is whole at 10 px, not cut and not broken.
  expect(find("A1")?.sizeLines).toEqual(["1N4007"]);
  expect(find("A1")?.sizeFace).toContain("type-code-small");
  expect(find("A1")?.lines).toEqual(["1N4007", "40"]);

  // A longer code breaks between letters and digits ("SN74HC" / "595N"), at 10 px.
  expect(find("A2")?.sizeLines).toEqual(["SN74HC", "595N"]);
  expect(find("A2")?.sizeFace).toContain("type-code-small");

  // A part that no cell holds is cut at its end, with an ellipsis that is text
  // (never drawn by the browser) and that stays inside the cell.
  const cut = find("A3");
  expect(cut?.sizeLines).toHaveLength(1);
  expect(cut?.sizeLines[0]).toMatch(/^ABCDE[F-I]?…$/u);
  expect(cut?.sizeFace).toContain("type-code-small");
  expect(cut?.lines.at(-1)).toBe("9");
  await expect(
    page.getByRole("button", { name: startsWith("A3,") }),
  ).toHaveAccessibleName("A3, Letters ABCDEFGHIJ, 9 left");

  // Two items: "+1" beside the first line, which is still whole at 12 px.
  expect(find("B1")?.sizeLines).toEqual(["1N", "4148"]);
  expect(find("B1")?.sizeFace).toContain("type-code font-bold");
  // With no room for a name there is no "2 items" and no quantity either.
  expect(find("B1")?.lines).toEqual(["1N", "+1", "4148"]);

  // Two items whose size does not fit beside "+1": whole parts are dropped, never the inside of 5.7.
  expect(find("B2")?.sizeLines).toEqual(["M3…"]);
  expect(find("B2")?.sizeFace).toContain("type-code-small");
  expect(find("B2")?.lines).toEqual(["M3…", "+1"]);

  for (const c of facts) {
    expect(c.clipped, `cell ${c.id} is cut by the browser`).toEqual([]);
    expect(c.overflowX, `cell ${c.id} overflows sideways`).toBeLessThanOrEqual(
      0,
    );
    expect(c.overflowY, `cell ${c.id} overflows down`).toBeLessThanOrEqual(0);
    expect(c.height).toBeGreaterThanOrEqual(59.5);
    expect(c.height).toBeLessThanOrEqual(60.5);
  }
}

test.describe("phone 390: codes in a 6-column box (10 px type, broken codes, a cut at the end)", () => {
  test.use({ colorScheme: "light", viewport: { width: 390, height: 844 } });

  test("1N4007, SN74HC595N, a cut part and two items with +1", async ({
    app,
    page,
  }) => {
    await app.signIn("/places");
    const box = await codesBox(app.api, 6);
    await app.visit(`/places/${box.box.code}`);
    await expect(mapCells(page)).toHaveCount(18);
    await expectCodes(page, box);
  });
});

test.describe("phone 430: codes in an 8-column box (44 px cells)", () => {
  test.use({ colorScheme: "dark", viewport: { width: 430, height: 932 } });

  test("1N4007, SN74HC595N, a cut part and two items with +1", async ({
    app,
    page,
  }) => {
    await app.signIn("/places");
    const box = await codesBox(app.api, 8);
    await app.visit(`/places/${box.box.code}`);
    await expect(mapCells(page)).toHaveCount(24);
    await expectCodes(page, box);
  });
});
