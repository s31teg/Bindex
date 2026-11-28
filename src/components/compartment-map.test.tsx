import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CompartmentMap,
  compartmentLabel,
  compartmentName,
  type MapCompartment,
} from "./compartment-map";
import { CompartmentMapKey } from "./compartment-map-key";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const c = (
  id: string,
  rowIdx: number,
  colIdx: number,
  rest: Partial<MapCompartment> = {},
): MapCompartment => ({ id, rowIdx, colIdx, state: "empty", ...rest });

describe("compartmentLabel", () => {
  it("says the state in words", () => {
    expect(compartmentLabel(c("1", 0, 3), false)).toBe("D1, empty");
    expect(
      compartmentLabel(
        c("2", 1, 1, {
          state: "occupied",
          quantity: 132,
          itemName: "Heat-set insert",
        }),
        false,
      ),
    ).toBe("B2, Heat-set insert, 132 left");
    expect(
      compartmentLabel(c("3", 0, 4, { state: "low", quantity: 8 }), false),
    ).toBe("E1, 8 left, low");
    expect(compartmentLabel(c("4", 1, 3, { state: "out" }), false)).toBe(
      "D2, out",
    );
    expect(compartmentLabel(c("5", 0, 0, { state: "occupied" }), false)).toBe(
      "A1, occupied",
    );
  });

  it("keeps low and out in the selected combinations", () => {
    expect(
      compartmentLabel(
        c("6", 1, 2, { state: "low", quantity: 6, itemName: "Hex nut M2.5" }),
        true,
      ),
    ).toBe("C2, Hex nut M2.5, 6 left, low, selected");
    expect(compartmentLabel(c("7", 1, 3, { state: "out" }), true)).toBe(
      "D2, out, selected",
    );
    expect(
      compartmentLabel(
        c("8", 1, 1, { state: "occupied", quantity: 132 }),
        true,
      ),
    ).toBe("B2, 132 left, selected");
  });

  it("names a merged compartment by its range", () => {
    const merged = c("m", 2, 4, { rowSpan: 2, colSpan: 2 });
    expect(compartmentName(merged)).toBe("E3-F4");
    expect(compartmentLabel(merged, false)).toBe("E3-F4, empty");
    expect(compartmentName(c("n", 2, 0, { rowSpan: 2, colSpan: 3 }))).toBe(
      "A3-C4",
    );
  });
});

const box = [
  c("a1", 0, 0, { state: "occupied" }),
  c("b2", 1, 1, {
    state: "occupied",
    quantity: 132,
    itemName: "Heat-set insert",
  }),
  c("c3", 2, 2, { state: "low", quantity: 8 }),
  c("d2", 1, 3, { state: "out" }),
  c("e3", 2, 4, { rowSpan: 2, colSpan: 2 }),
];

