import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import { stockState } from "@/lib/stock-state";
import {
  buildTables,
  type TableMember,
  type VariantTable as VariantTableData,
} from "@/lib/variant-table";
import { COLUMNS_BEFORE_SCROLL, VariantTable } from "./variant-table";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

type Seed = {
  name: string;
  pictureChoice?: PictureChoice | null;
  spec?: string | null;
  material?: string | null;
  qty?: number;
  min?: number | null;
  step?: string;
  box?: string | null;
  places?: number;
  code?: string | null;
};

let counter = 0;
function member(input: Seed): TableMember {
  const quantity = input.qty ?? 10;
  const minQty = input.min ?? null;
  const box = input.box === undefined ? "Box 05" : input.box;
  const step = input.step;
  return {
    id: `id-${++counter}`,
    code: input.code === undefined ? `C${counter}` : input.code,
    kind: "part",
    name: input.name,
    spec: input.spec ?? null,
    material: input.material ?? null,
    pictureChoice: input.pictureChoice ?? null,
    quantity,
    minQty,
    state: stockState(quantity, minQty),
    place: step
      ? { step, box, spoken: box && box !== step ? `${box} / ${step}` : step }
      : null,
    placeCount: input.places ?? (step ? 1 : 0),
  };
}

const NOT_NARROWED = { narrowed: false, elsewhere: new Set<string>() };

function tableOf(
  seeds: Seed[],
  options: {
    narrowed: boolean;
    elsewhere: ReadonlySet<string>;
  } = NOT_NARROWED,
): VariantTableData {
  const tables = buildTables(seeds.map(member), options);
  const first = tables[0];
  if (!first) throw new Error("no table");
  return first;
}

/** The M3 screws of the owner's box, a few of them. */
const SCREWS: Seed[] = [
  { name: "BHCS Machine Screw", spec: "M3×6", qty: 48, step: "A1" },
  { name: "BHCS Machine Screw", spec: "M3×8", qty: 120, step: "B1" },
  { name: "SHCS Machine Screw", spec: "M3×8", qty: 35, step: "A2" },
  {
    name: "FHCS Machine Screw",
    spec: "M3×6",
    qty: 20,
    min: 50,
    step: "A3",
  },
  { name: "SHCS Machine Screw", spec: "M3×16", qty: 0, step: "D2" },
];

const html = (table: VariantTableData, legend: string[] = []) =>
  render(
    <VariantTable
      table={table}
      from="/inventory?category=machine-screw"
      legend={legend}
    />,
  );

