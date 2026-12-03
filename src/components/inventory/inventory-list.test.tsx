import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CONDENSE_STEPS,
  DENSE_FREE_COLUMN_MIN_PX,
  tableMinWidth,
} from "@/components/data-table";
import { Qty } from "@/components/ui";
import {
  fullSetNeedPx,
  hasPicture,
  type InventoryEntry,
  InventoryPhoneList,
  InventoryTable,
  inventoryColumns,
  inventoryCondenseStep,
  placeNeedPx,
  tablePlace,
} from "./inventory-list";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const entry = (o: Partial<InventoryEntry> = {}): InventoryEntry => ({
  id: "1",
  code: "7K2Q9X",
  kind: "part",
  name: "Heat-set insert",
  spec: "M3×5×4",
  material: "Brass",
  pictureChoice: null,
  quantity: 132,
  minQty: 20,
  minQtyInForce: 20,
  state: "ok",
  locationPath: "Office / Shelf A / Box 01 / B2",
  ...o,
});

describe("InventoryPhoneList", () => {
  it("makes each row one link to the item page", () => {
    const html = render(<InventoryPhoneList entries={[entry()]} />);
    expect(html).toContain('href="/i/7K2Q9X"');
    expect(html).toContain("Box 01 / B2");
    expect(html).not.toContain("Office / Shelf A");
  });

  it("marks low and out in words, not colour alone", () => {
    const html = render(
      <InventoryPhoneList
        entries={[
          entry({
            id: "2",
            state: "low",
            quantity: 6,
            minQty: 10,
            minQtyInForce: 10,
          }),
          entry({ id: "3", state: "out", quantity: 0 }),
        ]}
      />,
    );
    expect(html).toContain("Low · min 10");
    expect(html).toContain("Out");
    expect(html).toContain('aria-label="Low stock"');
    expect(html).toContain('aria-label="Out of stock"');
  });

  it("marks the selected row", () => {
    const html = render(
      <InventoryPhoneList entries={[entry()]} selected="7K2Q9X" />,
    );
    expect(html).toContain('aria-current="true"');
  });

  it("shows a tool's whole path", () => {
    const html = render(
      <InventoryPhoneList
        entries={[
          entry({
            kind: "tool",
            spec: null,
            locationPath: "Garage / Tool cabinet / Drawer 2",
          }),
        ]}
      />,
    );
    // The drawer is its own uncut piece; the steps before it are what a narrow row cuts.
    expect(html).toContain("Garage / Tool cabinet</span>");
    expect(html).toMatch(/flex-none whitespace-nowrap">Drawer 2</);
  });

  it("an item in two places shows +1 next to the main one, not the total beside one place", () => {
    const html = render(
      <InventoryPhoneList
        entries={[
          entry({
            name: "Socket cap screw",
            quantity: 35,
            locationPath: "Office / Shelf A / Box 02 / C1",
            placeCount: 2,
          }),
        ]}
      />,
    );
    expect(html).toContain(">Box 02 / C1</span><span");
    expect(html).toContain("> +1</span>");
    expect(html).toContain(">35<");
    const one = render(
      <InventoryPhoneList entries={[entry({ placeCount: 1 })]} />,
    );
    expect(one).not.toContain("+1");
  });

  it("a tool in two places says so after its drawer", () => {
    const html = render(
      <InventoryPhoneList
        entries={[
          entry({
            kind: "tool",
            spec: null,
            locationPath: "Garage / Tool cabinet / Drawer 2",
            placeCount: 3,
          }),
        ]}
      />,
    );
    expect(html).toMatch(/Drawer 2\s*\+2</);
  });
});

describe("Inventory rows carry where they were reached from", () => {
  it("the phone's rows say which list, and leave the plain list out", () => {
    const withSearch = render(
      <InventoryPhoneList entries={[entry()]} from="/inventory?q=insert" />,
    );
    expect(withSearch).toContain(
      'href="/i/7K2Q9X?from=%2Finventory%3Fq%3Dinsert"',
    );
    const plain = render(
      <InventoryPhoneList entries={[entry()]} from="/inventory" />,
    );
    expect(plain).toContain('href="/i/7K2Q9X"');
  });

  it("the table's row link says the size for a screen reader, and keeps replace for an open panel", () => {
    const html = render(
      <InventoryTable
        entries={[entry()]}
        hrefFor={(e) => `/inventory?item=${e.code}`}
        replace
      />,
    );
    expect(html).toMatch(
      /Heat-set insert<span class="sr-only"> M3×5×4<\/span>/,
    );
  });
});

describe("InventoryTable places", () => {
  it("the Place column says +1 and names the other places in its title", () => {
    const html = render(
      <InventoryTable
        entries={[
          entry({
            locationPath: "Office / Shelf A / Box 02 / C1",
            placeCount: 2,
          }),
        ]}
        hrefFor={(e) => `/inventory?item=${e.code}`}
      />,
    );
    expect(html).toContain("and 1 more place");
    expect(html).toMatch(/>Box 02 \/ C1<\/span>/);
    expect(html).toMatch(/>\+1<\/span>/);
  });

  it("keeps the +n outside the truncating text and the chip, so it is never cut", () => {
    const html = render(
      <InventoryTable
        entries={[
          entry({
            locationPath: "Office / Shelf A / Box 02 / C1",
            placeCount: 2,
          }),
        ]}
        hrefFor={(e) => `/inventory?item=${e.code}`}
      />,
    );
    const spans = [...html.matchAll(/<span([^>]*)>([^<]*)<\/span>/g)].map(
      (m) => ({ attrs: m[1] ?? "", text: m[2] ?? "" }),
    );
    const place = spans.find((s) => s.text === "Box 02 / C1");
    const more = spans.find((s) => s.text === "+1");
    expect(place?.attrs).toMatch(/class="[^"]*\btruncate\b/);
    expect(more).toBeDefined();
    expect(more?.attrs).not.toMatch(/truncate|overflow-hidden|text-ellipsis/);
    expect(more?.attrs).toMatch(/flex-none/);
    // Nothing that wraps both clips either: the chip is not the truncating element.
    const chip =
      /<span class="([^"]*)"><span title="[^"]*" class="[^"]*truncate/.exec(
        html,
      );
    expect(chip?.[1]).toBeDefined();
    expect(chip?.[1]).not.toMatch(/truncate|overflow-hidden/);
  });

  it("an item in one place has no +n", () => {
    const html = render(
      <InventoryTable
        entries={[entry({ placeCount: 1 })]}
        hrefFor={(e) => `/inventory?item=${e.code}`}
      />,
    );
    expect(html).not.toMatch(/>\+\d+</);
  });
});

