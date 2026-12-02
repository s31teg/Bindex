import { describe, expect, it } from "vitest";
import type { CategoryFact } from "./category-chips";
import { categoryIndex } from "./category-chips";
import { readPart } from "./part-kind/read";
import { partDrawing } from "./part-picture";
import type { PictureChoice } from "./picture-choice/choice";
import { threadSize } from "./spec";
import { stockState } from "./stock-state";
import {
  buildTables,
  cellLabel,
  elsewhereKeys,
  isTablePlace,
  placeLine,
  planCategoryView,
  TABLE_MEMBERS_MAX,
  type TableMember,
  type TablePlace,
  tablePlace,
  variantKey,
  variantShort,
} from "./variant-table";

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
  category?: string | null;
};

let counter = 0;
function seed(input: Seed): { fact: CategoryFact; member: TableMember } {
  const id = `id-${++counter}`;
  const quantity = input.qty ?? 10;
  const minQty = input.min ?? null;
  const spec = input.spec ?? null;
  const step = input.step;
  const box = input.box === undefined ? "Box 05" : input.box;
  return {
    fact: {
      id,
      code: null,
      kind: "part",
      name: input.name,
      spec,
      material: input.material ?? null,
      category: input.category ?? null,
      quantity,
      minQty,
      size: threadSize(spec),
      state: stockState(quantity, minQty),
    },
    member: {
      id,
      code: null,
      kind: "part",
      name: input.name,
      spec,
      material: input.material ?? null,
      pictureChoice: input.pictureChoice ?? null,
      quantity,
      minQty,
      state: stockState(quantity, minQty),
      place: step
        ? {
            step,
            box,
            spoken: box && box !== step ? `${box} / ${step}` : step,
          }
        : null,
      placeCount: input.places ?? (step ? 1 : 0),
    },
  };
}

const members = (seeds: Seed[]) => seeds.map((s) => seed(s).member);
const NOT_NARROWED = { narrowed: false, elsewhere: new Set<string>() };
const tableOf = (seeds: Seed[], options = NOT_NARROWED) =>
  buildTables(members(seeds), options);
const labels = (axes: { label: string }[]) => axes.map((a) => a.label);
/** The text of each cell: its count, "–" or "·". */
const grid = (table: ReturnType<typeof buildTables>[number]) =>
  table.cells.map((row) =>
    row.map((cell) =>
      cell.type === "items"
        ? cell.members.map((m) => m.quantity).join("+")
        : cell.type === "none"
          ? "–"
          : "·",
    ),
  );

/** The M3 machine screws of Box 05 (design/screens.md, "Sample data for the category and run screens"). */
function ownerBox(): Seed[] {
  const rows: [string, string, number, string, number?][] = [
    ["BHCS", "6", 48, "A1"],
    ["BHCS", "8", 120, "B1"],
    ["BHCS", "10", 60, "C1"],
    ["BHCS", "12", 60, "D1"],
    ["BHCS", "16", 25, "E1"],
    ["BHCS", "20", 8, "F1", 10],
    ["SHCS", "8", 35, "A2"],
    ["SHCS", "10", 40, "B2"],
    ["SHCS", "12", 80, "C2"],
    ["SHCS", "16", 0, "D2"],
    ["SHCS", "20", 22, "E2"],
    ["SHCS", "25", 15, "F2"],
    ["FHCS", "6", 20, "A3"],
    ["FHCS", "10", 30, "B3"],
    ["FHCS", "12", 40, "C3"],
    ["FHCS", "16", 12, "D3"],
    ["FHCS", "25", 10, "E3"],
    ["FHCS", "30", 9, "F3"],
  ];
  return rows.map(([head, length, qty, step, min]) => ({
    name: `${head} Machine Screw`,
    spec: `M3×${length}`,
    qty,
    min: min ?? null,
    step,
  }));
}

describe("tablePlace", () => {
  const place = (name: string, spec: string | null, material?: string) => {
    const reading = readPart({ name, spec, material });
    if (!reading) throw new Error(`not read: ${name}`);
    return tablePlace(reading);
  };

  it("places what is read in a cell, and says why when it cannot", () => {
    expect(place("SHCS Machine Screw", "M3×12")).toEqual({
      kind: "machine-screw",
      tableKey: "machine-screw|M3|plain",
      split: { thread: "M3", finish: "plain" },
      rowKey: "12",
      colKey: "shcs",
    });
    expect(place("BHCS Machine Screw", null)).toEqual({ reason: "no-size" });
    // A standard of another head after the size leaves it unread.
    expect(place("BHCS Machine Screw", "M3×12 DIN912")).toEqual({
      reason: "no-size",
    });
    expect(place("SHCS Machine Screw", "M3×12 DIN912")).toEqual(
      place("SHCS Machine Screw", "M3×12"),
    );
    expect(place("SHCS Machine Screw", "M3×12 A2")).toEqual(
      place("SHCS Machine Screw", "M3×12"),
    );
    expect(place("Hex Head Cap Screw", "M6×20")).toEqual({ reason: "no-head" });
    expect(place("SHCS Machine Screw Half Thread", "M3×12")).toEqual({
      reason: "half",
    });
    expect(place("Black Brass Washer", "M3")).toEqual({ reason: "finish" });
    expect(place("Lock nut", "M3")).toEqual({ reason: "no-style" });
    expect(place("Hex Nut", "M3×5")).toEqual({ reason: "no-size" });
    expect(place("Lock washer", "M3")).toEqual({ reason: "no-style" });
    expect(place("Heat-set insert", null)).toEqual({ reason: "no-size" });
    expect(place("Wago 221-413 3-way", null)).toEqual({
      kind: "lever-connector",
      tableKey: "lever-connector",
      split: {},
      rowKey: "221-4",
      colKey: "3",
    });
    // A number and a count that disagree give no count of ways.
    expect(place("Wago 221-413 2-way", null)).toEqual({ reason: "no-ways" });
    expect(place("Lever connector", null)).toEqual({ reason: "no-ways" });
    expect(place("Ferrule grey", null)).toEqual({ reason: "no-size" });
    expect(place("Spade connector red", null)).toEqual({ reason: "no-type" });
    expect(place("Ring terminal M4 0.5-1.5mm²", null)).toEqual({
      reason: "no-colour",
    });
    expect(place("Red ring terminal", null)).toEqual({ reason: "no-stud" });
    expect(place("Red female spade", null)).toEqual({ reason: "no-tab" });
    expect(place("Red butt splice", null)).toMatchObject({
      tableKey: "crimp-terminal|butt",
      rowKey: "all",
      colKey: "red",
    });
    expect(isTablePlace(place("Hex Nut", "M3"))).toBe(true);
    expect(isTablePlace(place("Hex Nut", "M3×5"))).toBe(false);
  });

  it("names a variant by its table, row and column", () => {
    const p = place("SHCS Machine Screw", "M3×12") as TablePlace;
    expect(variantKey(p)).toBe("machine-screw|M3|plain|12|shcs");
    // The colour of a ferrule is not part of its variant.
    const grey = place("Ferrule grey", "0.75 mm²") as TablePlace;
    const white = place("Ferrule white", "0.75 mm²") as TablePlace;
    expect(variantKey(grey)).toBe("ferrule|insulated|0.75|single");
    expect(variantKey(white)).toBe(variantKey(grey));
  });
});

