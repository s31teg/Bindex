import { createHash } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { binMapAxes } from "@/lib/bin-grid";
import { SIZE_STEPS_PX, sizeLevels } from "@/lib/size-lines";
import {
  binMapWidth,
  CompartmentMap,
  compartmentLabel,
  compartmentName,
  fitClasses,
  type MapCompartment,
  SIZE_STEP_CLASSES,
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
  props: {
    selectedId?: string;
    rows?: number;
    cols?: number;
    cellClassName?: string;
  } = {},
) => {
  const html = render(
    <CompartmentMap
      rows={props.rows ?? 2}
      cols={props.cols ?? 4}
      compartments={[c("x", 0, 0, rest)]}
      selectedId={props.selectedId}
      cellClassName={props.cellClassName}
    />,
  );
  return html.slice(html.indexOf('<div role="img" data-map-cell'));
};

/** One line of a size, as the cell draws it (a block that never wraps). */
const sizeLine = (text: string, face = "type-code font-bold") =>
  `<span class="block whitespace-nowrap ${face}">${text}</span>`;

/** The size of a cell: everything inside its data-cell-size span, to the span's end. */
const sizeOf = (html: string) => {
  const start = html.indexOf("<span data-cell-size");
  expect(start).toBeGreaterThanOrEqual(0);
  return html.slice(start);
};

/** The classes of the wrapper that shows a level from its step. */
const showFrom = (px: number) => `<span class="hidden @min-[${px}px]:block">`;
const hideFrom = (px: number) => `<span class="block @min-[${px}px]:hidden">`;

