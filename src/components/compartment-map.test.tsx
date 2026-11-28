import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CompartmentMap,
  compartmentLabel,
  compartmentName,
  fitClasses,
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
    expect(html).toContain("auto-rows-[60px]");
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

  it("has 60 px rows, 64 px from the desktop breakpoint, for the grid and the row numbers alike", () => {
    const html = render(<CompartmentMap rows={2} cols={1} compartments={[]} />);
    // The cells' grid and the row-number column share one row size.
    expect(
      html.match(/auto-rows-\[60px\] lg:auto-rows-\[64px\]/g),
    ).toHaveLength(2);
    expect(html).not.toContain("auto-rows-[44px]");
    expect(html).not.toContain("lg:auto-rows-[56px]");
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
  it("lists Empty, Low, Out and Selected, in that order, and no Occupied", () => {
    const html = render(<CompartmentMapKey />);
    const words = [...html.matchAll(/<\/span>([A-Za-z]+)<\/li>/g)].map(
      (m) => m[1],
    );
    expect(words).toEqual(["Empty", "Low", "Out", "Selected"]);
    expect(html).not.toContain("Occupied");
    // A cell in stock has no glyph, so the key has none for it either.
    expect(html).not.toContain('aria-label="In stock"');
    expect(html).toContain('aria-label="Low stock"');
    expect(html).toContain('aria-label="Out of stock"');
  });
});

/** The text of a cell's markup with the tags taken out, lines kept apart by "|". */
const words = (html: string) =>
  html
    .replace(/<wbr\/?>/g, "")
    .replace(/<[^>]+>/g, "|")
    .split("|")
    .filter(Boolean);

/** The markup of the one cell "x" of a small map, from its opening tag to the map's end. */
const one = (
  rest: Partial<MapCompartment>,
  props: { selectedId?: string; rows?: number; cols?: number } = {},
) => {
  const html = render(
    <CompartmentMap
      rows={props.rows ?? 2}
      cols={props.cols ?? 4}
      compartments={[c("x", 0, 0, rest)]}
      selectedId={props.selectedId}
    />,
  );
  return html.slice(html.indexOf('<div role="img" data-map-cell'));
};

const hexNut: Partial<MapCompartment> = {
  state: "occupied",
  quantity: 20,
  itemName: "Hex Nut M3",
  words: { size: "M3", name: "Hex Nut" },
  itemCount: 1,
};

describe("fitClasses", () => {
  const step = (chars: number) => fitClasses(chars)?.name;
  it("picks the smallest step that holds the size on one line", () => {
    expect(step(2)).toBe("@min-[48px]:block");
    expect(step(6)).toBe("@min-[48px]:block");
    expect(step(7)).toBe("@min-[56px]:block");
    expect(step(8)).toBe("@min-[64px]:block");
    expect(step(10)).toBe("@min-[80px]:block");
    expect(step(21)).toBe("@min-[160px]:block");
  });

  it("gives the matching size class", () => {
    expect(fitClasses(7)?.size).toBe("@min-[56px]:line-clamp-1");
    expect(fitClasses(2)?.size).toBe("@min-[48px]:line-clamp-1");
  });

  it("has no step for a size over 21 characters: it always takes two lines", () => {
    expect(fitClasses(22)).toBeNull();
  });

  it("counts a '+1' as two characters more", () => {
    expect(fitClasses(6 + "+1".length)?.name).toBe("@min-[64px]:block");
    expect(fitClasses(2 + "+1".length)?.name).toBe("@min-[48px]:block");
  });
});