describe("InventoryTable", () => {
  const table = (selected: string | null = null) =>
    render(
      <InventoryTable
        entries={[
          entry(),
          entry({ id: "2", code: "AAAAAA", state: "out", quantity: 0 }),
        ]}
        selected={selected}
        hrefFor={(e) => `/inventory?item=${e.code}`}
      />,
    );

  it("has the columns of the design, in order", () => {
    const html = table();
    const heads = [...html.matchAll(/<th[^>]*scope="col"[^>]*>([^<]*)</g)]
      .map((m) => m[1])
      .filter(Boolean);
    expect(heads).toEqual([
      "Name",
      "Spec",
      "Material",
      "Quantity",
      "Minimum",
      "Place",
      "Code",
    ]);
  });

  /**
   * Name's width in a table `width` px wide, worked out from the CSS the
   * columns carry: the fixed columns, and Place as the smaller of its content
   * and what leaves Name its minimum.
   */
  const nameWidthAt = (
    width: number,
    narrow: boolean,
    entries: Parameters<typeof inventoryColumns>[0] = [],
  ) => {
    const columns = inventoryColumns(entries).filter(
      (c) => !(narrow && c.narrow?.hidden),
    );
    let fixed = 24;
    let place = 0;
    for (const c of columns) {
      const w = (narrow && c.narrow?.width) || c.width;
      if (!w) continue;
      if (c.key === "place") {
        const [need, rest] = /^min\((\d+)px, 100cqw - (\d+)px\)$/
          .exec(w)
          ?.slice(1)
          .map(Number) as [number, number];
        place = Math.min(need, width - rest);
      } else fixed += Number.parseInt(w, 10);
    }
    return width - fixed - place;
  };

  /** What the place cell is given at a table width, in the set the table shows there. */
  const placeAt = (
    width: number,
    entries: Parameters<typeof inventoryCondenseStep>[0],
  ) => {
    const narrow = width < inventoryCondenseStep(entries);
    const w = inventoryColumns(entries).find((c) => c.key === "place");
    const css = (narrow && w?.narrow?.width) || (w?.width as string);
    const [need, rest] = /^min\((\d+)px, 100cqw - (\d+)px\)$/
      .exec(css)
      ?.slice(1)
      .map(Number) as [number, number];
    return { narrow, need, given: Math.min(need, width - rest) };
  };

  it("drops Material and Code in its condensed set, and never scrolls sideways from 1024 px", () => {
    const columns = inventoryColumns();
    expect(columns.filter((c) => c.narrow?.hidden).map((c) => c.key)).toEqual([
      "material",
      "code",
    ]);
    // The table's own minimum is under both of its widths, so the wrapper has
    // nothing to scroll: the full set's minimum is under its first step, and
    // about 720 px (a 1024 px window less the sidebar and gutters) holds the
    // short one.
    expect(
      tableMinWidth(columns, DENSE_FREE_COLUMN_MIN_PX),
    ).toBeLessThanOrEqual(CONDENSE_STEPS[0]);
    expect(
      tableMinWidth(columns, DENSE_FREE_COLUMN_MIN_PX, true),
    ).toBeLessThanOrEqual(720);
    // The short set keeps Name at 200 px or more all the way down to 720 px.
    expect(nameWidthAt(720, true)).toBeGreaterThanOrEqual(
      DENSE_FREE_COLUMN_MIN_PX,
    );
  });

  // A part with no picture, so these sizing tests stay about the set without the picture column.
  const plain = (o: Partial<InventoryEntry> = {}) =>
    entry({ name: "Wall bracket", spec: null, material: null, ...o });
  const wallRack = plain({
    locationPath: "Garage / Wall rack",
    placeCount: 2,
  });

  it("sizes Place to its content: 'Garage / Wall rack +1' needs more than 'Drawer 2'", () => {
    const need = placeNeedPx(wallRack);
    // The chip is 164 px at 18 characters and "+1", with 16 px of cell padding.
    expect(need).toBeGreaterThanOrEqual(180);
    expect(need).toBeGreaterThan(
      placeNeedPx(entry({ kind: "tool", locationPath: "Garage / Drawer 2" })),
    );
    // A longer "+n" needs more; no place needs nothing.
    expect(placeNeedPx({ ...wallRack, placeCount: 12 })).toBeGreaterThan(need);
    expect(placeNeedPx(entry({ locationPath: null }))).toBe(0);
    // The column's width is that need, down to what leaves Name its minimum.
    const place = inventoryColumns([wallRack]).find((c) => c.key === "place");
    expect(place?.width).toBe(`min(${need}px, 100cqw - 704px)`);
    expect(place?.narrow?.width).toBe(`min(${need}px, 100cqw - 516px)`);
    // Rows with short places keep a floor, not a sliver.
    const floor = inventoryColumns([
      entry({ kind: "tool", locationPath: "Shed / A" }),
    ]).find((c) => c.key === "place");
    expect(floor?.width).toMatch(/^min\(88px, /);
  });

  it("gives the table's full set only the width that holds Name's minimum and the longest place", () => {
    const need = placeNeedPx(wallRack);
    expect(fullSetNeedPx([wallRack, plain()])).toBe(704 + need);
    // A short place only needs the floor.
    expect(
      fullSetNeedPx([entry({ locationPath: "Shed / A", kind: "tool" })]),
    ).toBe(704 + 88);
    // The step is the smallest of the fixed ones that holds the need.
    const step = inventoryCondenseStep([wallRack]);
    expect(CONDENSE_STEPS).toContain(step);
    expect(step).toBeGreaterThanOrEqual(704 + need);
    expect(
      CONDENSE_STEPS.filter((s) => s < step).every((s) => s < 704 + need),
    ).toBe(true);
    // A longer place moves the step up, never down.
    expect(
      inventoryCondenseStep([{ ...wallRack, placeCount: 12 }]),
    ).toBeGreaterThanOrEqual(step);
  });

  it("gives up Material and Code before it cuts a place: 'Garage / Wall rack +1' at 890 px of table", () => {
    // The case that was wrong: 1180 px of window, no panel, 890 px of table.
    // Seven columns need 890 px for this place, so the table is condensed there.
    expect(inventoryCondenseStep([wallRack])).toBeGreaterThan(890);
    const at = placeAt(890, [wallRack]);
    expect(at.narrow).toBe(true);
    expect(at.given).toBe(at.need);
    // At every width the table has from 1024 px up, with the panel or without,
    // a place is given all it needs, in whichever set is shown.
    for (const width of [734, 736, 890, 992, 1136, 1214, 1614]) {
      const found = placeAt(width, [wallRack]);
      expect(found.given, `${width} px`).toBe(found.need);
      const name = nameWidthAt(width, found.narrow, [wallRack]);
      expect(name, `${width} px`).toBeGreaterThanOrEqual(
        DENSE_FREE_COLUMN_MIN_PX,
      );
    }
    // Wide enough for all of it: all seven columns.
    expect(placeAt(992, [wallRack]).narrow).toBe(false);
    expect(placeAt(1614, [wallRack]).narrow).toBe(false);
  });

  it("cuts a place only when even the condensed set cannot hold it, and Name keeps its minimum", () => {
    const long = plain({ locationPath: "X / ".repeat(1) + "Y".repeat(80) });
    const need = placeNeedPx(long);
    // 40% of the table is no longer a limit: a long place gets what the set leaves.
    expect(placeAt(1136, [long]).given).toBe(
      Math.min(need, 1136 - (placeAt(1136, [long]).narrow ? 516 : 704)),
    );
    // Name never falls under its minimum, at any table width the table has.
    for (const width of [734, 800, 860, 990, 1134, 1214, 1614]) {
      const found = placeAt(width, [long]);
      expect(
        nameWidthAt(width, found.narrow, [long]),
        `${width} px`,
      ).toBeGreaterThanOrEqual(DENSE_FREE_COLUMN_MIN_PX);
    }
  });

  it("renders the table with Place's width as the container-width CSS, not a percentage", () => {
    const html = render(
      <InventoryTable
        entries={[wallRack]}
        hrefFor={(e) => `/inventory?item=${e.code}`}
      />,
    );
    expect(html).toContain("--col-w:min(");
    expect(html).toContain("100cqw");
    expect(html).not.toContain("40cqw");
    expect(html).not.toMatch(/--col-w:\d+%/);
  });

  it("condenses by its own width with or without the detail panel: a container query on the table, never the viewport", () => {
    const step = inventoryCondenseStep([entry()]);
    for (const html of [table("AAAAAA"), table()]) {
      expect(html).toContain("@container");
      expect(html).toContain(`@max-[${step}px]:hidden`);
      expect(html).not.toMatch(/ lg:hidden| max-lg:/);
      const hidden = (tag: string) =>
        html.match(
          new RegExp(`<${tag}[^>]*@max-\\[${step}px\\]:hidden`, "g"),
        ) ?? [];
      // Material and Code: each has a <col>, a <th> and, for the two rows, a <td>.
      expect(hidden("col")).toHaveLength(2);
      expect(hidden("th")).toHaveLength(2);
      expect(hidden("td")).toHaveLength(4);
      expect(html).toContain("Material");
      expect(html).toContain("Code");
    }
  });

  it("a long place moves the step the table condenses under up, and Material and Code go under it", () => {
    const rows = [
      wallRack,
      entry({ state: "low", quantity: 6, minQty: 10, minQtyInForce: 10 }),
    ];
    const step = inventoryCondenseStep(rows);
    expect(step).toBeGreaterThan(860);
    const html = render(<InventoryTable entries={rows} hrefFor={() => "/x"} />);
    expect(html).toContain(`@max-[${step}px]:hidden`);
    expect(html).not.toContain("@max-[860px]");
    // The state is no longer a column that swaps its chip: one short chip, always.
    expect(html).not.toContain(`hidden @max-[${step}px]:inline`);
  });

  it("shows a tool's place as its drawer and a part's as box and compartment", () => {
    expect(tablePlace("Garage / Tool cabinet / Drawer 2", "tool")).toBe(
      "Drawer 2",
    );
    expect(tablePlace("Office / Shelf A / Box 01 / B2", "part")).toBe(
      "Box 01 / B2",
    );
    expect(tablePlace(null, "tool")).toBeNull();
  });

  it("makes the whole row one link, stretched from the name", () => {
    const html = table();
    expect(html).toContain("after:absolute");
    expect(html.match(/<a /g)).toHaveLength(2);
  });

  it("links the name to the selection and selects the open item's row", () => {
    const html = table("7K2Q9X");
    expect(html).toContain('href="/inventory?item=7K2Q9X"');
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html).toContain("7K2Q9X");
  });

  it("has no State column, and the full set needs 704 px plus the place", () => {
    expect(table()).not.toContain(">State<");
    expect(inventoryColumns().map((c) => c.key)).toEqual([
      "name",
      "spec",
      "material",
      "quantity",
      "min",
      "place",
      "code",
    ]);
    // 24 marker + 200 Name + 92 + 128 + 132 + 68 + 60.
    expect(fullSetNeedPx([plain({ locationPath: null })])).toBe(704 + 88);
    expect(inventoryColumns().find((c) => c.key === "quantity")?.width).toBe(
      "132px",
    );
    expect(inventoryColumns().find((c) => c.key === "material")?.width).toBe(
      "128px",
    );
  });

  /** The Quantity cell of the row holding `code`. */
  const quantityCell = (html: string, code: string) => {
    const row = html.split("<tr").find((r) => r.includes(`>${code}<`)) ?? "";
    // The cells follow the columns: the marker, then the columns shown (the picture column first, when there is one).
    const index =
      1 + inventoryColumns([entry()]).findIndex((c) => c.key === "quantity");
    return (
      [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1] ?? "")[
        index
      ] ?? ""
    );
  };

  it("a low row's quantity cell holds the glyph, the number and a LOW chip; an out row OUT; an in-stock row no chip", () => {
    const html = render(
      <InventoryTable
        entries={[
          entry({ id: "1", code: "AAAAAA", state: "ok", quantity: 20 }),
          entry({
            id: "2",
            code: "BBBBBB",
            state: "low",
            quantity: 6,
            minQty: 10,
            minQtyInForce: 10,
          }),
          entry({ id: "3", code: "CCCCCC", state: "out", quantity: 0 }),
        ]}
        hrefFor={(e) => `/inventory?item=${e.code}`}
      />,
    );
    const ok = quantityCell(html, "AAAAAA");
    expect(ok).toContain(">20<");
    expect(ok).not.toMatch(/>(Low|Out)</);

    const low = quantityCell(html, "BBBBBB");
    expect(low).toContain('aria-label="Low stock"');
    expect(low).toContain(">6<");
    expect(low).toMatch(/>Low</);
    expect(low).not.toContain("Low · min");
    expect(low.indexOf(">6<")).toBeLessThan(low.indexOf(">Low<"));

    const out = quantityCell(html, "CCCCCC");
    expect(out).toContain('aria-label="Out of stock"');
    expect(out).toMatch(/>Out</);
  });
});