const hexNut: Partial<MapCompartment> = {
  state: "occupied",
  quantity: 20,
  itemName: "Wing nut M3",
  words: { size: "M3", name: "Wing nut" },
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
      "Wing nut",
      "20",
    ]);
    expect(html).not.toContain('aria-label="In stock"');
  });

  it("sets a short size once, on one line that never wraps, with the name hidden until its step", () => {
    const html = one(hexNut);
    expect(html).toContain(
      `<span data-cell-size="" class="block min-w-0">${sizeLine("M3")}</span>`,
    );
    // One copy of the text: no level is hidden behind another.
    expect(html.match(/>M3</g)).toHaveLength(1);
    expect(html).not.toContain("line-clamp");
    expect(html).toMatch(
      /class="type-caption-condensed hidden truncate @min-\[48px\]:block text-muted"/,
    );
  });

  it("uses the step a longer size needs, for the name and for the one line", () => {
    const html = one({
      ...hexNut,
      words: { size: "M3×10×5", name: "Screw" },
    });
    // Seven characters: one line from 50.4 px, the name from the 56 px step.
    expect(html).toContain(
      `${showFrom(50.4)}${sizeLine("M3×10×5")}</span>${hideFrom(50.4)}${sizeLine("M3×10")}${sizeLine("×5")}</span>`,
    );
    expect(html).toContain("@min-[56px]:block");
  });

  it("sets M2×3.5×4 as three levels, each in a nowrap block of its own and none left to the browser", () => {
    const html = one({
      ...hexNut,
      words: { size: "M2×3.5×4", name: "Screw" },
    });
    expect(sizeOf(html)).toContain(
      `<span data-cell-size="" class="block min-w-0">${showFrom(57.6)}${sizeLine("M2×3.5×4")}</span>` +
        `${hideFrom(57.6)}${showFrom(43.2)}${sizeLine("M2×3.5")}${sizeLine("×4")}</span>` +
        `${hideFrom(43.2)}${sizeLine("M2", "type-code-stack")}${sizeLine("×3.5", "type-code-stack")}${sizeLine("×4", "type-code-stack")}</span></span></span>`,
    );
    expect(html).not.toContain("<wbr");
    expect(html).not.toContain("line-clamp");
    expect(html).not.toContain("overflow-wrap");
    // The last level has no step: every cell holds it.
    expect(html).not.toContain("…");
  });

  it("breaks only between parts: before a ×, at a space, after a hyphen, never inside a number", () => {
    const lines = (size: string) =>
      sizeLevels(size).flatMap((level) => level.lines);
    for (const size of [
      "M10×100",
      "M2.5×12",
      "M3×5.7×10.5",
      "0.75 mm²",
      "221-413",
      "1/4-20×1",
    ]) {
      for (const line of lines(size)) {
        expect(line).not.toMatch(/^\.|\.$/u);
        expect(line.trim()).toBe(line);
      }
    }
    expect(lines("M10×100")).toContain("M10");
    expect(lines("M2.5×12")).toContain("M2.5");
    expect(lines("M3×5.7×10.5")).toContain("×10.5");
    expect(lines("0.75 mm²")).toEqual(["0.75 mm²", "0.75", "mm²"]);
    expect(lines("221-413")).toEqual(["221-413", "221-", "413"]);
  });

  it("falls to 10 px type only after every 12 px level, and cuts only a part no level holds", () => {
    const diode = one({ ...hexNut, words: { size: "1N4007", name: "Diode" } });
    expect(diode).toContain(
      `${showFrom(43.2)}${sizeLine("1N4007")}</span>${hideFrom(43.2)}${sizeLine("1N4007", "type-code-small")}`,
    );
    // A code that breaks between letters and digits is held whole, never cut.
    const chip = one({
      ...hexNut,
      words: { size: "SN74HC595N", name: "Shift register" },
    });
    expect(chip).not.toContain("…");
    expect(chip).toContain(sizeLine("SN74HC", "type-code-small"));
    // The cut is the one place an ellipsis is drawn: at the end of a line, set
    // in code, a text for each step of the cell, never by the browser.
    const cut = one({
      ...hexNut,
      words: { size: "ABCDEFGHIJ", name: "Part" },
    });
    expect(cut).toContain(sizeLine("ABCDE…", "type-code-small"));
    expect(cut).toContain(sizeLine("ABCDEFG…", "type-code-small"));
    expect(cut).not.toContain("text-ellipsis");
    // No size that fits whole is cut.
    expect(one(hexNut)).not.toContain("text-ellipsis");
    expect(
      one({ ...hexNut, words: { size: "M2×3.5×4", name: "Insert" } }),
    ).not.toContain("text-ellipsis");
  });

  it("has a class for every step, written whole, and no step without one", () => {
    expect(
      Object.keys(SIZE_STEP_CLASSES)
        .map(Number)
        .sort((a, b) => a - b),
    ).toEqual([...SIZE_STEPS_PX]);
    for (const [px, [show, hide]] of Object.entries(SIZE_STEP_CLASSES)) {
      expect(show).toBe(`@min-[${px}px]:block`);
      expect(hide).toBe(`@min-[${px}px]:hidden`);
    }
  });

  it("shows the name from the 48 px step in a cell two rows tall, whatever the size", () => {
    const html = one({
      ...hexNut,
      rowSpan: 2,
      words: { size: "M3×10×5", name: "Screw" },
    });
    // The size keeps its own levels; the name is not tied to them.
    expect(html).toContain(showFrom(50.4));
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
      itemName: "2 items: Wing nut M5, Washer M5",
      words: { size: "M5", name: "Wing nut" },
      itemCount: 2,
    });
    // The "+1" stands at the end of the size's first line, in its own type.
    expect(html).toContain(
      `<span class="flex min-w-0 justify-center">${sizeLine("M5")}<span class="flex-none type-code font-bold pl-0.5">+1</span></span>`,
    );
    expect(html).toMatch(
      /hidden truncate @min-\[48px\]:block text-muted">2 items</,
    );
    expect(html).not.toContain(">Wing nut<");
    expect(html).not.toContain("type-code block");
  });

  it("a '+1' stays on the first line of a size on three lines, and in 10 px type has no gap", () => {
    const stack = one({
      state: "occupied",
      words: { size: "M2×3.5×4", name: "Insert" },
      itemCount: 2,
    });
    expect(stack).toContain(
      `<span class="flex min-w-0 justify-center">${sizeLine("M2", "type-code-stack")}<span class="flex-none type-code-stack pl-0.5">+1</span></span>${sizeLine("×3.5", "type-code-stack")}${sizeLine("×4", "type-code-stack")}`,
    );
    const small = one({
      state: "occupied",
      words: { size: "M2.5×12", name: "Screw" },
      itemCount: 2,
    });
    expect(small).toContain(
      `<span class="flex min-w-0 justify-center">${sizeLine("M2.5", "type-code-small")}<span class="flex-none type-code-small">+1</span></span>${sizeLine("×12", "type-code-small")}`,
    );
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

  it("the glyph keeps its 20 px box and takes 2 px of the line above and below, so the line is 16 px", () => {
    for (const html of [
      one({ ...hexNut, state: "low", quantity: 6 }),
      one({ ...hexNut, state: "out", quantity: undefined }),
      one({ ...hexNut, state: "low", quantity: undefined, itemCount: 2 }),
      one({ ...hexNut, state: "low", quantity: 6 }, { selectedId: "x" }),
    ]) {
      expect(html).toMatch(/<svg[^>]*-my-0\.5/);
    }
    // In stock there is no glyph to adjust.
    expect(one(hexNut)).not.toContain("-my-0.5");
  });

  it("shows the glyph and the number of a low or out cell under a size on three lines", () => {
    const insert = { size: "M2×3.5×4", name: "Heat-set insert" };
    const low = one({ ...hexNut, state: "low", quantity: 5, words: insert });
    expect(low).toContain('aria-label="Low stock"');
    expect(low).toMatch(
      /type-code-stack">×4<\/span>[\s\S]*Low stock[\s\S]*>5<\/span>/,
    );
    const out = one({
      ...hexNut,
      state: "out",
      quantity: undefined,
      words: insert,
    });
    expect(out).toContain('aria-label="Out of stock"');
    expect(out).toMatch(/Out of stock[\s\S]*>0<\/span>/);
    const stocked = one({ ...hexNut, quantity: 120, words: insert });
    expect(stocked).toMatch(/type-code-stack">×4<\/span>[\s\S]*>120<\/span>/);
  });

  it("several items, low: the low glyph alone; out: the out glyph with 0", () => {
    const several = { words: { size: "M5", name: "Wing nut" }, itemCount: 2 };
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
    expect(html).toContain(">Wing nut<");
  });
});

describe("compartmentLabel with words", () => {
  it("always names the whole item and its size, in every state", () => {
    const spoken = (rest: Partial<MapCompartment>, sel = false) =>
      compartmentLabel(c("1", 0, 0, rest), sel);
    expect(spoken(hexNut)).toBe("A1, Wing nut M3, 20 left");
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
        itemName: "2 items: Wing nut M5, Washer M5",
      }),
    ).toBe("A1, 2 items: Wing nut M5, Washer M5, occupied");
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

describe("a cell with a picture", () => {
  const nut: Partial<MapCompartment> = {
    state: "occupied",
    quantity: 20,
    itemName: "Hex Nut M3",
    words: {
      size: "M3",
      name: "Hex Nut",
      material: "Carbon Steel",
      kind: "part",
    },
    itemCount: 1,
  };
  const noName = (html: string) => html.replace(/aria-label="[^"]*"/, "");
  /** The text of the cell: the picture has none. */
  const text = (html: string) =>
    words(noName(html).replace(/<picture[\s\S]*?<\/picture>/, ""));

  it("shows the size, the picture as a strip in place of the name, and the quantity", () => {
    const html = one(nut);
    expect(text(html)).toEqual(["M3", "20"]);
    expect(html).toContain("<picture");
    expect(html).toContain(
      "type=nut&amp;thread=M3&amp;material=steel&amp;size=44x24",
    );
    expect(html).toContain('media="(prefers-color-scheme: dark)"');
    expect(html).toContain('alt=""');
    expect(html).toContain('width="44"');
    expect(html).toContain('height="24"');
  });

  it("keeps the spoken label as it was", () => {
    expect(one(nut)).toContain('aria-label="A1, Hex Nut M3, 20 left"');
    expect(compartmentLabel(c("x", 0, 0, nut), false)).toBe(
      "A1, Hex Nut M3, 20 left",
    );
  });

  it("shows the strip 20 px high on a phone and 24 px from 1024 px, fitted to the cell", () => {
    const html = one(nut);
    expect(html).toMatch(
      /class="[^"]*\bh-4\b[^"]*\bw-auto\b[^"]*@min-\[48px\]:h-5\b[^"]*lg:@min-\[48px\]:h-6/,
    );
    expect(html).toContain("max-w-full");
  });

  it("gives 4 px back beside a low or out glyph, so the three lines still fit 52 px", () => {
    expect(one({ ...nut, state: "low", quantity: 6 })).toMatch(
      /class="[^"]*\bh-4\b[^"]*\blg:h-5\b/,
    );
    expect(one({ ...nut, state: "out", quantity: undefined })).toMatch(
      /class="[^"]*\bh-4\b[^"]*\blg:h-5\b/,
    );
  });

  it("shows it from 36 px inside the cell (every cell), where a name needs 48", () => {
    const html = one(nut);
    expect(html).toMatch(
      /data-cell-picture="" class="hidden @min-\[36px\]:block"/,
    );
    // Where the strip shows the size is on one line, whole, in every cell.
    expect(sizeOf(html)).toContain(sizeLine("M3"));
    expect(html).not.toContain("line-clamp");
  });

  it("waits for the room a longer size needs, as the name does", () => {
    // M3×12.5 is 7 characters: one line needs 56 px, so the picture waits for 56 px too.
    const html = one({
      ...nut,
      words: {
        size: "M3×12.5",
        name: "Socket Head Cap Screw",
        kind: "part",
      },
    });
    expect(html).toMatch(
      /data-cell-picture="" class="hidden @min-\[56px\]:block"/,
    );
    expect(html).toContain(showFrom(50.4));
  });

  it("shows the strip in the one line of a selected or low cell, with their colours unchanged", () => {
    const selected = one(nut, { selectedId: "x" });
    expect(selected).toContain("bg-accent");
    expect(selected).toContain("<picture");
    const low = one({ ...nut, state: "low", quantity: 6 });
    expect(low).toContain("bg-warn-fill");
    expect(low).toContain("<picture");
    expect(low).toContain('aria-label="Low stock"');
  });

  it("is left out for a cell with several items, a part with no size, and a part Bindex cannot draw", () => {
    expect(one({ ...nut, itemCount: 2 })).not.toContain("<picture");
    expect(
      one({ ...nut, words: { size: null, name: "Hex Nut" } }),
    ).not.toContain("<picture");
    const spring = one({
      ...nut,
      words: { size: "8×20", name: "Compression Spring" },
    });
    expect(spring).not.toContain("<picture");
    // Exactly the cell of today: size, name, quantity.
    expect(words(noName(spring))).toEqual(["8×20", "Compression Spring", "20"]);
    const tool = one({
      ...nut,
      words: { ...nut.words, kind: "tool" } as MapCompartment["words"],
    });
    expect(tool).not.toContain("<picture");
  });

  it("is on a merged cell too, and a low or out cell keeps its glyph and number", () => {
    const merged = one({ ...nut, colSpan: 2, rowSpan: 2 });
    expect(merged).toContain("<picture");
    const out = one({ ...nut, state: "out", quantity: undefined });
    expect(out).toContain('aria-label="Out of stock"');
    expect(out).toContain("<picture");
  });
});

describe("a cell with a chosen picture (amendment 48)", () => {
  const chosen = {
    source: "drawing",
    drawing: {
      type: "nut",
      thread: "M4",
      length: null,
      outerDiameter: null,
      material: "steel",
    },
  } as const;
  const base: Partial<MapCompartment> = {
    state: "occupied",
    quantity: 20,
    itemName: "Coupling nut M4",
    itemCount: 1,
  };

  it("draws the strip at the chosen drawing's address for a name Bindex does not read", () => {
    const html = one({
      ...base,
      words: {
        size: "M4",
        name: "Coupling nut",
        kind: "part",
        pictureChoice: chosen,
      },
    });
    expect(html).toContain("<picture");
    expect(html).toContain(
      "type=nut&amp;thread=M4&amp;material=steel&amp;size=44x24",
    );
  });

  it("shows the name line, as today, with no choice or with a chosen none", () => {
    for (const pictureChoice of [
      null,
      undefined,
      { source: "none" } as const,
    ]) {
      const html = one({
        ...base,
        words: {
          size: "M4",
          name: "Coupling nut",
          kind: "part",
          pictureChoice,
        },
      });
      expect(html).not.toContain("<picture");
      expect(html).toContain("Coupling nut");
    }
  });

  it("a chosen none on a part Bindex would draw shows the name line, not the strip", () => {
    const html = one({
      ...base,
      itemName: "Hex Nut M3",
      words: {
        size: "M3",
        name: "Hex Nut",
        kind: "part",
        pictureChoice: { source: "none" },
      },
    });
    expect(html).not.toContain("<picture");
    expect(html).toContain("Hex Nut");
  });

  it("a cell of several items draws no picture whatever the field says", () => {
    const html = one({
      ...base,
      itemCount: 2,
      words: {
        size: "M4",
        name: "Coupling nut",
        kind: "part",
        pictureChoice: chosen,
      },
    });
    expect(html).not.toContain("<picture");
  });
});

describe("fitClasses with a smaller room", () => {
  it("steps from 36 for the picture and from 48 for the name", () => {
    expect(fitClasses(2, 36)?.name).toBe("@min-[36px]:block");
    expect(fitClasses(0, 36)?.name).toBe("@min-[36px]:block");
    // Five characters (M3×12, M5×20) take 37 px: the step of 38, because a cell of a
    // 6-column box at 375 px has 39.8 px inside, which the step of 40 would miss.
    expect(fitClasses(5, 36)?.name).toBe("@min-[38px]:block");
    expect(fitClasses(6, 36)?.name).toBe("@min-[48px]:block");
    expect(fitClasses(2)?.name).toBe("@min-[48px]:block");
    // A longer size needs what it needs, whichever line is under it.
    expect(fitClasses(7, 36)?.name).toBe("@min-[56px]:block");
  });
});

describe("a run mark", () => {
  const mark = { order: 1, size: "M4×6", name: "SHCS Machine Screw" };

  it("shows the order, the size and the name, is ink, and says it", () => {
    const html = one({ run: mark });
    expect(html).toContain("border-on-inverse bg-inverse");
    expect(html).toContain("text-on-inverse");
    expect(html).not.toContain("bg-surface p-1");
    expect(html).toContain(
      'aria-label="A1, 1 in this run: SHCS Machine Screw M4×6"',
    );
    // The size comes in parts that never break inside, so "M4" and "×6" are two words here.
    expect(words(html.replace(/aria-label="[^"]*"/, ""))).toEqual([
      "1",
      "M4",
      "×6",
      "SHCS Machine Screw",
    ]);
    expect(html).toMatch(/data-run-order=""[^>]*>1</);
    // The empty compartment is not "empty" any more.
    expect(html).not.toContain(", empty");
  });

  it("never breaks a size inside a token: M10 and M2.5 stay whole", () => {
    for (const size of ["M10", "M2.5", "M2.5×10"]) {
      const html = one({ run: { order: 14, size, name: "Hex Nut" } });
      const head = size.split("×")[0] as string;
      expect(html).toContain(`<span class="whitespace-nowrap">${head}</span>`);
      // the run mark does not allow a break at any character
      const markup = html.slice(html.indexOf('data-run-order=""'));
      expect(markup.slice(0, markup.indexOf("Hex Nut"))).not.toContain(
        "overflow-wrap:anywhere",
      );
    }
  });

  it("gives every cell the class the run asks for, so none is left under the bar", () => {
    const html = one({}, { cellClassName: "scroll-mb-[calc(var(--x)+8rem)]" });
    expect(html).toContain("scroll-mb-[calc(var(--x)+8rem)]");
    expect(one({})).not.toContain("scroll-mb-");
  });

  it("adds its words to what a held part already says", () => {
    expect(
      compartmentLabel(
        c("h", 0, 3, {
          state: "occupied",
          quantity: 210,
          itemName: "Hex Nut M4",
          run: { order: 3, size: "M4×8", name: "SHCS Machine Screw" },
        }),
        false,
      ),
    ).toBe("D1, Hex Nut M4, 210 left, 3 in this run: SHCS Machine Screw M4×8");
  });

  it("selected wins over a run mark", () => {
    const html = one({ run: mark }, { selectedId: "x" });
    expect(html).toContain("bg-accent");
    expect(html).toContain("border-on-accent");
    expect(html).not.toContain("bg-inverse");
    expect(html).not.toContain("data-run-order");
    expect(html).toContain("1 in this run: SHCS Machine Screw M4×6, selected");
  });

  it("a map with no run field renders exactly as before", () => {
    // The hash is of this markup as the component makes it now. It was recomputed when the held part's
    // size became lines the component sets itself (amendment 27(b)): that markup changed on purpose.
    // What stays pinned is everything else, and the next test says a map without a run field is the
    // same as one whose run is absent.
    const cells: MapCompartment[] = [
      c("a1", 0, 0, { state: "occupied" }),
      c("b2", 1, 1, {
        state: "occupied",
        quantity: 132,
        itemName: "Heat-set insert",
        words: {
          size: "M3×5×4",
          name: "Heat-set insert",
          material: "Brass",
          kind: "part",
        },
        itemCount: 1,
      }),
      c("c3", 2, 2, {
        state: "low",
        quantity: 8,
        itemName: "Hex Nut M3",
        words: { size: "M3", name: "Hex Nut" },
        itemCount: 1,
      }),
      c("d2", 1, 3, { state: "out" }),
      c("e3", 2, 4, { rowSpan: 2, colSpan: 2 }),
      c("f1", 0, 5, {
        state: "occupied",
        quantity: 4,
        words: { size: null, name: "Wago lever connector" },
        itemCount: 2,
      }),
    ];
    const markup = [
      render(<CompartmentMap rows={4} cols={6} compartments={cells} />),
      render(
        <CompartmentMap
          rows={4}
          cols={6}
          compartments={cells}
          onSelect={() => {}}
          selectedId="c3"
        />,
      ),
      render(
        <CompartmentMap
          rows={4}
          cols={6}
          compartments={cells}
          selectedId="b2"
          label="Box 06 compartments"
        />,
      ),
      render(<CompartmentMapKey />),
    ].join("\n");
    expect(createHash("sha256").update(markup).digest("hex")).toBe(
      "0771bc063125f9513a9f9c5b5dc16d086f1fa8d0a8cc8897ce98d0060f6c4aea",
    );
  });

  it("a cell whose run is absent renders the same as a cell with no run field", () => {
    const held = c("a1", 0, 0, {
      state: "low",
      quantity: 5,
      itemName: "Heat-set insert",
      words: { size: "M2×3.5×4", name: "Heat-set insert", kind: "part" },
      itemCount: 1,
    });
    const without = render(
      <CompartmentMap rows={2} cols={6} compartments={[held]} />,
    );
    const absent = render(
      <CompartmentMap
        rows={2}
        cols={6}
        compartments={[{ ...held, run: undefined }]}
      />,
    );
    expect(absent).toBe(without);
  });

  it("the key of a run's map says In this run, in ink, in place of Selected", () => {
    const html = render(<CompartmentMapKey run />);
    const list = [...html.matchAll(/<\/span>([A-Za-z ]+)<\/li>/g)].map(
      (m) => m[1],
    );
    expect(list).toEqual(["Empty", "Low", "Out", "In this run"]);
    expect(html).toContain("bg-inverse");
    expect(html).not.toContain("Selected");
  });
});

// --- An organiser box's map is what it always was ------------------------------------------

/** Box 01 of the sample: 6 x 4 with E3-F4 merged, a part in B2, a low one in B1, an out one, and a selected cell. */
const ORGANISER_CELLS: MapCompartment[] = (() => {
  const cells: MapCompartment[] = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 6; c++) {
      if (r >= 2 && c >= 4) continue;
      cells.push({ id: `${r}-${c}`, rowIdx: r, colIdx: c, state: "empty" });
    }
  }
  cells.push({
    id: "merged",
    rowIdx: 2,
    colIdx: 4,
    rowSpan: 2,
    colSpan: 2,
    state: "empty",
  });
  const set = (id: string, over: Partial<MapCompartment>) => {
    const i = cells.findIndex((x) => x.id === id);
    cells[i] = { ...(cells[i] as MapCompartment), ...over };
  };
  set("1-1", {
    state: "occupied",
    quantity: 132,
    itemName: "Heat-set insert M3×5×4",
    words: {
      size: "M3×5×4",
      name: "Heat-set insert",
      material: "brass",
      kind: "part",
    },
    itemCount: 1,
  });
  set("0-1", {
    state: "low",
    quantity: 8,
    words: { size: "M2×3.5×4", name: "Heat-set insert" },
    itemCount: 1,
  });
  set("0-2", {
    state: "out",
    words: { size: null, name: "Hex nut" },
    itemCount: 1,
  });
  set("2-0", {
    state: "occupied",
    quantity: 4,
    words: { size: null, name: "2.5 mm hex driver" },
    itemCount: 2,
  });
  return cells;
})();