describe("a cell with words", () => {
  it("shows the size, the name and the quantity, in that order, and no mark", () => {
    const html = one(hexNut);
    // The words of the cell itself, not its spoken label.
    expect(words(html.replace(/aria-label="[^"]*"/, ""))).toEqual([
      "M3",
      "Hex Nut",
      "20",
    ]);
    expect(html).not.toContain('aria-label="In stock"');
  });

  it("takes one line for the size from its step, and two lines below it, with the name hidden until the step", () => {
    const html = one(hexNut);
    expect(html).toMatch(
      /class="type-code line-clamp-2 min-w-0 font-bold \[overflow-wrap:anywhere\] @min-\[48px\]:line-clamp-1"/,
    );
    expect(html).toMatch(
      /class="type-caption-condensed hidden truncate @min-\[48px\]:block text-muted"/,
    );
  });

  it("uses the step a longer size needs", () => {
    const html = one({
      ...hexNut,
      words: { size: "M3×10×5", name: "Screw" },
    });
    expect(html).toContain("@min-[56px]:line-clamp-1");
    expect(html).toContain("@min-[56px]:block");
  });

  it("breaks a size only before a ×, with a <wbr>", () => {
    const html = one({
      ...hexNut,
      words: { size: "M2×3.5×4", name: "Screw" },
    });
    expect(html).toContain("M2<wbr/>×3.5<wbr/>×4");
    expect(html).not.toMatch(/<wbr\/>[^×]/);
  });

  it("shows the name from the 48 px step in a cell two rows tall, whatever the size", () => {
    const html = one({
      ...hexNut,
      rowSpan: 2,
      words: { size: "M3×10×5", name: "Screw" },
    });
    expect(html).toContain("@min-[56px]:line-clamp-1");
    expect(html).toMatch(/hidden truncate @min-\[48px\]:block/);
    expect(html).not.toContain("@min-[56px]:block");
  });

  it("is a size container with 4 px of border and padding a side, in every state", () => {
    const plain = one(hexNut);
    expect(plain).toContain("@container");
    expect(plain).toMatch(/@container[^"]*border-0 bg-surface p-1 /);
    const low = one({ ...hexNut, state: "low" });
    expect(low).toMatch(
      /@container[^"]*border-2 border-on-warn-fill bg-warn-fill p-0\.5/,
    );
    const selected = one(hexNut, { selectedId: "x" });
    expect(selected).toMatch(
      /@container[^"]*border-2 border-on-accent bg-accent p-0\.5/,
    );
    // Empty cells are containers too, so every cell of a map is the same.
    expect(one({})).toMatch(/@container[^"]*border-0 bg-surface p-1 /);
  });

  it("an item without a size shows its name: the first word, then the rest, each cut on its own", () => {
    const html = one({
      state: "occupied",
      quantity: 3,
      itemName: "Compression Spring",
      words: { size: null, name: "Compression Spring" },
      itemCount: 1,
    });
    expect(html).toMatch(
      /class="type-caption-condensed min-w-0 truncate font-semibold">Compression</,
    );
    expect(html).toMatch(
      /class="type-caption-condensed block truncate font-semibold">Spring</,
    );
    expect(html).not.toContain("hyphens");
    expect(html).not.toContain("line-clamp-2");
  });

  it("a one-word name has a first line only", () => {
    const html = one({
      state: "occupied",
      quantity: 1,
      words: { size: null, name: "Deburring" },
      itemCount: 1,
    });
    expect(html.match(/type-caption-condensed/g)).toHaveLength(1);
  });

  it("several items: the first size with a '+1' that is never cut, '2 items', no quantity", () => {
    const html = one({
      state: "occupied",
      itemName: "2 items: Hex Nut M5, Washer M5",
      words: { size: "M5", name: "Hex Nut" },
      itemCount: 2,
    });
    expect(html).toContain(
      '<span class="type-code flex-none pl-0.5 font-bold">+1</span>',
    );
    expect(html).toMatch(
      /hidden truncate @min-\[48px\]:block text-muted">2 items</,
    );
    expect(html).not.toContain(">Hex Nut<");
    expect(html).not.toContain("type-code block");
  });

  it("several items without a size put the '+n' beside the first word", () => {
    const html = one({
      state: "occupied",
      words: { size: null, name: "Spring Washer" },
      itemCount: 3,
    });
    expect(html).toContain(">+2</span>");
  });
});

describe("a cell's quantity line", () => {
  it("in stock: the number alone, muted, no glyph", () => {
    const html = one(hexNut);
    expect(html).toContain(
      '<span class="type-code block text-muted">20</span>',
    );
    expect(html).not.toContain("<svg");
  });

  it("selected: the number is not muted", () => {
    const html = one(hexNut, { selectedId: "x" });
    expect(html).toContain('<span class="type-code block">20</span>');
    expect(html).not.toContain("text-muted");
  });

  it("low: the low glyph in the current colour before the number", () => {
    const html = one({ ...hexNut, state: "low", quantity: 6 });
    expect(html).toContain('aria-label="Low stock"');
    expect(html).toContain("fill-current");
    expect(html).toMatch(
      /aria-label="Low stock"[\s\S]*type-code font-bold">6</,
    );
    expect(html).not.toContain("text-muted");
  });

  it("out: the out glyph and a 0; selected, the glyph takes the current colour", () => {
    const out = one({ ...hexNut, state: "out", quantity: undefined });
    expect(out).toContain('aria-label="Out of stock"');
    expect(out).toContain("fill-danger-text");
    expect(out).toContain('type-code font-bold">0<');
    const selected = one(
      { ...hexNut, state: "out", quantity: undefined },
      { selectedId: "x" },
    );
    expect(selected).toContain('aria-label="Out of stock"');
    expect(selected).not.toContain("fill-danger-text");
    expect(selected).toContain("fill-current");
  });

  it("occupied at 0 because the item is in stock elsewhere: a 0 and no glyph", () => {
    const html = one({ ...hexNut, quantity: 0 });
    expect(html).toContain('<span class="type-code block text-muted">0</span>');
    expect(html).not.toContain("<svg");
  });

  it("several items, low: the low glyph alone; out: the out glyph with 0", () => {
    const several = { words: { size: "M5", name: "Hex Nut" }, itemCount: 2 };
    const low = one({ state: "low", ...several });
    expect(low).toContain('aria-label="Low stock"');
    expect(low).not.toMatch(/type-code font-bold">\d/);
    const out = one({ state: "out", ...several });
    expect(out).toContain('type-code font-bold">0<');
  });
});

describe("the range of a merged compartment", () => {
  it("an empty merged compartment shows its range, muted", () => {
    const html = render(
      <CompartmentMap
        rows={4}
        cols={6}
        compartments={[c("m", 3, 4, { colSpan: 2 })]}
      />,
    );
    expect(html).toContain(
      '<span class="type-code block truncate font-bold text-muted">E4-F4</span>',
    );
  });

  it("a selected empty cell shows its name in on-accent", () => {
    const html = one({}, { selectedId: "x" });
    expect(html).toContain(
      '<span class="type-code block truncate font-bold">A1</span>',
    );
  });

  it("an occupied merged cell shows its words and not its range", () => {
    const html = one({ ...hexNut, colSpan: 2, rowSpan: 2 });
    expect(html).not.toContain(">A1-B2<");
    expect(html).toContain(">Hex Nut<");
  });
});

describe("compartmentLabel with words", () => {
  it("always names the whole item and its size, in every state", () => {
    const spoken = (rest: Partial<MapCompartment>, sel = false) =>
      compartmentLabel(c("1", 0, 0, rest), sel);
    expect(spoken(hexNut)).toBe("A1, Hex Nut M3, 20 left");
    expect(
      spoken({
        state: "low",
        quantity: 6,
        itemName: "Socket Head Cap Screw M3×10",
      }),
    ).toBe("A1, Socket Head Cap Screw M3×10, 6 left, low");
    expect(spoken({ state: "out", itemName: "BHCS Machine Screw M4×10" })).toBe(
      "A1, BHCS Machine Screw M4×10, out",
    );
    expect(
      spoken({
        state: "occupied",
        itemName: "2 items: Hex Nut M5, Washer M5",
      }),
    ).toBe("A1, 2 items: Hex Nut M5, Washer M5, occupied");
    expect(
      spoken(
        {
          state: "occupied",
          quantity: 132,
          itemName: "Heat-Insert Nut M3×5×4",
        },
        true,
      ),
    ).toBe("A1, Heat-Insert Nut M3×5×4, 132 left, selected");
  });
});