describe("the minimum in force in the Inventory lists", () => {
  const byDefault = (o: Partial<InventoryEntry> = {}) =>
    entry({
      id: "2",
      code: "BBBBBB",
      state: "low",
      quantity: 9,
      minQty: null,
      minQtyInForce: 10,
      ...o,
    });
  const own = (o: Partial<InventoryEntry> = {}) =>
    entry({
      id: "1",
      code: "AAAAAA",
      state: "low",
      quantity: 6,
      minQty: 20,
      minQtyInForce: 20,
      ...o,
    });
  const none = (o: Partial<InventoryEntry> = {}) =>
    entry({
      id: "3",
      code: "CCCCCC",
      state: "ok",
      quantity: 5,
      minQty: null,
      minQtyInForce: null,
      ...o,
    });

  /** The Minimum cell of the row holding `code`. */
  const minimumCell = (html: string, code: string) => {
    const row = html.split("<tr").find((r) => r.includes(`>${code}<`)) ?? "";
    const index =
      1 + inventoryColumns([entry()]).findIndex((c) => c.key === "min");
    return (
      [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1] ?? "")[
        index
      ] ?? ""
    );
  };

  const table = () =>
    render(
      <InventoryTable
        entries={[own(), byDefault(), none()]}
        hrefFor={() => "/x"}
      />,
    );

  it("the table's Minimum cell: an own minimum is the number alone", () => {
    const cell = minimumCell(table(), "AAAAAA");
    expect(cell).toContain(">20<");
    expect(cell).not.toContain("default");
    // Byte for byte what it was: one Qty span, nothing around it.
    expect(cell).toBe(render(<Qty value={20} size="sm" />));
  });

  it("the table's Minimum cell: the default is the number over the word default, in caption and muted", () => {
    const cell = minimumCell(table(), "BBBBBB");
    expect(cell).toContain(">10<");
    expect(cell).toContain(
      '<span class="type-caption text-muted">default</span>',
    );
    expect(cell.indexOf(">10<")).toBeLessThan(cell.indexOf(">default<"));
    expect(cell).toMatch(/^<span class="flex flex-col">/);
  });

  it("the table's Minimum cell: no minimum in force is the en dash", () => {
    const cell = minimumCell(table(), "CCCCCC");
    expect(cell).toContain("–");
    expect(cell).not.toContain("default");
  });

  it("the table's Quantity cell keeps the short LOW chip for a default, too", () => {
    const html = table();
    const row = html.split("<tr").find((r) => r.includes(">BBBBBB<")) ?? "";
    expect(row).toMatch(/>Low</);
    expect(row).not.toContain("Low · default");
  });

  it("the phone list's rows say DEFAULT for a part low by it and MIN for an own minimum", () => {
    const html = render(
      <InventoryPhoneList entries={[own(), byDefault(), none()]} />,
    );
    expect(html).toContain("Low · default 10");
    expect(html).toContain("Low · min 20");
    expect(html.match(/Low · /g)).toHaveLength(2);
  });
});