describe("variantShort", () => {
  it("is the short label of every kind", () => {
    const short = (name: string, spec: string | null, rowLabel: string) => {
      const reading = readPart({ name, spec });
      if (!reading) throw new Error(name);
      return variantShort(tablePlace(reading) as TablePlace, rowLabel);
    };
    expect(short("SHCS Machine Screw", "M3×12", "×12")).toBe("SHCS M3×12");
    expect(short("Hex Nut", "M3", "M3")).toBe("Hex nut M3");
    expect(short("Nyloc Nut", "M4", "M4")).toBe("Nyloc nut M4");
    expect(short("Flat Washer", "M3", "M3")).toBe("Flat washer M3");
    expect(short("Heat-set insert", "M3×5×4", "M3×5×4")).toBe("Insert M3×5×4");
    expect(short("Wago 221-413", null, "221")).toBe("221-413");
    expect(short("Wago 221-615", null, "221")).toBe("221-615");
    expect(short("Wago 222-412", null, "222")).toBe("222-412");
    expect(short("Wago 221 3-way", null, "221")).toBe("221 3-way");
    expect(short("Lever connector 3-way", null, "No number")).toBe(
      "Lever connector 3-way",
    );
    expect(short("Ferrule", "0.75 mm²", "0.75 mm²")).toBe(
      "Ferrule 0.75 mm², single",
    );
    expect(short("Twin ferrule", "2 x 0.75 mm²", "0.75 mm²")).toBe(
      "Ferrule 0.75 mm², twin",
    );
    expect(short("Uninsulated ferrule", "1.5 mm²", "1.5 mm²")).toBe(
      "Uninsulated ferrule 1.5 mm², single",
    );
    expect(short("Red ring terminal", "M4", "M4")).toBe("Red ring terminal M4");
    expect(short("Red butt splice", null, "Splice")).toBe("Red butt splice");
    expect(short("Red female spade", "6.3 mm", "6.3 mm")).toBe(
      "Red female blade 6.3 mm",
    );
    expect(short("Blue male blade", "4.8 mm", "4.8 mm")).toBe(
      "Blue male blade 4.8 mm",
    );
    expect(short("Yellow fork terminal", "M5", "M5")).toBe(
      "Yellow fork terminal M5",
    );
  });
});