describe("an organiser box's map with the Gridfinity code in the project", () => {
  it("is exactly the markup the map drew before bin grids (a file taken from the code as it was)", async () => {
    const html = render(
      <>
        <CompartmentMap
          rows={4}
          cols={6}
          compartments={ORGANISER_CELLS}
          selectedId="1-1"
          onSelect={() => {}}
          label="Box 01 compartments"
        />
        <CompartmentMap
          rows={4}
          cols={6}
          compartments={ORGANISER_CELLS}
          label="Box 01 compartments, static"
        />
      </>,
    );
    await expect(html).toMatchFileSnapshot(
      "../../test/fixtures/organiser-map.html",
    );
  });

  it("draws no Front, no free area and no split unit, whatever the bin props are", () => {
    const html = render(
      <CompartmentMap
        rows={4}
        cols={6}
        compartments={ORGANISER_CELLS}
        onSelect={() => {}}
        rowPx={60}
        windowed
      />,
    );
    expect(html).not.toContain("Front");
    expect(html).not.toContain("data-free");
    expect(html).not.toContain("data-bin-map");
  });
});

// --- A bin grid --------------------------------------------------------------------------------

/** A bin as the map gets it: cells of 21 mm, so a 1 x 5 unit bin is 2 x 10 cells. */
const bin = (
  id: string,
  rowIdx: number,
  colIdx: number,
  rowSpan: number,
  colSpan: number,
  rest: Partial<MapCompartment> = {},
): MapCompartment => ({
  id,
  rowIdx,
  colIdx,
  rowSpan,
  colSpan,
  state: "empty",
  name: id,
  spoken: `${id}, place`,
  ...rest,
});