describe("pictures in the Inventory lists", () => {
  const undrawn = (o: Partial<InventoryEntry> = {}) =>
    entry({
      name: "Compression spring",
      spec: "8×20",
      material: "Steel",
      ...o,
    });

  it("the phone list gives every part row the picture's 40 px when one row has a picture, so names line up", () => {
    const html = render(
      <InventoryPhoneList
        entries={[entry(), undrawn({ id: "2", code: "BBBBBB" })]}
      />,
    );
    expect(html.match(/<picture/g)).toHaveLength(1);
    expect(html.match(/data-picture-space/g)).toHaveLength(1);
  });

  it("the phone list reserves nothing when no row has a picture", () => {
    const html = render(
      <InventoryPhoneList
        entries={[undrawn(), undrawn({ id: "2", code: "B" })]}
      />,
    );
    expect(html).not.toContain("<picture");
    expect(html).not.toContain("data-picture-space");
  });

  it("hasPicture is the engine's decision from name, spec, material and kind", () => {
    expect(hasPicture(entry())).toBe(true);
    expect(hasPicture(undrawn())).toBe(false);
    expect(hasPicture(entry({ kind: "tool" }))).toBe(false);
  });

  const table = (entries: InventoryEntry[]) =>
    render(
      <InventoryTable entries={entries} hrefFor={(e) => `/x?${e.code}`} />,
    );

  it("the table has a narrow picture column before Name, with a header only a screen reader hears", () => {
    const html = table([entry(), undrawn({ id: "2", code: "BBBBBB" })]);
    expect(
      inventoryColumns([entry()])
        .map((c) => c.key)
        .slice(0, 2),
    ).toEqual(["picture", "name"]);
    expect(html).toContain('<span class="sr-only">Picture</span>');
    expect(html.match(/<picture/g)).toHaveLength(1);
    expect(html.indexOf("<picture")).toBeLessThan(
      html.indexOf("Heat-set insert"),
    );
    // The row without a picture keeps its empty cell, so the columns line up.
    const rows = html.split("<tr").slice(2);
    for (const row of rows) {
      expect(row.match(/<td/g)).toHaveLength(9);
    }
  });

  it("the table has no picture column when no row has a picture", () => {
    const html = table([undrawn()]);
    expect(html).not.toContain("Picture");
    expect(inventoryColumns([undrawn()]).map((c) => c.key)).not.toContain(
      "picture",
    );
    expect(fullSetNeedPx([undrawn({ locationPath: null })])).toBe(704 + 88);
  });

  it("the picture column is 56 px (40 and the cell's padding) and counts in the width the set needs", () => {
    const picture = inventoryColumns([entry()]).find(
      (c) => c.key === "picture",
    );
    expect(picture?.width).toBe("56px");
    expect(fullSetNeedPx([entry({ locationPath: null })])).toBe(704 + 56 + 88);
    const place = inventoryColumns([entry()]).find((c) => c.key === "place");
    expect(place?.width).toMatch(/100cqw - 760px\)$/);
    expect(place?.narrow?.width).toMatch(/100cqw - 572px\)$/);
  });
});