describe("the tables", () => {
  it("the owner's box is one M3 table, BHCS SHCS FHCS, lengths 6 to 30 in number order", () => {
    const seeds = ownerBox();
    const all = seeds.map(seed);
    // The Box 02 screw with an empty Size field is grouped but not in a cell.
    const loose = seed({
      name: "BHCS Machine Screw",
      qty: 30,
      step: "F1",
      box: "Box 02",
    });
    const nut = seed({ name: "Hex Nut", spec: "M3", step: "A4" });
    const facts = [...all.map((s) => s.fact), loose.fact, nut.fact];
    const index = categoryIndex(facts);
    const view = facts.filter((f) =>
      index.members("machine-screw").includes(f.id),
    );
    const plan = planCategoryView(view);
    expect(plan.tooMany).toBe(false);
    expect(plan.tableIds).toHaveLength(18);
    expect(plan.looseIds).toEqual([loose.fact.id]);
    // One nut is one cell: an ordinary row.
    expect(planCategoryView([nut.fact]).looseIds).toEqual([nut.fact.id]);

    const tables = buildTables(
      all
        .filter((s) => plan.tableIds.includes(s.member.id))
        .map((s) => s.member),
      NOT_NARROWED,
    );
    expect(tables).toHaveLength(1);
    const table = tables[0] as (typeof tables)[number];
    expect(table.title).toBe("M3 machine screws · Box 05");
    expect(table.kind).toBe("machine-screw");
    expect(labels(table.rows)).toEqual([
      "×6",
      "×8",
      "×10",
      "×12",
      "×16",
      "×20",
      "×25",
      "×30",
    ]);
    expect(labels(table.cols)).toEqual(["BHCS", "SHCS", "FHCS"]);
    expect(table.cols.map((c) => c.spoken)).toEqual([
      "Button head (BHCS)",
      "Socket head (SHCS)",
      "Flat head (FHCS)",
    ]);
    expect(grid(table)).toEqual([
      ["48", "–", "20"],
      ["120", "35", "–"],
      ["60", "40", "30"],
      ["60", "80", "40"],
      ["25", "0", "12"],
      ["8", "22", "–"],
      ["–", "15", "10"],
      ["–", "–", "9"],
    ]);
    expect(table.majorityBox).toBe("Box 05");
    // Each column has the picture of a member partDrawing draws.
    expect(table.picture.map((m) => m?.name)).toEqual([
      "BHCS Machine Screw",
      "SHCS Machine Screw",
      "FHCS Machine Screw",
    ]);
  });

  it("a column's picture is the first member in row order that partDrawing draws", () => {
    // "x100" is read (a pack count) but partDrawing does not draw it, and it is
    // the shortest, so it comes first in row order: the picture is the next one.
    const [table] = tableOf([
      { name: "BHCS Machine Screw x100", spec: "M3×4" },
      { name: "BHCS Machine Screw", spec: "M3×8" },
      { name: "SHCS Machine Screw x100", spec: "M3×4" },
    ]);
    expect(table?.rows.map((r) => r.label)).toEqual(["×4", "×8"]);
    expect(table?.cols.map((c) => c.label)).toEqual(["BHCS", "SHCS"]);
    const first = table?.cells[0]?.[0];
    expect(first?.type).toBe("items");
    const undrawn = first?.type === "items" ? first.members[0] : undefined;
    expect(undrawn && partDrawing(undrawn)).toBeNull();
    expect(table?.picture[0]).toMatchObject({
      name: "BHCS Machine Screw",
      spec: "M3×8",
    });
    // No member of the SHCS column is drawn: no picture.
    expect(table?.picture[1]).toBeNull();
  });

  it("a column whose first drawn member chose none takes its head from the next drawn member", () => {
    const [table] = tableOf([
      {
        name: "BHCS Machine Screw",
        spec: "M3×6",
        pictureChoice: { source: "none" },
      },
      { name: "BHCS Machine Screw", spec: "M3×8" },
    ]);
    expect(table?.rows.map((r) => r.label)).toEqual(["×6", "×8"]);
    expect(table?.picture[0]).toMatchObject({ spec: "M3×8" });
  });

  it("a column whose every drawn member chose none has no head picture", () => {
    const [table] = tableOf([
      {
        name: "BHCS Machine Screw",
        spec: "M3×6",
        pictureChoice: { source: "none" },
      },
      {
        name: "BHCS Machine Screw",
        spec: "M3×8",
        pictureChoice: { source: "none" },
      },
    ]);
    expect(table?.picture).toEqual([null]);
  });

  it("a member with a chosen drawing can head the column, though Bindex would draw nothing for it", () => {
    const chosen: PictureChoice = {
      source: "drawing",
      drawing: {
        type: "bhcs",
        thread: "M3",
        length: 4,
        outerDiameter: null,
        material: "steel",
      },
    };
    const [table] = tableOf([
      {
        name: "BHCS Machine Screw x100",
        spec: "M3×4",
        pictureChoice: chosen,
      },
      { name: "BHCS Machine Screw", spec: "M3×8" },
    ]);
    expect(table?.picture[0]).toMatchObject({
      name: "BHCS Machine Screw x100",
      pictureChoice: chosen,
    });
  });

  it("rows sort by number, not by the order given", () => {
    const [table] = tableOf([
      { name: "SHCS Machine Screw", spec: "M3×100" },
      { name: "SHCS Machine Screw", spec: "M3×20" },
      { name: "SHCS Machine Screw", spec: "M3×3" },
      { name: "SHCS Machine Screw", spec: "M3×8" },
    ]);
    expect(labels(table?.rows ?? [])).toEqual(["×3", "×8", "×20", "×100"]);
  });

  it("a missing variant is a dash", () => {
    const [table] = tableOf([
      { name: "BHCS Machine Screw", spec: "M3×6" },
      { name: "SHCS Machine Screw", spec: "M3×8" },
    ]);
    expect(grid(table as never)).toEqual([
      ["10", "–"],
      ["–", "10"],
    ]);
    expect(table?.cells[0]?.[1]).toEqual({
      type: "none",
      spoken: "No SHCS M3×6 in this table",
    });
  });

  it("an item whose size has a standard or a grade after it fills its cell, so no dash stands beside it", () => {
    const [table] = tableOf([
      { name: "SHCS Machine Screw", spec: "M3×12 DIN912", qty: 7, step: "A1" },
      { name: "SHCS Machine Screw", spec: "M3×8 A2", qty: 3, step: "A2" },
      { name: "BHCS Machine Screw", spec: "M3×8", qty: 5, step: "B1" },
      { name: "BHCS Machine Screw", spec: "M3×12", qty: 4, step: "B2" },
    ]);
    expect(labels(table?.rows ?? [])).toEqual(["×8", "×12"]);
    expect(labels(table?.cols ?? [])).toEqual(["BHCS", "SHCS"]);
    expect(grid(table as never)).toEqual([
      ["5", "3"],
      ["4", "7"],
    ]);
    expect(table?.cells.flat().some((cell) => cell.type === "none")).toBe(
      false,
    );
    // A size that stays unread is in no cell, so the dash stands.
    const [other] = tableOf([
      { name: "SHCS Machine Screw", spec: "M3×12 DIN912 half thread" },
      { name: "SHCS Machine Screw", spec: "M3×12", step: "A1" },
      { name: "BHCS Machine Screw", spec: "M3×8", step: "B1" },
    ]);
    expect(grid(other as never)).toEqual([
      ["10", "–"],
      ["–", "10"],
    ]);
  });

  it("narrowed, a missing variant is a filtered dot", () => {
    const [table] = tableOf(
      [
        { name: "BHCS Machine Screw", spec: "M3×6" },
        { name: "SHCS Machine Screw", spec: "M3×8" },
      ],
      { narrowed: true, elsewhere: new Set() },
    );
    expect(grid(table as never)).toEqual([
      ["10", "·"],
      ["·", "10"],
    ]);
    expect(table?.cells[0]?.[1]).toEqual({
      type: "hidden",
      why: "filtered",
      spoken: "SHCS M3×6, not in these results",
    });
  });

  it("a variant held under another typed category is an elsewhere dot, not a dash", () => {
    const inView = [
      seed({ name: "BHCS Machine Screw", spec: "M3×6" }),
      seed({ name: "SHCS Machine Screw", spec: "M3×8" }),
    ];
    const typed = seed({
      name: "SHCS Machine Screw",
      spec: "M3×6",
      category: "Voron",
    });
    const facts = [...inView.map((s) => s.fact), typed.fact];
    const viewIds = new Set(inView.map((s) => s.fact.id));
    const elsewhere = elsewhereKeys(facts, viewIds);
    expect([...elsewhere]).toEqual(["machine-screw|M3|plain|6|shcs"]);
    const [table] = buildTables(
      inView.map((s) => s.member),
      { narrowed: false, elsewhere },
    );
    expect(table?.cells[0]?.[1]).toEqual({
      type: "hidden",
      why: "elsewhere",
      spoken: "SHCS M3×6, you have it under another category",
    });
    // The other gap, held by nobody, is still a dash.
    expect(table?.cells[1]?.[0]).toMatchObject({ type: "none" });
    // An item that is not read into a cell holds no variant.
    expect(
      elsewhereKeys(
        [
          seed({ name: "Widget" }).fact,
          seed({ name: "BHCS Machine Screw" }).fact,
        ],
        new Set(),
      ).size,
    ).toBe(0);
  });

  it("two items of one variant are stacked in one cell", () => {
    const [table] = tableOf([
      { name: "SHCS Machine Screw", spec: "M3×6", qty: 4, step: "A1" },
      { name: "SHCS Machine Screw", spec: "M3×6", qty: 9, step: "B1" },
      { name: "SHCS Machine Screw", spec: "M3×8", qty: 1, step: "C1" },
    ]);
    expect(grid(table as never)).toEqual([["4+9"], ["1"]]);
    expect(table?.cols).toHaveLength(1);
  });

  it("a table with one filled cell goes to loose", () => {
    const one = seed({ name: "Hex Nut", spec: "M3" });
    const two = seed({ name: "Hex Nut", spec: "M3" });
    // Two items, one variant: still one filled cell.
    expect(planCategoryView([one.fact, two.fact])).toEqual({
      tableIds: [],
      looseIds: [one.fact.id, two.fact.id],
      tooMany: false,
    });
    const three = seed({ name: "Hex Nut", spec: "M4" });
    expect(planCategoryView([one.fact, two.fact, three.fact])).toEqual({
      tableIds: [one.fact.id, two.fact.id, three.fact.id],
      looseIds: [],
      tooMany: false,
    });
    // A tool, a part that is not read and a part not in a cell are loose.
    const tool = seed({ name: "Hex Nut", spec: "M3" }).fact;
    const odd = seed({ name: "Widget" }).fact;
    const unsized = seed({ name: "BHCS Machine Screw" }).fact;
    expect(
      planCategoryView([{ ...tool, kind: "tool" }, odd, unsized]).looseIds,
    ).toHaveLength(3);
  });

  it("a second finish makes its own table, titled with the finish", () => {
    const tables = tableOf([
      { name: "SHCS Machine Screw", spec: "M3×6" },
      { name: "SHCS Machine Screw", spec: "M3×8" },
      { name: "Black SHCS Machine Screw", spec: "M3×6" },
      { name: "SHCS Machine Screw", spec: "M3×8", material: "Black oxide" },
      { name: "SHCS Machine Screw", spec: "M4×8" },
      { name: "SHCS Machine Screw", spec: "M2×8", material: "Brass" },
    ]);
    expect(tables.map((t) => t.title)).toEqual([
      "M2 machine screws, brass",
      "M3 machine screws",
      "M3 machine screws, black",
      "M4 machine screws",
    ]);
    expect(tables.map((t) => t.split)).toEqual([
      { thread: "M2", finish: "brass" },
      { thread: "M3", finish: "plain" },
      { thread: "M3", finish: "black" },
      { thread: "M4", finish: "plain" },
    ]);
  });

  it("nuts by thread with styles across, and no Lock column", () => {
    const tables = tableOf([
      { name: "Hex Nut", spec: "M3" },
      { name: "Hex Nut", spec: "M4" },
      { name: "Nyloc Nut", spec: "M3" },
      { name: "Square Nut", spec: "M10" },
      { name: "Lock nut", spec: "M3" },
      { name: "Hex Nut", spec: "M3", material: "Nylon" },
    ]);
    expect(tables.map((t) => t.title)).toEqual(["Nuts", "Nuts, nylon"]);
    const [nuts] = tables;
    expect(labels(nuts?.rows ?? [])).toEqual(["M3", "M4", "M10"]);
    expect(labels(nuts?.cols ?? [])).toEqual(["Hex", "Nyloc", "Square"]);
    expect(grid(nuts as never)).toEqual([
      ["10", "10", "–"],
      ["10", "–", "–"],
      ["–", "–", "10"],
    ]);
    // The lock nut is in no table.
    const all = members([
      { name: "Hex Nut", spec: "M3" },
      { name: "Lock nut", spec: "M3" },
    ]);
    expect(buildTables(all, NOT_NARROWED)[0]?.cells.flat()).toHaveLength(1);
  });

  it("washers, inserts, lever lines, ferrules single and twin, crimps by type with colour columns", () => {
    const [washers] = tableOf([
      { name: "Flat Washer", spec: "M3" },
      { name: "Spring Washer", spec: "M3" },
      { name: "Penny Washer", spec: "M6" },
      { name: "Star Washer", spec: "M6" },
    ]);
    expect(washers?.title).toBe("Washers");
    expect(labels(washers?.rows ?? [])).toEqual(["M3", "M6"]);
    expect(labels(washers?.cols ?? [])).toEqual([
      "Flat",
      "Spring",
      "Large",
      "Serrated",
    ]);

    const [inserts] = tableOf([
      { name: "Heat-set insert", spec: "M3 x 5 x 4", material: "Brass" },
      { name: "Heat-set insert", spec: "M3×5×4", material: "Brass" },
      { name: "Heat-set insert", spec: "M2×3.5×4", material: "Brass" },
      { name: "Heat-set insert", spec: "M3×4×5", material: "Brass" },
      { name: "Threaded insert", spec: "M10", material: "Brass" },
    ]);
    expect(inserts?.title).toBe("Inserts");
    // Sorted by thread, then size; the label is the first member's size, formatted.
    expect(labels(inserts?.rows ?? [])).toEqual([
      "M2×3.5×4",
      "M3×4×5",
      "M3×5×4",
      "M10",
    ]);
    expect(labels(inserts?.cols ?? [])).toEqual(["Count"]);
    expect(inserts?.cells[2]?.[0]).toMatchObject({ type: "items" });
    expect(
      (inserts?.cells[2]?.[0] as { members: unknown[] }).members,
    ).toHaveLength(2);

    const [levers] = tableOf([
      { name: "Wago 221-413" },
      { name: "Wago 221-415" },
      { name: "Wago 221-612" },
      { name: "Wago 222-413" },
      { name: "Wago 221 3-way" },
      { name: "Lever connector 5-way" },
    ]);
    expect(levers?.title).toBe("Lever connectors");
    expect(levers?.rows.map((r) => [r.label, r.sub])).toEqual([
      ["221", "4 mm²"],
      ["221", "6 mm²"],
      ["221", undefined],
      ["222", undefined],
      ["No number", undefined],
    ]);
    expect(labels(levers?.cols ?? [])).toEqual(["2-way", "3-way", "5-way"]);
    expect(grid(levers as never)).toEqual([
      ["–", "10", "10"],
      ["10", "–", "–"],
      ["–", "10", "–"],
      ["–", "10", "–"],
      ["–", "–", "10"],
    ]);

    const ferrules = tableOf([
      { name: "Bootlace ferrule white", spec: "0.5 mm²", step: "A1" },
      { name: "Bootlace ferrule grey", spec: "0.75 mm²", step: "B1" },
      { name: "Twin ferrule grey", spec: "2 x 0.75 mm²", step: "F1" },
      { name: "Bootlace ferrule red", spec: "0.75 mm²", step: "G1" },
      { name: "Ferrule 0.75 mm² 8 mm pin length" },
      { name: "Ferrule 18 AWG" },
      { name: "Ferrule 22 AWG" },
      { name: "Uninsulated ferrule 1.5 mm²" },
    ]);
    expect(ferrules.map((t) => t.title)).toEqual([
      "Ferrules",
      "Uninsulated ferrules",
    ]);
    const [insulated] = ferrules;
    expect(insulated?.rows.map((r) => [r.label, r.sub])).toEqual([
      ["0.5 mm²", undefined],
      ["0.75 mm²", undefined],
      ["0.75 mm²", "8 mm pin"],
      ["22 AWG", undefined],
      ["18 AWG", undefined],
    ]);
    expect(labels(insulated?.cols ?? [])).toEqual(["Single", "Twin"]);
    // Two colours of one size share a cell, stacked.
    expect(grid(insulated as never)[1]).toEqual(["10+10", "10"]);

    const crimps = tableOf([
      { name: "Red ring terminal", spec: "M4" },
      { name: "Blue ring terminal", spec: "M4" },
      { name: "Blue ring terminal", spec: "M6" },
      { name: "Yellow ring terminal", spec: "M6" },
      { name: "Ring terminal blue 4.3mm stud" },
      { name: "Red butt splice" },
      { name: "Blue butt splice" },
      { name: "Red female spade", spec: "6.3 mm" },
      { name: "Blue female spade", spec: "4.8 mm" },
      { name: "Red male blade", spec: "6.3 mm" },
      { name: "Yellow fork terminal", spec: "M5" },
      { name: "Red fork terminal", spec: "M5" },
    ]);
    expect(crimps.map((t) => t.title)).toEqual([
      "Ring terminals",
      "Fork terminals",
      "Butt splices",
      "Female blades",
      "Male blades",
    ]);
    const [ring, fork, butt, female] = crimps;
    expect(labels(ring?.rows ?? [])).toEqual(["M4", "4.3 mm", "M6"]);
    expect(labels(ring?.cols ?? [])).toEqual(["Red", "Blue", "Yellow"]);
    expect(grid(ring as never)).toEqual([
      ["10", "10", "–"],
      ["–", "10", "–"],
      ["–", "10", "10"],
    ]);
    expect(labels(fork?.rows ?? [])).toEqual(["M5"]);
    expect(labels(butt?.rows ?? [])).toEqual(["Splice"]);
    expect(labels(butt?.cols ?? [])).toEqual(["Red", "Blue"]);
    expect(labels(female?.rows ?? [])).toEqual(["4.8 mm", "6.3 mm"]);
  });

  it("tables are ordered by kind, then by split", () => {
    const tables = tableOf([
      { name: "Red butt splice" },
      { name: "Blue butt splice" },
      { name: "Ferrule", spec: "0.5 mm²" },
      { name: "Twin ferrule", spec: "0.5 mm²" },
      { name: "Wago 221-413" },
      { name: "Wago 221-415" },
      { name: "Heat-set insert", spec: "M3×5×4" },
      { name: "Heat-set insert", spec: "M3×5×6" },
      { name: "Flat Washer", spec: "M3" },
      { name: "Spring Washer", spec: "M3" },
      { name: "Hex Nut", spec: "M3" },
      { name: "Hex Nut", spec: "M3", material: "Black" },
      { name: "Nyloc Nut", spec: "M3", material: "Black" },
      { name: "BHCS Machine Screw", spec: "M10×10" },
      { name: "SHCS Machine Screw", spec: "M10×10" },
      { name: "SHCS Machine Screw", spec: "M3×10" },
      { name: "BHCS Machine Screw", spec: "M3×10" },
      { name: "Red ring terminal", spec: "M4" },
      { name: "Blue ring terminal", spec: "M4" },
      { name: "Uninsulated ferrule", spec: "1.5 mm²" },
      { name: "Uninsulated twin ferrule", spec: "1.5 mm²" },
    ]);
    expect(tables.map((t) => t.tableKey)).toEqual([
      "machine-screw|M3|plain",
      "machine-screw|M10|plain",
      "nut|plain",
      "nut|black",
      "washer|plain",
      "insert|plain",
      "lever-connector",
      "ferrule|insulated",
      "ferrule|bare",
      "crimp-terminal|ring",
      "crimp-terminal|butt",
    ]);
  });

  it("over 300 table members: no tables, every id loose", () => {
    const heads = ["BHCS", "SHCS", "FHCS"];
    const facts: CategoryFact[] = [];
    for (let i = 0; i < TABLE_MEMBERS_MAX + 1; i++) {
      facts.push(
        seed({
          name: `${heads[i % 3]} Machine Screw`,
          // From 2 mm: a length under 2 is not read.
          spec: `M3×${2 + Math.floor(i / 3)}`,
        }).fact,
      );
    }
    const plan = planCategoryView(facts);
    expect(plan).toEqual({
      tableIds: [],
      looseIds: facts.map((f) => f.id),
      tooMany: true,
    });
    // Exactly 300 is still tables.
    const some = planCategoryView(facts.slice(0, TABLE_MEMBERS_MAX));
    expect(some.tooMany).toBe(false);
    expect(some.tableIds).toHaveLength(TABLE_MEMBERS_MAX);
  });

  it("one box: the title names it; two boxes: a cell outside the most common box names its box", () => {
    const one = tableOf([
      { name: "SHCS Machine Screw", spec: "M3×6", step: "A1", box: "Box 05" },
      { name: "SHCS Machine Screw", spec: "M3×8", step: "B1", box: "Box 05" },
    ])[0];
    expect(one?.title).toBe("M3 machine screws · Box 05");

    // With one item in no place at all, or in two boxes, no box in the title.
    const two = tableOf([
      { name: "Wago 221-412", step: "A1", box: "Box 07" },
      { name: "Wago 221-413", step: "B1", box: "Box 03" },
      { name: "Wago 221-415", step: "B2", box: "Box 07" },
      { name: "Wago 221-613", step: "C1", box: "Box 07" },
    ])[0];
    expect(two?.title).toBe("Lever connectors");
    expect(two?.majorityBox).toBe("Box 07");
    const cells = two?.cells.flat() ?? [];
    const lines = cells.flatMap((cell) =>
      cell.type === "items"
        ? cell.members.map((m) => [m.name, placeLine(m, two as never)])
        : [],
    );
    expect(lines).toEqual([
      ["Wago 221-412", { box: null, step: "A1" }],
      ["Wago 221-413", { box: "Box 03", step: "B1" }],
      ["Wago 221-415", { box: null, step: "B2" }],
      ["Wago 221-613", { box: null, step: "C1" }],
    ]);
    // A member with no place says so.
    const lone = seed({ name: "Wago 221-413" }).member;
    expect(placeLine(lone, two as never)).toEqual({
      box: null,
      step: "No place",
    });

    const noPlace = tableOf([
      { name: "Wago 221-412", step: "A1", box: "Box 07" },
      { name: "Wago 221-413" },
    ])[0];
    expect(noPlace?.title).toBe("Lever connectors");
  });

  it("a plain place with no box has the step alone", () => {
    const [table] = tableOf([
      { name: "SHCS Machine Screw", spec: "M3×6", step: "Shelf 2", box: null },
      { name: "SHCS Machine Screw", spec: "M3×8", step: "A1", box: "Box 05" },
    ]);
    expect(table?.title).toBe("M3 machine screws");
    expect(table?.majorityBox).toBe("Box 05");
    const shelf = table?.cells[0]?.[0];
    expect(
      shelf?.type === "items" && placeLine(shelf.members[0] as never, table),
    ).toEqual({
      box: null,
      step: "Shelf 2",
    });
  });

  it("cellLabel says count, state and place, and the second place", () => {
    const [table] = tableOf([
      { name: "BHCS Machine Screw", spec: "M3×6", qty: 48, step: "A1" },
      {
        name: "BHCS Machine Screw",
        spec: "M3×20",
        qty: 8,
        min: 10,
        step: "F1",
      },
      { name: "SHCS Machine Screw", spec: "M3×16", qty: 0, step: "D2" },
      { name: "SHCS Machine Screw", spec: "M3×6", qty: 5 },
      {
        name: "FHCS Machine Screw",
        spec: "M3×6",
        qty: 7,
        step: "A3",
        places: 2,
      },
      {
        name: "FHCS Machine Screw",
        spec: "M3×20",
        qty: 7,
        step: "B3",
        places: 3,
      },
    ]);
    const label = (r: number, c: number) => {
      const cell = table?.cells[r]?.[c];
      if (cell?.type !== "items") throw new Error("empty cell");
      return cellLabel(table as never, r, c, cell.members[0] as TableMember);
    };
    const rowOf = (key: string) =>
      table?.rows.findIndex((r) => r.key === key) ?? -1;
    expect(label(rowOf("6"), 0)).toBe("BHCS M3×6, 48, in Box 05 / A1");
    expect(label(rowOf("20"), 0)).toBe(
      "BHCS M3×20, 8 left, low, in Box 05 / F1",
    );
    expect(label(rowOf("16"), 1)).toBe("SHCS M3×16, out, in Box 05 / D2");
    expect(label(rowOf("6"), 1)).toBe("SHCS M3×6, 5, no place");
    expect(label(rowOf("6"), 2)).toBe(
      "FHCS M3×6, 7, in Box 05 / A3 and 1 more place",
    );
    expect(label(rowOf("20"), 2)).toBe(
      "FHCS M3×20, 7, in Box 05 / B3 and 2 more places",
    );
  });

  it("a member that does not read into a cell is left out of the tables", () => {
    const tables = buildTables(
      members([
        { name: "Widget" },
        { name: "BHCS Machine Screw" },
        { name: "BHCS Machine Screw", spec: "M3×6" },
      ]),
      NOT_NARROWED,
    );
    expect(tables).toHaveLength(1);
    expect(tables[0]?.cells.flat()).toHaveLength(1);
    expect(buildTables([], NOT_NARROWED)).toEqual([]);
  });
});