const spansOf = (cells: readonly MapCompartment[]) =>
  cells.map((x) => ({
    rowIdx: x.rowIdx,
    colIdx: x.colIdx,
    rowSpan: x.rowSpan ?? 1,
    colSpan: x.colSpan ?? 1,
  }));

describe("a bin one unit tall that holds a part with a picture", () => {
  const screw = (rest: Partial<MapCompartment> = {}) =>
    bin("Bin 5", 0, 0, 2, 2, {
      state: "occupied",
      quantity: 12,
      itemName: "Socket cap screw M4×10",
      itemCount: 1,
      words: {
        size: "M4×10",
        name: "Socket Cap Screw",
        material: "Steel",
        kind: "part",
      },
      ...rest,
    });
  const draw = (cell: MapCompartment, rowPx?: 44 | 60, half = false) =>
    render(
      <CompartmentMap
        rows={4}
        cols={4}
        compartments={[cell]}
        axes={binMapAxes(4, 4, spansOf([cell]), half)}
        onSelect={() => {}}
        {...(rowPx ? { rowPx } : {})}
      />,
    );

  it("shows its size and its quantity only: 36 px inside holds two lines, not three", () => {
    const html = draw(screw());
    expect(html).toContain("M4");
    expect(html).toContain(">12<");
    expect(html).not.toContain("data-cell-picture");
    expect(html).not.toContain("<picture");
    expect(html).not.toContain("Socket Cap Screw</span>");
  });

  it("keeps the picture where the unit is 60 px (Arrange bins), where the bin is two units tall, and on a half-unit map", () => {
    expect(draw(screw(), 60)).toContain("data-cell-picture");
    expect(draw({ ...screw(), rowSpan: 4 })).toContain("data-cell-picture");
    expect(draw(screw(), 44, true)).toContain("data-cell-picture");
  });
});