describe("a chosen picture in the Inventory lists (amendment 48)", () => {
  const nutChoice = {
    source: "drawing",
    drawing: {
      type: "nut",
      thread: "M4",
      length: null,
      outerDiameter: null,
      material: "steel",
    },
  } as const;
  const coupling = (o: Partial<InventoryEntry> = {}) =>
    entry({
      name: "Coupling nut",
      spec: "M4",
      material: null,
      pictureChoice: nutChoice,
      ...o,
    });
  const hexNutNone = (o: Partial<InventoryEntry> = {}) =>
    entry({
      name: "Hex nut",
      spec: "M3",
      material: null,
      pictureChoice: { source: "none" },
      ...o,
    });

  it("hasPicture follows the choice, both ways", () => {
    expect(hasPicture(coupling())).toBe(true);
    expect(hasPicture(coupling({ pictureChoice: null }))).toBe(false);
    expect(hasPicture(hexNutNone())).toBe(false);
    expect(hasPicture(hexNutNone({ pictureChoice: null }))).toBe(true);
    expect(hasPicture(coupling({ kind: "tool" }))).toBe(false);
  });

  it("the phone list draws a chosen drawing and gives a chosen-none row the room beside it", () => {
    const html = render(
      <InventoryPhoneList
        entries={[coupling(), hexNutNone({ id: "2", code: "BBBBBB" })]}
      />,
    );
    expect(html.match(/<picture/g)).toHaveLength(1);
    expect(html).toContain("type=nut&amp;thread=M4");
    // The chosen-none row keeps the room and shows no image.
    expect(html.match(/data-picture-space/g)).toHaveLength(1);
  });

  it("the phone list reserves nothing when the only drawable parts chose none", () => {
    const html = render(
      <InventoryPhoneList
        entries={[hexNutNone(), hexNutNone({ id: "2", code: "B" })]}
      />,
    );
    expect(html).not.toContain("<picture");
    expect(html).not.toContain("data-picture-space");
  });

  const table = (entries: InventoryEntry[]) =>
    render(
      <InventoryTable entries={entries} hrefFor={(e) => `/x?${e.code}`} />,
    );

  it("the table's picture column and its width follow a chosen drawing on a name Bindex does not read", () => {
    const columns = inventoryColumns([coupling()]).map((c) => c.key);
    expect(columns.slice(0, 2)).toEqual(["picture", "name"]);
    expect(fullSetNeedPx([coupling()])).toBe(fullSetNeedPx([entry()]));
    expect(fullSetNeedPx([coupling({ locationPath: null })])).toBe(
      704 + 56 + 88,
    );
    const html = table([coupling()]);
    expect(html.match(/<picture/g)).toHaveLength(1);
    expect(html).toContain("type=nut&amp;thread=M4");
  });

  it("the table has no picture column when the only drawable part chose none", () => {
    expect(inventoryColumns([hexNutNone()]).map((c) => c.key)).not.toContain(
      "picture",
    );
    expect(fullSetNeedPx([hexNutNone({ locationPath: null })])).toBe(704 + 88);
    const html = table([hexNutNone()]);
    expect(html).not.toContain("<picture");
    expect(html).not.toContain("Picture");
  });

  it("the sizing functions read the choice of a row that carries only what they need", () => {
    // A caller that passes places and a name but no choice still gets no picture column.
    expect(
      inventoryColumns([
        { name: "Coupling nut", spec: "M4", kind: "part", locationPath: null },
      ]).map((c) => c.key),
    ).not.toContain("picture");
    expect(
      inventoryColumns([
        {
          name: "Coupling nut",
          spec: "M4",
          kind: "part",
          locationPath: null,
          pictureChoice: nutChoice,
        },
      ]).map((c) => c.key),
    ).toContain("picture");
  });
});

describe("the list's name", () => {
  it("label and caption default to Inventory and take a given one", () => {
    const phone = render(<InventoryPhoneList entries={[entry()]} />);
    expect(phone).toContain('aria-label="Inventory"');
    const named = render(
      <InventoryPhoneList entries={[entry()]} label="Also in Machine screws" />,
    );
    expect(named).toContain('aria-label="Also in Machine screws"');
    expect(named).not.toContain('aria-label="Inventory"');

    const desk = (caption?: string) =>
      render(
        <InventoryTable
          entries={[entry()]}
          hrefFor={() => "/inventory?item=7K2Q9X"}
          caption={caption}
        />,
      );
    expect(desk()).toContain(">Inventory</caption>");
    expect(desk("Also in Machine screws")).toContain(
      ">Also in Machine screws</caption>",
    );
    expect(desk("Also in Machine screws")).not.toContain(
      ">Inventory</caption>",
    );
  });
});