describe("VariantTable", () => {
  it("each item in a cell is one link with its spoken name", () => {
    const out = html(tableOf(SCREWS));
    expect(out).toContain('aria-label="BHCS M3×6, 48, in Box 05 / A1"');
    expect(out).toContain(
      'aria-label="FHCS M3×6, 20 left, low, in Box 05 / A3"',
    );
    const links = out.match(/<a [^>]*>/g) ?? [];
    expect(links).toHaveLength(5);
    for (const link of links) {
      expect(link).toMatch(
        /href="\/i\/C\d+\?from=%2Finventory%3Fcategory%3Dmachine-screw"/,
      );
    }
  });

  it("an item with no code links by its id and a list at the plain address adds no from", () => {
    const table = tableOf([
      { name: "BHCS Machine Screw", spec: "M3×6", code: null, step: "A1" },
      { name: "SHCS Machine Screw", spec: "M3×8", code: null, step: "A2" },
    ]);
    const out = render(<VariantTable table={table} from="/inventory" />);
    expect(out).toMatch(/href="\/i\/id-\d+"/);
    expect(out).not.toContain("from=");
  });

  it("two items in one cell are stacked, each its own link", () => {
    const table = tableOf([
      { name: "BHCS Machine Screw", spec: "M3×6", qty: 5, step: "A1" },
      { name: "BHCS Machine Screw", spec: "M3 x 6", qty: 7, step: "A2" },
      { name: "SHCS Machine Screw", spec: "M3×8", qty: 9, step: "B1" },
    ]);
    const out = html(table);
    expect(out.match(/<a /g)).toHaveLength(3);
    expect(out).toContain('aria-label="BHCS M3×6, 5, in Box 05 / A1"');
    expect(out).toContain('aria-label="BHCS M3×6, 7, in Box 05 / A2"');
  });

  it("low and out show the glyph and the number", () => {
    const out = html(tableOf(SCREWS));
    expect(out).toContain('aria-label="Low stock"');
    expect(out).toContain('aria-label="Out of stock"');
    expect(out).toContain('aria-label="SHCS M3×16, out, in Box 05 / D2"');
    // The number is in the link whatever the state.
    expect(out).toMatch(/type-qty-sm">0</);
    expect(out).toMatch(/type-qty-sm">20</);
    // A plain in-stock cell has no glyph of its own.
    expect(out.match(/aria-label="In stock"/g)).toBeNull();
  });

  it("a dash is not a link and is named No …", () => {
    const out = html(tableOf(SCREWS));
    const dash =
      /<span role="img" aria-label="No FHCS M3×8 in this table"[^>]*>–<\/span>/;
    expect(out).toMatch(dash);
    // Every link is an item; the dashes add none.
    expect(out.match(/<a /g)).toHaveLength(5);
    expect(out).not.toMatch(/<a [^>]*>–/);
  });

  it("a dot is not a link and says why", () => {
    const narrowed = tableOf(SCREWS, { narrowed: true, elsewhere: new Set() });
    const out = html(narrowed);
    expect(out).toMatch(
      /<span role="img" aria-label="FHCS M3×8, not in these results"[^>]*>·<\/span>/,
    );
    const elsewhereKey = "machine-screw|M3|plain|8|fhcs";
    const other = tableOf(SCREWS, {
      narrowed: false,
      elsewhere: new Set([elsewhereKey]),
    });
    expect(html(other)).toMatch(
      /aria-label="FHCS M3×8, you have it under another category"[^>]*>·<\/span>/,
    );
    expect(html(other)).toContain('aria-label="No SHCS M3×6 in this table"');
  });

  it("every cell is at least 44 by 44", () => {
    const out = html(tableOf(SCREWS));
    // The link, the dash and the dot share one size: 52 px tall and 56 wide,
    // 56 and 88 from 1024 px. 3 rows by 3 columns: five items and four dashes.
    const sized = out.match(/min-h-13 min-w-14 lg:min-h-14 lg:min-w-22/g) ?? [];
    expect(sized).toHaveLength(9);
    // The head that holds no picture is still 44 px tall.
    expect(out).toContain("h-11 min-w-14");
  });

  it("the row heads are sticky", () => {
    const out = html(tableOf(SCREWS));
    const heads = out.match(/<th scope="row"[^>]*>/g) ?? [];
    expect(heads).toHaveLength(3);
    for (const head of heads) {
      expect(head).toContain("sticky left-0");
      expect(head).toContain("min-w-14");
      expect(head).toContain("border-r-wall");
      expect(head).toContain("bg-surface");
    }
    expect(out).toContain("×16");
  });

  it("a head shows a picture only for a drawn member", () => {
    const screws = html(tableOf(SCREWS));
    // Three heads, each with the picture of one of its members.
    expect(screws.match(/<picture/g)).toHaveLength(3);
    expect(screws).toContain("Button head (BHCS)");
    expect(screws).toContain("Socket head (SHCS)");
    const levers = html(
      tableOf([
        { name: "Wago lever connector", spec: "221-412", step: "A1" },
        { name: "Wago lever connector", spec: "221-413", step: "B1" },
      ]),
    );
    expect(levers).not.toContain("<picture");
    expect(levers).toContain("2-way");
    expect(levers).toContain("3-way");
  });

  it("the Unnamed column's visible label is 'Unnamed' and its hint line is shown", () => {
    const out = html(
      tableOf([
        { name: "Cap Self Tapping Screw", spec: "BT3×8", step: "A1" },
        { name: "Cap Self Tapping Screw", spec: "BT3×10", step: "B1" },
      ]),
    );
    expect(out).toContain(">Unnamed<");
    expect(out).toContain("Head not named in the item&#x27;s name");
    expect(out).toContain(
      "Unnamed: the item&#x27;s name does not say which head. Add BHCS or SHCS to the name to draw it.",
    );
    // No head picture for the Unnamed column.
    expect(out).not.toContain("<picture");
  });

  it("a table with no Unnamed column has no hint line", () => {
    expect(html(tableOf(SCREWS))).not.toContain("does not say which head");
  });

  it("a head takes the next drawn member when the first chose none, and draws a chosen drawing", () => {
    const none = html(
      tableOf([
        {
          name: "BHCS Machine Screw",
          spec: "M3×6",
          pictureChoice: { source: "none" },
          step: "A1",
        },
        { name: "BHCS Machine Screw", spec: "M3×8", step: "B1" },
      ]),
    );
    // One head, drawn from the M3×8 (the M3×6's choice of none is kept).
    expect(none.match(/<picture/g)).toHaveLength(1);
    expect(none).toContain("length=8");
    expect(none).not.toContain("length=6&");
    const chosen = html(
      tableOf([
        {
          name: "BHCS Machine Screw x100",
          spec: "M3×4",
          pictureChoice: {
            source: "drawing",
            drawing: {
              type: "bhcs",
              thread: "M3",
              length: 4,
              outerDiameter: null,
              material: "steel",
            },
          },
          step: "A1",
        },
        { name: "BHCS Machine Screw", spec: "M3×8", step: "B1" },
      ]),
    );
    expect(chosen.match(/<picture/g)).toHaveLength(1);
    expect(chosen).toContain("type=bhcs&amp;thread=M3&amp;length=4");
  });

  it("the head of a table of dowel pins is a picture of a dowel", () => {
    const out = html(
      tableOf(
        [10, 20].flatMap((length) => [
          { name: "D3 Dowel Pin", spec: `3×${length} mm`, material: "Steel" },
          { name: "D5 Dowel Pin", spec: `5×${length} mm`, material: "Steel" },
        ]),
      ),
    );
    expect(out.match(/<picture/g)).toHaveLength(2);
    expect(out).toContain("type=dowel&amp;length=10&amp;od=3");
    expect(out).toContain("type=dowel&amp;length=10&amp;od=5");
  });

  it("the sideways line shows only above five data columns", () => {
    const nut = (word: string): Seed => ({
      name: `${word} Nut`,
      spec: "M3",
      step: "A1",
    });
    const five = tableOf(["Hex", "Nyloc", "Square", "Flange", "Thin"].map(nut));
    expect(five.cols).toHaveLength(COLUMNS_BEFORE_SCROLL);
    expect(html(five)).not.toContain("Swipe sideways for more columns.");
    const six = tableOf(
      ["Hex", "Nyloc", "Square", "Flange", "Thin", "Wing"].map(nut),
    );
    expect(six.cols).toHaveLength(6);
    const out = html(six);
    expect(out).toContain("Swipe sideways for more columns.");
    // Under 1024 px only, and the card scrolls inside itself.
    expect(out).toMatch(/<p class="[^"]*lg:hidden[^"]*">Swipe sideways/);
    expect(out).toContain("overflow-x-auto overscroll-x-contain");
  });

  it("a box outside the most common box is a span that can be cut, the step a span that cannot", () => {
    const table = tableOf([
      { name: "BHCS Machine Screw", spec: "M3×6", step: "A1" },
      { name: "SHCS Machine Screw", spec: "M3×6", step: "A2" },
      { name: "FHCS Machine Screw", spec: "M3×6", step: "B2", box: "Box 03" },
    ]);
    const out = html(table);
    expect(out).toContain(
      '<span class="max-w-20 min-w-0 truncate">Box 03</span><span class="flex-none">B2</span>',
    );
    // In the table's own box only the step shows.
    expect(out).toContain('<span class="flex-none">A1</span>');
    expect(out).not.toContain(">Box 05</span>");
    // The title does not name one box, because there are two.
    expect(table.title).toBe("M3 machine screws");
  });

  it("the caption is the title, a ferrule leads its place with the colour and more places add +n", () => {
    const table = tableOf([
      {
        name: "Bootlace ferrule grey",
        spec: "0.75 mm²",
        qty: 100,
        step: "B1",
        places: 2,
      },
      { name: "Bootlace ferrule red", spec: "1 mm²", qty: 80, step: "C1" },
    ]);
    const out = html(table);
    expect(out).toContain("<caption");
    expect(out).toContain(">Ferrules · Box 05</caption>");
    expect(out).toContain(
      '<span class="flex-none">Grey</span><span class="flex-none">B1</span><span class="flex-none">+1</span>',
    );
    expect(out).toContain("in Box 05 / B1 and 1 more place");
  });

  it("the legend lines come under the table", () => {
    const out = html(tableOf(SCREWS), ["– means none in this table."]);
    expect(out).toContain("– means none in this table.</p>");
  });

  it("the dot of a cell and the dot that begins its legend line are one type role", () => {
    const out = html(
      tableOf(
        [
          { name: "BHCS Machine Screw", spec: "M3×6" },
          { name: "SHCS Machine Screw", spec: "M3×8" },
        ],
        { narrowed: true, elsewhere: new Set() },
      ),
      ["· means none among these results.", "– means none in this table."],
    );
    // Two dots in cells, one in the legend; the dash has no such role.
    expect(out.match(/type-dot/g)).toHaveLength(3);
    expect(out).toContain(
      '<p class="type-small m-0 text-muted"><span class="type-dot inline-block align-middle">·</span> means none among these results.</p>',
    );
    expect(out).toContain("– means none in this table.</p>");
    expect(out).not.toContain("text-[36px]");
  });

  it("300 cells render under 250 KB", () => {
    // 100 lengths by three heads. One item in ten is low and one in ten is
    // out: a box with more than that has a bigger problem than its size.
    const seeds: Seed[] = [];
    for (let length = 2; length <= 101; length++) {
      for (const head of ["BHCS", "SHCS", "FHCS"]) {
        const n = seeds.length;
        seeds.push({
          name: `${head} Machine Screw`,
          spec: `M3×${length}`,
          qty: n % 10 === 3 ? 0 : n % 10 === 6 ? 6 : 48,
          min: n % 10 === 6 ? 10 : null,
          step: `A${length}`,
        });
      }
    }
    const table = tableOf(seeds);
    expect(table.rows).toHaveLength(100);
    const out = html(table);
    const kilobytes = Buffer.byteLength(out) / 1024;
    console.info(`300 table cells: ${kilobytes.toFixed(1)} KB of HTML`);
    expect(kilobytes).toBeLessThan(250);
  });
});