describe("a bin grid's map", () => {
  // 3 x 2 units: Bin 1 is 1 x 2, two 0.5 x 1 bins sit in D... column unit 1.
  const bins = [
    bin("Bin 1", 0, 0, 4, 2),
    bin("Bin 2", 0, 2, 2, 1),
    bin("Bin 3", 0, 3, 2, 1),
  ];
  const axes = binMapAxes(4, 6, spansOf(bins));
  const html = render(
    <CompartmentMap
      rows={4}
      cols={6}
      compartments={bins}
      axes={axes}
      onSelect={() => {}}
      label="Drawer 2 bins, back at the top"
    />,
  );

  it("says Front under it and names its group", () => {
    expect(html).toContain("Front");
    expect(html).toContain('aria-label="Drawer 2 bins, back at the top"');
  });

  it("draws a whole unit as one track and a split unit as two, each at least 44 px", () => {
    // Columns: unit A whole, unit B split in two, unit C whole = 4 tracks.
    expect(html).toContain(
      "grid-template-columns:repeat(4, minmax(44px, 1fr))",
    );
    // Rows: two units, both whole; 44 px each on the drawer page.
    expect(html).toContain("grid-template-rows:44px 44px");
  });

  it("keeps the letters per unit, centred over the split unit", () => {
    expect(html).toContain("grid-column:2 / span 2");
    expect(html).toMatch(/data-col-head=""[^>]*>B</);
  });

  it("draws a free area for every track nothing covers, spoken by its name", () => {
    expect(html).toContain('aria-label="C1, free unit"');
    expect(html).toContain('aria-label="B2, left half, free"');
    expect(html).toContain('aria-label="B2, right half, free"');
    expect(html).not.toContain('aria-label="A1, free unit"');
  });

  it("says a bin's place with its name, and shows an empty bin's name", () => {
    expect(html).toContain('aria-label="Bin 1, place, empty"');
    expect(html).toContain(">Bin 2<");
  });

  it("makes free areas buttons only when told, and chosen ones ink", () => {
    expect(html).not.toContain('data-free="" tabindex');
    const withFree = render(
      <CompartmentMap
        rows={4}
        cols={6}
        compartments={bins}
        axes={axes}
        onSelect={() => {}}
        onFree={() => {}}
        chosen={[{ rowIdx: 0, colIdx: 4, rowSpan: 2, colSpan: 2 }]}
        label="x"
      />,
    );
    expect(withFree).toMatch(
      /<button[^>]*data-free=""[^>]*aria-label="C1, free unit, chosen"/,
    );
    expect(withFree).toContain("bg-inverse");
  });

  it("draws an outline at the target with its range", () => {
    const out = render(
      <CompartmentMap
        rows={4}
        cols={6}
        compartments={bins}
        axes={axes}
        outline={{
          span: { rowIdx: 2, colIdx: 2, rowSpan: 2, colSpan: 2 },
          text: "B2",
        }}
        label="x"
      />,
    );
    expect(out).toContain("data-outline");
    expect(out).toContain(">B2<");
  });

  it("shows a height line only when the cell has one, and keeps a tool's leading number and unit together", () => {
    const tall = bin("Bin 1", 0, 0, 10, 2, {
      state: "occupied",
      quantity: 1,
      itemName: "2.5 mm hex driver",
      words: { size: null, name: "2.5 mm hex driver", kind: "tool" },
      itemCount: 1,
      height: "6U",
    });
    const out = render(
      <CompartmentMap
        rows={12}
        cols={2}
        compartments={[tall]}
        axes={binMapAxes(12, 2, spansOf([tall]))}
        label="x"
      />,
    );
    expect(out).toContain("data-cell-height");
    expect(out).toContain(">6U<");
    expect(out).toContain(">2.5 mm<");
    expect(out).toContain(">hex driver<");
    expect(
      render(
        <CompartmentMap
          rows={4}
          cols={6}
          compartments={bins}
          axes={axes}
          label="x"
        />,
      ),
    ).not.toContain("data-cell-height");
  });

  it("windows a map with split rows at eight rows when asked, and not a whole-unit one", () => {
    const halfRows = bin("Bin 1", 0, 0, 3, 2);
    const split = render(
      <CompartmentMap
        rows={12}
        cols={4}
        compartments={[halfRows]}
        axes={binMapAxes(12, 4, spansOf([halfRows]))}
        windowed
        rowPx={60}
        label="x"
      />,
    );
    expect(split).toContain("data-windowed");
    const whole = render(
      <CompartmentMap
        rows={12}
        cols={4}
        compartments={[bin("Bin 1", 0, 0, 4, 2)]}
        axes={binMapAxes(12, 4, [])}
        windowed
        rowPx={60}
        label="x"
      />,
    );
    expect(whole).not.toContain("data-windowed");
    // Whole units on the Arrange page are 60 px rows, split rows 44 px.
    expect(split).toContain("60px");
    expect(split).toContain("44px");
  });

  it("every track is a 44 px target at least", () => {
    expect(html).not.toMatch(/minmax\((?!44px)\d+px/);
  });
});

describe("binMapWidth", () => {
  it("is the natural width of a bin map's box: 46 px a track, 2 for the walls, 16 of room, the 24 px row numbers and the box's 2 px border", () => {
    // 9 whole units across (18 cells): 9 x 46 + 2 + 16 + 24 + 2.
    expect(binMapWidth(18, binMapAxes(12, 18, []))).toBe(458);
    // A unit a half edge cuts is a track a cell: 10 tracks at 19 cells.
    expect(binMapWidth(19, binMapAxes(12, 19, []))).toBe(10 * 46 + 44);
    expect(binMapWidth(18, binMapAxes(12, 18, [], true))).toBe(18 * 46 + 44);
  });

  it("is what the map draws: its inner minimum width is this less the row numbers and the border", () => {
    const axes = binMapAxes(12, 18, []);
    const html = render(
      <CompartmentMap rows={12} cols={18} compartments={[]} axes={axes} />,
    );
    expect(html).toContain(`min-width:${binMapWidth(18, axes) - 26}px`);
  });
});
