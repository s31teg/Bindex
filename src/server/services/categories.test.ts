import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { applyChoice, categoryChips } from "@/lib/category-chips";
import {
  buildTables,
  planCategoryView,
  TABLE_MEMBERS_MAX,
} from "@/lib/variant-table";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
} from "../../../test/helpers/factories";
import { stock } from "../db/schema";
import { ValidationError } from "../errors";
import { loadCategories, mainBoxes, tableMembers } from "./categories";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

type Seed = {
  name: string;
  spec?: string;
  material?: string;
  category?: string;
  kind?: "part" | "tool";
};

async function seed(input: Seed) {
  return makeItem(t.db, {
    name: input.name,
    spec: input.spec ?? null,
    material: input.material ?? null,
    category: input.category ?? null,
    kind: input.kind ?? "part",
  });
}

describe("loadCategories", () => {
  it("the owner's bag names group with nothing typed", async () => {
    const bhcs = await seed({
      name: "M3x12 BHCS Machine Screw (20PCS) - AA059",
      spec: "M3×12",
    });
    const bhcs2 = await seed({
      name: "M3 x 12 BHCS Machine Screw (10PCS) - AA175",
      spec: "M3×12",
    });
    const insert = await seed({
      name: "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
      spec: "M3×5×4",
      material: "Brass",
    });
    const nut = await seed({ name: "Hex Nut", spec: "M3" });
    const glue = await seed({ name: "Glue stick" });
    const tool = await seed({ name: "Hex Nut", spec: "M3", kind: "tool" });

    const { facts, index } = await loadCategories(t.db, {});
    expect(facts).toHaveLength(6);
    expect(index.shown(bhcs.id)).toEqual({
      key: "machine-screw",
      label: "Machine screws",
      source: "read",
    });
    expect(index.shown(bhcs2.id)?.key).toBe("machine-screw");
    expect(index.shown(insert.id)?.key).toBe("insert");
    expect(index.shown(nut.id)?.key).toBe("nut");
    expect(index.shown(glue.id)).toBeNull();
    expect(index.shown(tool.id)).toBeNull();
    expect(index.members("machine-screw")).toHaveLength(2);
    expect(index.members("_none").sort()).toEqual([glue.id, tool.id].sort());

    const chips = categoryChips(index, facts, {
      filter: "all",
      size: null,
      chosen: null,
    });
    expect(chips.map((c) => [c.label, c.count])).toEqual([
      ["Machine screws", 2],
      ["Nuts", 1],
      ["Inserts", 1],
      ["No category", 2],
    ]);
    // Nothing was written: no item has a category now.
    const rows = await t.db.execute(
      sql`select count(*)::int as n from items where category is not null`,
    );
    const n = (rows as unknown as { rows?: { n: number }[] }).rows?.[0]?.n ?? 0;
    expect(n).toBe(0);
  });

  it("a typed category folds and joins a built-in one", async () => {
    const read = await seed({ name: "Heat-set insert", spec: "M3×5×4" });
    const typed = await seed({ name: "Widget", category: "inserts" });
    const brackets1 = await seed({ name: "Bracket", category: "Brackets" });
    const brackets2 = await seed({ name: "Bracket B", category: "brackets" });
    const heat = await seed({ name: "Gadget", category: "Heat-set inserts" });
    const { index } = await loadCategories(t.db, {});
    expect(index.members("insert").sort()).toEqual([read.id, typed.id].sort());
    expect(index.sources("insert")).toEqual({ typed: 1, read: 1 });
    expect(index.label("insert")).toBe("Inserts");
    expect(index.members("bracket").sort()).toEqual(
      [brackets1.id, brackets2.id].sort(),
    );
    expect(index.members("heat-set-insert")).toEqual([heat.id]);
    expect(index.label("heat-set-insert")).toBe("Heat-set inserts");
  });

  it("follows the search", async () => {
    await seed({ name: "BHCS Machine Screw", spec: "M3×12" });
    await seed({ name: "SHCS Machine Screw", spec: "M3×12" });
    await seed({ name: "Hex Nut", spec: "M3" });
    const { facts, index } = await loadCategories(t.db, { query: "m3 12" });
    expect(facts.map((f) => f.name).sort()).toEqual([
      "BHCS Machine Screw",
      "SHCS Machine Screw",
    ]);
    expect(index.members("nut")).toEqual([]);
    expect(applyChoice(facts, { filter: "all", size: "M3" })).toHaveLength(2);
  });
});