describe("CompartmentMap", () => {
  it("has column letters across the top and row numbers down the left", () => {
    const html = render(
      <CompartmentMap rows={4} cols={6} compartments={box} />,
    );
    for (const letter of ["A", "B", "C", "D", "E", "F"]) {
      expect(html).toContain(`>${letter}</span>`);
    }
    for (const row of ["1", "2", "3", "4"]) {
      expect(html).toContain(`>${row}</span>`);
    }
    expect(html).not.toContain(">G</span>");
  });

  it("draws strong walls on the wall token, with 2 px gaps", () => {
    const html = render(
      <CompartmentMap rows={4} cols={6} compartments={box} />,
    );
    expect(html).toContain("bg-wall");
    expect(html).toContain("gap-[2px]");
    expect(html).not.toContain("border-line");
  });

  it("makes cells buttons with an aria-label, 44 px tall at least", () => {
    const html = render(
      <CompartmentMap
        rows={4}
        cols={6}
        compartments={box}
        onSelect={() => {}}
        selectedId="b2"
      />,
    );
    expect(html.match(/<button /g)).toHaveLength(5);
    expect(html).toContain(
      'aria-label="B2, Heat-set insert, 132 left, selected"',
    );
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-label="C3, 8 left, low"');
    expect(html).toContain('aria-label="D2, out"');
    expect(html).toContain('aria-label="E3-F4, empty"');
    expect(html).toContain("auto-rows-[44px]");
    expect(html).toContain("minmax(44px, 1fr)");
    expect(html).toContain("data-map-cell");
  });

  it("makes cells links when they carry an href", () => {
    const html = render(
      <CompartmentMap
        rows={1}
        cols={2}
        compartments={[
          c("x", 0, 0, {
            state: "occupied",
            quantity: 4,
            href: "/places/box-01/a1",
          }),
          c("y", 0, 1, { href: "/places/box-01/b1" }),
        ]}
        selectedId="x"
      />,
    );
    expect(html.match(/<a /g)).toHaveLength(2);
    expect(html).toContain('href="/places/box-01/a1"');
    expect(html).toContain('aria-current="true"');
    expect(html).not.toContain("<button");
  });

  it("has a single tab stop (roving tabindex), on the selected cell", () => {
    const html = render(
      <CompartmentMap
        rows={4}
        cols={6}
        compartments={box}
        onSelect={() => {}}
        selectedId="c3"
      />,
    );
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html.match(/tabindex="-1"/g)).toHaveLength(4);
    expect(html).toMatch(
      /tabindex="0"[^>]*>|aria-label="C3, 8 left, low, selected"[^>]*tabindex="0"/,
    );
  });

  it("selected beats low: accent fill, on-accent border, word kept", () => {
    const html = render(
      <CompartmentMap
        rows={1}
        cols={3}
        compartments={[c("l", 0, 2, { state: "low", quantity: 6 })]}
        onSelect={() => {}}
        selectedId="l"
      />,
    );
    expect(html).toContain("bg-accent");
    expect(html).toContain("border-on-accent");
    expect(html).not.toContain("bg-warn-fill");
    expect(html).toContain("low, selected");
  });

  it("shows a low cell with amber fill, an inner border and the outlined glyph", () => {
    const html = render(
      <CompartmentMap
        rows={1}
        cols={3}
        compartments={[c("l", 0, 2, { state: "low", quantity: 8 })]}
      />,
    );
    expect(html).toContain("bg-warn-fill");
    expect(html).toContain("border-on-warn-fill");
    expect(html).toContain('aria-label="Low stock"');
  });

  describe("agrees with the key, which draws the glyph for Occupied", () => {
    const inStock = 'aria-label="In stock"';
    const cell = (extra: Parameters<typeof c>[3], selectedId?: string) =>
      render(
        <CompartmentMap
          rows={2}
          cols={4}
          compartments={[
            c("x", 0, 0, { state: "occupied", quantity: 132, ...extra }),
          ]}
          selectedId={selectedId}
        />,
      );

    it("an in-stock cell draws the glyph above its number, as the key says", () => {
      const html = cell({});
      expect(html).toContain(inStock);
      expect(html).toMatch(
        /aria-label="In stock"[\s\S]*type-code font-bold">132</,
      );
      expect(render(<CompartmentMapKey />)).toContain(inStock);
      expect(render(<CompartmentMapKey />)).toContain("Occupied");
    });

    it("an in-stock cell without a quantity shows the glyph alone", () => {
      const html = render(
        <CompartmentMap
          rows={1}
          cols={2}
          compartments={[c("x", 0, 0, { state: "occupied" })]}
        />,
      );
      expect(html).toContain(inStock);
    });

    it("a merged cell of two rows has room for glyph, range and number", () => {
      expect(cell({ rowSpan: 2, colSpan: 2 })).toContain(inStock);
    });

    it("a merged cell of one row, and a selected cell, have no room: the glyph is left out", () => {
      expect(cell({ colSpan: 2 })).not.toContain(inStock);
      expect(cell({}, "x")).not.toContain(inStock);
    });
  });

  it("an out cell shows the empty bin and a 0, never blank", () => {
    const html = render(
      <CompartmentMap
        rows={1}
        cols={3}
        compartments={[c("o", 0, 1, { state: "out" })]}
      />,
    );
    expect(html).toContain('aria-label="Out of stock"');
    expect(html).toContain(">0<");
  });

  it("spans cells for a merged compartment and shows its range", () => {
    const html = render(
      <CompartmentMap rows={4} cols={6} compartments={box} />,
    );
    expect(html).toContain("grid-row:3 / span 2");
    expect(html).toContain("grid-column:5 / span 2");
    expect(html).toContain(">E3-F4<");
  });

  it("scrolls sideways inside its own box with sticky row numbers when wide", () => {
    const html = render(
      <CompartmentMap rows={3} cols={10} compartments={[]} />,
    );
    expect(html).toContain("overflow-x-auto");
    expect(html).toContain("sticky left-0");
    // 10 columns x 46 + 2 for the walls + 8 + 8 px of room for the focus ring.
    expect(html).toContain("min-width:478px");
    expect(html).toContain(">J</span>");
  });

  it("leaves 8 px of room left, right and below the grid so the focus ring and halo are never clipped", () => {
    const html = render(
      <CompartmentMap rows={2} cols={3} compartments={[c("a", 0, 0)]} />,
    );
    expect(html).toContain("pr-2 pb-2 pl-2");
    expect(html).toContain("scroll-pl-8");
    expect(html).toContain("scroll-pr-2");
  });

  it("closes the sticky row numbers with a right wall", () => {
    const html = render(
      <CompartmentMap rows={2} cols={3} compartments={[c("a", 0, 0)]} />,
    );
    expect(html).toMatch(
      /data-row-numbers[^>]*class="[^"]*border-wall border-r/,
    );
  });

  it("marks the column headings so the hidden ones can be named", () => {
    const html = render(<CompartmentMap rows={1} cols={4} compartments={[]} />);
    expect(html.match(/data-col-head/g)).toHaveLength(4);
  });

  it("marks every cell for the focus ring and its halo", () => {
    const html = render(
      <CompartmentMap
        rows={1}
        cols={2}
        compartments={[c("a", 0, 0), c("b", 0, 1)]}
        onSelect={() => {}}
      />,
    );
    expect(html.match(/data-map-cell/g)).toHaveLength(2);
  });

  it("adds a 56 px row height from the desktop breakpoint", () => {
    expect(
      render(<CompartmentMap rows={1} cols={1} compartments={[]} />),
    ).toContain("lg:auto-rows-[56px]");
  });

  it("covers cells no compartment claims with plain empty cells", () => {
    const html = render(
      <CompartmentMap
        rows={1}
        cols={3}
        compartments={[c("a", 0, 0)]}
        onSelect={() => {}}
      />,
    );
    expect(html.match(/<button /g)).toHaveLength(1);
    expect(
      html.match(/<span aria-hidden="true" class="bg-surface"/g),
    ).toHaveLength(2);
  });
});

describe("CompartmentMapKey", () => {
  it("names every state", () => {
    const html = render(<CompartmentMapKey />);
    for (const word of ["Empty", "Occupied", "Low", "Out", "Selected"]) {
      expect(html).toContain(word);
    }
  });
});