/** The sample dowel pins: eleven lengths of D3, five of D5. */
function dowelSeeds(): Seed[] {
  return [
    ...[6, 8, 10, 12, 16, 20, 25, 30, 35, 40, 50].map((length) => ({
      name: "D3 Dowel Pin",
      spec: `3×${length} mm`,
      material: "Stainless Steel",
    })),
    ...[10, 20, 30, 40, 50].map((length) => ({
      name: "D5 Dowel Pin",
      spec: `5×${length} mm`,
      material: "Stainless Steel",
    })),
  ];
}

describe("the tables of dowel pins, magnets, plungers and self-tapping screws", () => {
  it("the sample dowel pins make one table of 11 rows by Ø3 and Ø5, with 16 cells filled", () => {
    const tables = tableOf(dowelSeeds());
    expect(tables).toHaveLength(1);
    const [table] = tables;
    expect(table?.title).toBe("Dowel pins");
    expect(labels(table?.rows ?? [])).toEqual([
      "×6",
      "×8",
      "×10",
      "×12",
      "×16",
      "×20",
      "×25",
      "×30",
      "×35",
      "×40",
      "×50",
    ]);
    expect(labels(table?.cols ?? [])).toEqual(["Ø3", "Ø5"]);
    expect(table?.rows[0]?.spoken).toBe("6 mm long");
    expect(table?.cols[0]?.spoken).toBe("3 mm diameter");
    const cells = table?.cells.flat() ?? [];
    expect(cells).toHaveLength(22);
    expect(cells.filter((c) => c.type === "items")).toHaveLength(16);
    expect(cells.filter((c) => c.type === "none")).toHaveLength(6);
    // The Ø5 column has a dash at 6, 8, 12, 16, 25 and 35.
    expect(table?.cells.map((row) => row[1]?.type)).toEqual([
      "none",
      "none",
      "items",
      "none",
      "none",
      "items",
      "none",
      "items",
      "none",
      "items",
      "items",
    ]);
  });

  it("the dowel column heads are 3×10 and 5×10", () => {
    const [table] = tableOf(dowelSeeds());
    expect(table?.picture.map((m) => m?.spec)).toEqual(["3×10 mm", "5×10 mm"]);
    expect(table?.picture.map((m) => m && partDrawing(m)?.type)).toEqual([
      "dowel",
      "dowel",
    ]);
  });

  it("a table of dowel pins with no row that every column fills keeps the first drawn member of each column", () => {
    const [table] = tableOf([
      { name: "D3 Dowel Pin", spec: "3×6 mm", material: "Steel" },
      { name: "D3 Dowel Pin", spec: "3×12 mm", material: "Steel" },
      { name: "D5 Dowel Pin", spec: "5×20 mm", material: "Steel" },
      { name: "D5 Dowel Pin", spec: "5×30 mm", material: "Steel" },
    ]);
    expect(table?.picture.map((m) => m?.spec)).toEqual(["3×6 mm", "5×20 mm"]);
  });

  it("every other kind keeps the first drawn member of each column, even from different rows", () => {
    const [table] = tableOf([
      { name: "BHCS Machine Screw", spec: "M3×6" },
      { name: "BHCS Machine Screw", spec: "M3×10" },
      { name: "SHCS Machine Screw", spec: "M3×10" },
    ]);
    expect(table?.picture.map((m) => m?.spec)).toEqual(["M3×6", "M3×10"]);
    expect(table?.hint).toBeNull();
  });

  it("a black dowel pin makes its own table, titled with the finish", () => {
    const tables = tableOf([
      { name: "Dowel Pin", spec: "3×10", material: "Black oxide" },
      { name: "Dowel Pin", spec: "3×20", material: "Black oxide" },
      { name: "Dowel Pin", spec: "3×10", material: "Steel" },
      { name: "Dowel Pin", spec: "3×20", material: "Steel" },
    ]);
    expect(tables.map((t) => t.title)).toEqual([
      "Dowel pins",
      "Dowel pins, black",
    ]);
  });

  it("magnets: five rows by one column ×3", () => {
    const [table] = tableOf(
      [5, 6, 10, 20, 25].map((diameter) => ({
        name: "Round Magnet",
        spec: `${diameter}×3 mm`,
        material: "Neodymium N52",
      })),
    );
    expect(table?.title).toBe("Magnets");
    expect(labels(table?.rows ?? [])).toEqual([
      "Ø5",
      "Ø6",
      "Ø10",
      "Ø20",
      "Ø25",
    ]);
    expect(labels(table?.cols ?? [])).toEqual(["×3"]);
    expect(table?.rows[2]?.spoken).toBe("10 mm across");
    expect(table?.cols[0]?.spoken).toBe("3 mm thick");
    expect(table?.picture[0]?.spec).toBe("5×3 mm");
    expect(table?.hint).toBeNull();
  });

  it("plungers: three rows by Smooth", () => {
    const [table] = tableOf(
      ["4×5 mm", "2×3 mm", "3×4 mm"].map((spec) => ({
        name: "Smooth Ball Spring Plunger",
        spec,
      })),
    );
    expect(table?.title).toBe("Spring plungers");
    expect(labels(table?.rows ?? [])).toEqual(["2×3 mm", "3×4 mm", "4×5 mm"]);
    expect(table?.rows[0]?.spoken).toBe("2 by 3 mm");
    expect(labels(table?.cols ?? [])).toEqual(["Smooth"]);
    expect(table?.cols[0]?.spoken).toBe("Smooth body");
  });

  it("plungers: the head of the Smooth column is the first drawn item, as a magnet's is", () => {
    const [table] = tableOf(
      ["4×5 mm", "2×3 mm", "3×4 mm"].map((spec) => ({
        name: "Smooth Ball Spring Plunger",
        spec,
        material: "Steel",
      })),
    );
    expect(table?.title).toBe("Spring plungers");
    expect(table?.picture[0]?.spec).toBe("2×3 mm");
  });

  it("self-tapping screws that say domed sit in the BHCS column, with the button head picture", () => {
    const [table] = tableOf([
      { name: "Domed Self Tapping Screw", spec: "BT3×8" },
      { name: "Dome Head Self Tapping Screw", spec: "BT3×10" },
      { name: "BHCS Self Tapping Screw", spec: "BT3×12" },
    ]);
    expect(table?.title).toBe("BT3 self-tapping screws");
    expect(labels(table?.cols ?? [])).toEqual(["BHCS"]);
    expect(labels(table?.rows ?? [])).toEqual(["×8", "×10", "×12"]);
    expect(table?.picture[0]).not.toBeNull();
  });

  it("BT3 screws whose name speaks of a cap but not which head sit in the Unnamed column, with a hint line and no head picture", () => {
    const [table] = tableOf(
      [8, 10, 12].map((length) => ({
        name: "Cap Self Tapping Screw",
        spec: `BT3×${length}`,
      })),
    );
    expect(table?.title).toBe("BT3 self-tapping screws");
    expect(labels(table?.rows ?? [])).toEqual(["×8", "×10", "×12"]);
    expect(labels(table?.cols ?? [])).toEqual(["Unnamed"]);
    expect(table?.cols[0]?.spoken).toBe("Head not named in the item's name");
    expect(table?.picture).toEqual([null]);
    expect(table?.hint).toBe(
      "Unnamed: the item's name does not say which head. Add BHCS or SHCS to the name to draw it.",
    );
  });

  it("a table of self-tapping screws puts BHCS, SHCS and Unnamed in that order, one table per size and finish", () => {
    const tables = tableOf([
      { name: "Cap Self Tapping Screw", spec: "BT3×8" },
      { name: "SHCS Self Tapping Screw", spec: "BT3×8", material: "Black" },
      { name: "BHCS Self Tapping Screw", spec: "BT3×8" },
      { name: "BHCS Self Tapping Screw", spec: "BT3×10" },
      { name: "BHCS Self Tapping Screw", spec: "BT2×6" },
    ]);
    expect(tables.map((t) => t.title)).toEqual([
      "BT2 self-tapping screws",
      "BT3 self-tapping screws",
      "BT3 self-tapping screws, black",
    ]);
    const bt3 = tables[1];
    expect(labels(bt3?.cols ?? [])).toEqual(["BHCS", "Unnamed"]);
    expect(bt3?.picture.map((m) => m?.name ?? null)).toEqual([
      "BHCS Self Tapping Screw",
      null,
    ]);
    expect(bt3?.hint).not.toBeNull();
    expect(tables[0]?.hint).toBeNull();
  });

  it("BT3 screws whose name states no head are button heads: one BHCS column with its picture, and no hint", () => {
    const [table] = tableOf(
      [8, 10, 12].map((length) => ({
        name: "Self Tapping Screw",
        spec: `BT3×${length}`,
      })),
    );
    expect(table?.title).toBe("BT3 self-tapping screws");
    expect(labels(table?.rows ?? [])).toEqual(["×8", "×10", "×12"]);
    expect(labels(table?.cols ?? [])).toEqual(["BHCS"]);
    expect(table?.picture.map((m) => m?.spec ?? null)).toEqual(["BT3×8"]);
    expect(table?.hint).toBeNull();
  });

  it("a self-locking nut sits in the Nyloc column of the Nuts table, and that column has a picture", () => {
    const [table] = tableOf([
      { name: "Hex Nut", spec: "M3", material: "Carbon Steel" },
      { name: "Self Locking Nut", spec: "M3", material: "Carbon Steel" },
      { name: "Square Nut", spec: "M3", material: "Carbon Steel" },
    ]);
    expect(table?.title).toBe("Nuts");
    expect(labels(table?.cols ?? [])).toEqual(["Hex", "Nyloc", "Square"]);
    expect(table?.picture.map((m) => m?.name ?? null)).toEqual([
      "Hex Nut",
      "Self Locking Nut",
      "Square Nut",
    ]);
  });

  it("a ring magnet sits in no cell, reason no-shape; a metric self-tapping screw has no size", () => {
    const place = (name: string, spec: string | null, material?: string) => {
      const reading = readPart({ name, spec, material });
      if (!reading) throw new Error(`not read: ${name}`);
      return tablePlace(reading);
    };
    expect(place("Ring Magnet", "10×5×3", "N52")).toEqual({
      reason: "no-shape",
    });
    expect(place("Ball Spring Plunger", "3×4")).toEqual({ reason: "no-shape" });
    expect(place("Hex Head Cap Self Tapping Screw", "BT3×8")).toEqual({
      reason: "no-head",
    });
    expect(place("Self Tapping Screw M3×12", "M3×12")).toEqual({
      reason: "no-size",
    });
    expect(place("Dowel Pin", "3 mm", "Steel")).toEqual({ reason: "no-size" });
    const ring = seed({ name: "Ring Magnet", spec: "10×5×3" }).member;
    const disc = [5, 6].map(
      (d) => seed({ name: "Round Magnet", spec: `${d}×3 mm` }).member,
    );
    const [table] = buildTables([ring, ...disc], NOT_NARROWED);
    expect(table?.cells.flat()).toHaveLength(2);
  });

  it("names a variant: Dowel pin 3×16, Magnet 10×3, Spring plunger 3×4, Self-tapping BHCS BT3×8", () => {
    const short = (
      name: string,
      spec: string | null,
      rowLabel: string,
      material?: string,
    ) => {
      const reading = readPart({ name, spec, material });
      if (!reading) throw new Error(name);
      return variantShort(tablePlace(reading) as TablePlace, rowLabel);
    };
    expect(short("D3 Dowel Pin", "3×16 mm", "×16", "Steel")).toBe(
      "Dowel pin 3×16",
    );
    expect(short("Round Magnet", "10×3 mm", "Ø10", "N52")).toBe("Magnet 10×3");
    expect(short("Smooth Ball Spring Plunger", "3×4 mm", "3×4 mm")).toBe(
      "Spring plunger 3×4",
    );
    expect(short("BHCS Self Tapping Screw", "BT3×8", "×8")).toBe(
      "Self-tapping BHCS BT3×8",
    );
    expect(short("SHCS Self Tapping Screw", "BT2.5×6", "×6")).toBe(
      "Self-tapping SHCS BT2.5×6",
    );
    expect(short("Self Tapping Screw", "BT3×8", "×8")).toBe(
      "Self-tapping BHCS BT3×8",
    );
    expect(short("Cap Self Tapping Screw", "BT3×8", "×8")).toBe(
      "Self-tapping screw BT3×8, head not named",
    );
  });
});