describe("tableMembers", () => {
  it("gives the main place's box, a plain place with no box, and the place count", async () => {
    const room = await makeLocation(t.db, { kind: "room", name: "Workshop" });
    const shelf = await makeLocation(t.db, {
      kind: "shelf",
      name: "Shelf 2",
      parentId: room.id,
    });
    const box = await makeLocation(t.db, {
      kind: "box",
      name: "Box 05",
      parentId: shelf.id,
    });
    const other = await makeLocation(t.db, { kind: "box", name: "Box 02" });
    const compartment = async (
      name: string,
      parentId: string,
      rowIdx: number,
    ) =>
      makeLocation(t.db, {
        kind: "compartment",
        name,
        parentId,
        rowIdx,
        colIdx: 0,
      });
    const a1 = await compartment("A1", box.id, 0);
    const b1 = await compartment("B1", box.id, 1);
    const c1 = await compartment("C1", other.id, 0);

    const inCompartment = await seed({
      name: "BHCS Machine Screw",
      spec: "M3×6",
    });
    await makeMovement(t.db, inCompartment.id, a1.id, 48);
    const twoPlaces = await seed({ name: "SHCS Machine Screw", spec: "M3×6" });
    await makeMovement(t.db, twoPlaces.id, b1.id, 5);
    await makeMovement(t.db, twoPlaces.id, c1.id, 30);
    const tie = await seed({ name: "FHCS Machine Screw", spec: "M3×6" });
    await makeMovement(t.db, tie.id, a1.id, 7);
    await makeMovement(t.db, tie.id, b1.id, 7);
    const inBox = await seed({ name: "Hex Nut", spec: "M3" });
    await makeMovement(t.db, inBox.id, box.id, 210);
    const onShelf = await seed({ name: "Flat Washer", spec: "M3" });
    await makeMovement(t.db, onShelf.id, shelf.id, 150);
    const empty = await seed({ name: "Heat-set insert", spec: "M3×5×4" });
    await t.db
      .insert(stock)
      .values({ itemId: empty.id, locationId: other.id, qty: 0 });
    const nowhere = await seed({ name: "Wago 221-413" });

    const found = await tableMembers(t.db, [
      inCompartment.id,
      twoPlaces.id,
      tie.id,
      inBox.id,
      onShelf.id,
      empty.id,
      nowhere.id,
      "not-a-uuid",
    ]);
    const by = (name: string) => found.find((m) => m.name === name);
    expect(found).toHaveLength(7);
    expect(by("BHCS Machine Screw")).toMatchObject({
      id: inCompartment.id,
      kind: "part",
      quantity: 48,
      state: "ok",
      place: { step: "A1", box: "Box 05", spoken: "Box 05 / A1" },
      placeCount: 1,
    });
    // The main place is the one with the most; the second place is counted.
    expect(by("SHCS Machine Screw")).toMatchObject({
      quantity: 35,
      place: { step: "C1", box: "Box 02", spoken: "Box 02 / C1" },
      placeCount: 2,
    });
    // A tie goes to the lower location id, the search's own rule.
    const first = [a1.id, b1.id].sort()[0];
    expect(by("FHCS Machine Screw")?.place?.step).toBe(
      first === a1.id ? "A1" : "B1",
    );
    expect(by("FHCS Machine Screw")?.placeCount).toBe(2);
    expect(by("Hex Nut")).toMatchObject({
      place: { step: "Box 05", box: "Box 05", spoken: "Box 05" },
      placeCount: 1,
    });
    expect(by("Flat Washer")).toMatchObject({
      place: { step: "Shelf 2", box: null, spoken: "Shelf 2" },
      placeCount: 1,
    });
    expect(by("Heat-set insert")).toMatchObject({
      quantity: 0,
      state: "out",
      place: { step: "Box 02", box: "Box 02" },
      placeCount: 1,
    });
    expect(by("Wago 221-413")).toMatchObject({ place: null, placeCount: 0 });
    expect(await tableMembers(t.db, [])).toEqual([]);
  });

  it("does not take more than a table can hold", async () => {
    const ids = Array.from(
      { length: TABLE_MEMBERS_MAX + 1 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    );
    await expect(tableMembers(t.db, ids)).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it("counts a bin as its drawer, as a compartment counts as its box", async () => {
    const drawer = await makeLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
      gridRows: 12,
      gridCols: 18,
    });
    const bin = await makeLocation(t.db, {
      kind: "box",
      name: "Bin 1",
      parentId: drawer.id,
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 10,
      colSpan: 2,
    });
    const off = await makeLocation(t.db, {
      kind: "box",
      name: "Bin 2",
      parentId: drawer.id,
    });
    // a box with no grid on a shelf is a box
    const shelf = await makeLocation(t.db, { kind: "shelf", name: "Shelf 2" });
    const plain = await makeLocation(t.db, {
      kind: "box",
      name: "Box 02",
      parentId: shelf.id,
    });
    const inBin = await seed({ name: "Hex driver", spec: "2.5 mm" });
    const inOff = await seed({ name: "Hex driver", spec: "3 mm" });
    const inPlain = await seed({ name: "Hex driver", spec: "4 mm" });
    await makeMovement(t.db, inBin.id, bin.id, 1);
    await makeMovement(t.db, inOff.id, off.id, 1);
    await makeMovement(t.db, inPlain.id, plain.id, 1);
    const found = await tableMembers(t.db, [inBin.id, inOff.id, inPlain.id]);
    const by = (spec: string) => found.find((m) => m.spec === spec)?.place;
    expect(by("2.5 mm")).toEqual({
      step: "Bin 1",
      box: "Drawer 2",
      spoken: "Drawer 2 / Bin 1",
    });
    expect(by("3 mm")).toEqual({
      step: "Bin 2",
      box: "Drawer 2",
      spoken: "Drawer 2 / Bin 2",
    });
    expect(by("4 mm")).toEqual({
      step: "Box 02",
      box: "Box 02",
      spoken: "Box 02",
    });
    const boxes = await mainBoxes(t.db, [inBin.id]);
    expect(boxes.get(inBin.id)).toMatchObject({
      boxId: drawer.id,
      boxName: "Drawer 2",
    });
  });

  it("mainBoxes gives nothing for ids that are not uuids, and for none", async () => {
    expect((await mainBoxes(t.db, ["x", "y"])).size).toBe(0);
    expect((await mainBoxes(t.db, [])).size).toBe(0);
  });

  it("builds the owner's table from what the database gives", async () => {
    const box = await makeLocation(t.db, { kind: "box", name: "Box 05" });
    const cells = new Map<string, string>();
    const seeded: string[] = [];
    let n = 0;
    for (const head of ["BHCS", "SHCS"]) {
      for (const length of [6, 8, 10]) {
        const compartment = await makeLocation(t.db, {
          kind: "compartment",
          name: `C${++n}`,
          parentId: box.id,
          rowIdx: n,
          colIdx: 0,
        });
        const item = await seed({
          name: `${head} Machine Screw`,
          spec: `M3×${length}`,
        });
        await makeMovement(t.db, item.id, compartment.id, 10 + n);
        seeded.push(item.id);
        cells.set(item.id, `${head}${length}`);
      }
    }
    const { facts, index } = await loadCategories(t.db, {});
    const view = facts.filter((f) =>
      index.members("machine-screw").includes(f.id),
    );
    const plan = planCategoryView(view);
    expect(plan.tableIds).toHaveLength(6);
    const members = await tableMembers(t.db, plan.tableIds);
    const [table] = buildTables(members, {
      narrowed: false,
      elsewhere: new Set(),
    });
    expect(table?.title).toBe("M3 machine screws · Box 05");
    expect(table?.rows.map((r) => r.label)).toEqual(["×6", "×8", "×10"]);
    expect(table?.cols.map((c) => c.label)).toEqual(["BHCS", "SHCS"]);
  });
});

describe("5,000 items", () => {
  it("facts, index, chips and a view plan within 2 seconds on PGlite", async () => {
    // One statement seeds everything: a spread of names, specs and categories.
    await t.db.execute(sql`
      insert into items (kind, name, spec, category)
      select 'part',
        (array['BHCS Machine Screw','SHCS Machine Screw','FHCS Machine Screw','Hex Nut','Flat Washer',
               'Heat-set insert','Wago 221-413','Bootlace ferrule grey','Red ring terminal','Widget'])[1 + g % 10],
        case g % 10
          when 0 then 'M' || (2 + g % 8) || '×' || (4 + g % 60)
          when 1 then 'M' || (2 + g % 8) || '×' || (4 + g % 60)
          when 2 then 'M' || (2 + g % 8) || '×' || (4 + g % 60)
          when 3 then 'M' || (2 + g % 8)
          when 4 then 'M' || (2 + g % 8)
          when 5 then 'M3×5×' || (3 + g % 9)
          when 7 then (0.5 + (g % 4) * 0.25)::text || ' mm²'
          when 8 then 'M' || (3 + g % 6)
          else null end,
        case when g % 50 = 0 then 'Voron' else null end
      from generate_series(1, 5000) g
    `);
    await t.db.execute(sql`
      insert into items (kind, name, category)
      select 'tool', 'Tool ' || g, null from generate_series(1, 100) g
    `);

    const start = performance.now();
    const { facts, index } = await loadCategories(t.db, {});
    const loaded = performance.now();
    const choice = { filter: "all" as const, size: null };
    const chips = categoryChips(index, facts, { ...choice, chosen: null });
    const key = "machine-screw";
    const view = applyChoice(
      facts.filter((f) => index.members(key).includes(f.id)),
      choice,
    );
    const plan = planCategoryView(view);
    const done = performance.now();
    console.info(
      `5,000 items: facts ${Math.round(loaded - start)} ms, index, chips and plan ${Math.round(done - loaded)} ms`,
    );
    expect(facts).toHaveLength(5100);
    expect(chips.length).toBeGreaterThan(5);
    expect(chips.find((c) => c.key === "machine-screw")?.count).toBeGreaterThan(
      1000,
    );
    expect(plan.tableIds.length + plan.looseIds.length).toBe(view.length);
    expect(plan.tooMany).toBe(true);
    // A query per item would take far longer than this.
    expect(done - start).toBeLessThan(2000);
  }, 30_000);
});
