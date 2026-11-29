import { beforeEach, describe, expect, it } from "vitest";
import { TABLE_MEMBERS_MAX } from "@/lib/variant-table";
import { items } from "@/server/db/schema";
import { loadCategories } from "@/server/services/categories";
import { countsByState, createItem } from "@/server/services/items";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
} from "../../../../test/helpers/factories";
import { PAGE_SIZE, parseInventoryQuery } from "./query";
import {
  loadCategoryView,
  loadChipCounts,
  loadResults,
  loadSizeCounts,
  withChosenSize,
} from "./results";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

describe("loadResults", () => {
  it("reads one page, then more by following the cursor", async () => {
    for (let n = 0; n < PAGE_SIZE + 5; n++) {
      await createItem(
        t.db,
        { kind: "part", name: `Washer ${String(n).padStart(3, "0")}` },
        "user:test",
      );
    }
    const first = await loadResults(t.db, parseInventoryQuery({}));
    expect(first.items).toHaveLength(PAGE_SIZE);
    expect(first).toMatchObject({ total: PAGE_SIZE + 5, hasMore: true });

    const second = await loadResults(t.db, parseInventoryQuery({ pages: "2" }));
    expect(second.items).toHaveLength(PAGE_SIZE + 5);
    expect(second.hasMore).toBe(false);
    expect(new Set(second.items.map((i) => i.id)).size).toBe(PAGE_SIZE + 5);
    expect(second.items.map((i) => i.name)).toEqual(
      [...second.items.map((i) => i.name)].sort(),
    );
  });

  it("applies the search and the filter", async () => {
    await createItem(
      t.db,
      { kind: "tool", name: "Flush cutters" },
      "user:test",
    );
    const tools = await loadResults(
      t.db,
      parseInventoryQuery({ filter: "tools" }),
    );
    expect(tools.items.map((i) => i.name)).toEqual(["Flush cutters"]);
    const found = await loadResults(
      t.db,
      parseInventoryQuery({ q: "cutters" }),
    );
    expect(found.total).toBe(1);
    const none = await loadResults(t.db, parseInventoryQuery({ q: "zzzzqqq" }));
    expect(none).toMatchObject({ items: [], total: 0, hasMore: false });
  });
});

describe("loadResults with a size", () => {
  it("lists the items of the size, keeps Load more in that size and agrees with the chip", async () => {
    for (let n = 0; n < PAGE_SIZE + 3; n++) {
      await makeItem(t.db, {
        name: `Nut ${String(n).padStart(3, "0")}`,
        spec: "M3×8",
      });
    }
    await makeItem(t.db, { name: "Other", spec: "M30" });
    await makeItem(t.db, { name: "Bearing", spec: "608-2RS" });
    const first = await loadResults(t.db, parseInventoryQuery({ size: "M3" }));
    expect(first).toMatchObject({ total: PAGE_SIZE + 3, hasMore: true });
    expect(first.items).toHaveLength(PAGE_SIZE);
    const second = await loadResults(
      t.db,
      parseInventoryQuery({ size: "M3", pages: "2" }),
    );
    expect(second.items).toHaveLength(PAGE_SIZE + 3);
    expect(second.items.every((i) => i.spec === "M3×8")).toBe(true);
    const chips = await loadSizeCounts(t.db, parseInventoryQuery({}));
    expect(chips.find((c) => c.size === "M3")?.count).toBe(second.total);
  });
});

describe("loadSizeCounts", () => {
  it("lists each size found with its count, smallest first, following the search and the tab", async () => {
    await makeItem(t.db, { name: "Hex nut", spec: "M10" });
    await makeItem(t.db, { name: "Hex nut", spec: "M3" });
    await makeItem(t.db, { name: "Hex nut", spec: "M2.5" });
    await makeItem(t.db, { name: "Washer", spec: "M4" });
    await makeItem(t.db, { name: "Drill", kind: "tool", spec: "M4" });
    expect(await loadSizeCounts(t.db, parseInventoryQuery({}))).toEqual([
      { size: "M2.5", count: 1 },
      { size: "M3", count: 1 },
      { size: "M4", count: 2 },
      { size: "M10", count: 1 },
    ]);
    expect(
      await loadSizeCounts(t.db, parseInventoryQuery({ q: "hex" })),
    ).toEqual([
      { size: "M2.5", count: 1 },
      { size: "M3", count: 1 },
      { size: "M10", count: 1 },
    ]);
    expect(
      await loadSizeCounts(t.db, parseInventoryQuery({ filter: "tools" })),
    ).toEqual([{ size: "M4", count: 1 }]);
    // The chosen size does not narrow its own row.
    expect(
      (await loadSizeCounts(t.db, parseInventoryQuery({ size: "M3" }))).length,
    ).toBe(4);
  });

  it("adds the chosen size with 0 when nothing has it, in numeric order", async () => {
    await makeItem(t.db, { name: "Nut", spec: "M3" });
    await makeItem(t.db, { name: "Nut", spec: "M10" });
    expect(
      await loadSizeCounts(t.db, parseInventoryQuery({ size: "M6" })),
    ).toEqual([
      { size: "M3", count: 1 },
      { size: "M6", count: 0 },
      { size: "M10", count: 1 },
    ]);
    expect(
      await loadSizeCounts(t.db, parseInventoryQuery({ size: "M2.5" })),
    ).toEqual([
      { size: "M2.5", count: 0 },
      { size: "M3", count: 1 },
      { size: "M10", count: 1 },
    ]);
  });

  it("is empty when no item has a thread size and none is chosen", async () => {
    await makeItem(t.db, { name: "Bearing", spec: "608-2RS" });
    await makeItem(t.db, { name: "Drill", kind: "tool" });
    expect(await loadSizeCounts(t.db, parseInventoryQuery({}))).toEqual([]);
  });

  it("is the owner's case: one Hex Nut, M3, gives All sizes and M3 1", async () => {
    await makeItem(t.db, {
      name: "Hex Nut",
      spec: "M3",
      material: "Carbon Steel",
    });
    expect(await loadSizeCounts(t.db, parseInventoryQuery({}))).toEqual([
      { size: "M3", count: 1 },
    ]);
  });
});

describe("loadChipCounts", () => {
  it("counts low and out across the matches of a search, not the whole inventory", async () => {
    const box = await makeLocation(t.db, { name: "Box 01" });
    const stocked = async (name: string, qty: number, minQty: number) => {
      const item = await makeItem(t.db, { name, minQty });
      await makeMovement(t.db, item.id, box.id, qty);
      return item;
    };
    await stocked("Nut M3", 5, 10);
    await stocked("Nut M3 long", 50, 10);
    await stocked("Washer M4", 2, 10);
    const empty = await makeItem(t.db, { name: "Bolt M3", minQty: 10 });
    await makeMovement(t.db, empty.id, box.id, 3);
    await makeMovement(t.db, empty.id, box.id, -3);

    expect(await loadChipCounts(t.db, { q: "" })).toEqual(
      await countsByState(t.db),
    );
    expect(await loadChipCounts(t.db, { q: "m3" })).toMatchObject({
      low: 1,
      out: 1,
    });
    expect(await loadChipCounts(t.db, { q: "zzzzqqq" })).toMatchObject({
      low: 0,
      out: 0,
    });
  });

  it("with a size counts low and out among that size only", async () => {
    const box = await makeLocation(t.db, { name: "Box 01" });
    const stocked = async (name: string, spec: string, qty: number) => {
      const item = await makeItem(t.db, { name, spec, minQty: 10 });
      await makeMovement(t.db, item.id, box.id, qty);
    };
    await stocked("Nut", "M3", 5);
    await stocked("Nut long", "M3×8", 50);
    await stocked("Washer", "M4", 2);
    await stocked("Bolt", "M4×10", 3);
    expect(await loadChipCounts(t.db, { q: "", size: "M3" })).toMatchObject({
      low: 1,
      out: 0,
    });
    expect(await loadChipCounts(t.db, { q: "", size: "M4" })).toMatchObject({
      low: 2,
      out: 0,
    });
    expect(await loadChipCounts(t.db, { q: "nut", size: "M4" })).toMatchObject({
      low: 0,
      out: 0,
    });
    expect(await loadChipCounts(t.db, { q: "", size: null })).toEqual(
      await countsByState(t.db),
    );
    expect(await loadChipCounts(t.db, { q: "" })).toEqual(
      await countsByState(t.db),
    );
  });
});

/** Inserts parts in one statement: name, spec and the typed category are all a read needs. */
async function seedParts(
  rows: { name: string; spec?: string | null; category?: string | null }[],
) {
  const made = await t.db
    .insert(items)
    .values(
      rows.map((r) => ({
        kind: "part" as const,
        name: r.name,
        spec: r.spec ?? null,
        category: r.category ?? null,
      })),
    )
    .returning({ id: items.id });
  return made.map((m) => m.id);
}

async function viewOf(params: Record<string, string>) {
  const query = parseInventoryQuery(params);
  const loaded = await loadCategories(t.db, {
    query: query.q || undefined,
    chosen: query.category,
  });
  return loadCategoryView(t.db, query, loaded);
}

describe("loadCategoryView", () => {
  it("a category view puts 150 members of one table in the tables", async () => {
    const rows: { name: string; spec: string }[] = [];
    for (let length = 2; length <= 51; length++) {
      for (const head of ["BHCS", "SHCS", "FHCS"]) {
        rows.push({ name: `${head} Machine Screw`, spec: `M3×${length}` });
      }
    }
    await seedParts(rows);
    const view = await viewOf({ category: "machine-screw" });
    expect(view.tooMany).toBe(false);
    expect(view.tables).toHaveLength(1);
    const table = view.tables[0];
    expect(table?.rows).toHaveLength(50);
    expect(table?.cols.map((c) => c.label)).toEqual(["BHCS", "SHCS", "FHCS"]);
    const cells = table?.cells.flat() ?? [];
    expect(cells.filter((c) => c.type === "items")).toHaveLength(150);
    // More than one page of 100, and none of them is also a loose row.
    expect(view.results).toEqual({ items: [], total: 0, hasMore: false });
    expect(view.view.count).toBe(150);
    expect(view.chosen).toMatchObject({
      key: "machine-screw",
      label: "Machine screws",
      sources: { typed: 0, read: 150 },
    });
  });

  it("loose rows are paged by 30 with Load more", async () => {
    // Grouped as machine screws but with no size: ordinary rows.
    await seedParts(
      Array.from({ length: 40 }, () => ({ name: "BHCS Machine Screw" })),
    );
    const first = await viewOf({ category: "machine-screw" });
    expect(first.tables).toEqual([]);
    expect(first.results.items).toHaveLength(PAGE_SIZE);
    expect(first.results).toMatchObject({ total: 40, hasMore: true });
    const second = await viewOf({ category: "machine-screw", pages: "2" });
    expect(second.results.items).toHaveLength(40);
    expect(second.results.hasMore).toBe(false);
    expect(new Set(second.results.items.map((i) => i.id)).size).toBe(40);
  });

  it("the tables and the loose rows share the category: a table's members are not listed again", async () => {
    await seedParts([
      { name: "BHCS Machine Screw", spec: "M3×6" },
      { name: "SHCS Machine Screw", spec: "M3×8" },
      { name: "BHCS Machine Screw" },
    ]);
    const view = await viewOf({ category: "machine-screw" });
    expect(view.tables).toHaveLength(1);
    expect(view.results.items).toHaveLength(1);
    expect(view.results.items[0]?.spec).toBeNull();
  });

  it("over 300 table members it says too many and pages the whole view", async () => {
    expect(TABLE_MEMBERS_MAX).toBe(300);
    const rows: { name: string; spec: string }[] = [];
    for (let length = 2; length <= 102; length++) {
      for (const head of ["BHCS", "SHCS", "FHCS"]) {
        rows.push({ name: `${head} Machine Screw`, spec: `M3×${length}` });
      }
    }
    await seedParts(rows);
    const view = await viewOf({ category: "machine-screw" });
    expect(view.tooMany).toBe(true);
    expect(view.tables).toEqual([]);
    expect(view.view.count).toBe(303);
    expect(view.results.total).toBe(303);
    expect(view.results.items).toHaveLength(PAGE_SIZE);
    expect(view.results.hasMore).toBe(true);
  });

  it("size counts and Low and Out follow the category", async () => {
    const box = await makeLocation(t.db, { name: "Box 01" });
    const stocked = async (
      name: string,
      spec: string,
      qty: number,
      minQty?: number,
    ) => {
      const item = await makeItem(t.db, { name, spec, minQty });
      if (qty > 0) await makeMovement(t.db, item.id, box.id, qty);
      return item;
    };
    await stocked("BHCS Machine Screw", "M3×6", 5, 10);
    await stocked("SHCS Machine Screw", "M3×8", 0, 10);
    await stocked("FHCS Machine Screw", "M4×8", 50, 10);
    // Other categories: a low nut and an out washer must not count here.
    await stocked("Hex Nut", "M5", 1, 10);
    await stocked("Flat Washer", "M6", 0, 10);
    const view = await viewOf({ category: "machine-screw" });
    expect(view.view).toMatchObject({ count: 3, low: 1, out: 1 });
    expect(view.view.sizes).toEqual([
      { size: "M3", count: 2 },
      { size: "M4", count: 1 },
    ]);
    // A size narrows the view and the counts of Low and Out, but not the size row.
    const m3 = await viewOf({ category: "machine-screw", size: "M3" });
    expect(m3.view).toMatchObject({ count: 2, low: 1, out: 1 });
    expect(m3.view.sizes.map((s) => s.size)).toEqual(["M3", "M4"]);
    // The Low tab shows only the low item and the tables mark the rest as hidden.
    const low = await viewOf({
      category: "machine-screw",
      filter: "low",
    });
    expect(low.view.count).toBe(1);
    // A chosen size nothing has is kept with 0.
    const none = await viewOf({ category: "machine-screw", size: "M9" });
    expect(none.view.count).toBe(0);
    expect(none.view.sizes.at(-1)).toEqual({ size: "M9", count: 0 });
    expect(none.chips.find((c) => c.key === "machine-screw")?.count).toBe(0);
  });

  it("a search narrows the view and the tables hide what it left out", async () => {
    await seedParts([
      { name: "BHCS Machine Screw", spec: "M3×12" },
      { name: "SHCS Machine Screw", spec: "M3×12" },
      { name: "BHCS Machine Screw", spec: "M3×8" },
      { name: "SHCS Machine Screw", spec: "M3×8" },
    ]);
    const view = await viewOf({ q: "m3 12", category: "machine-screw" });
    expect(view.view.count).toBe(2);
    const table = view.tables[0];
    expect(table?.rows.map((r) => r.label)).toEqual(["×12"]);
    expect(table?.cells.flat().every((c) => c.type === "items")).toBe(true);
  });

  it("the Low tab narrows the view and the empty crossings are dots", async () => {
    const box = await makeLocation(t.db, { name: "Box 01" });
    const stocked = async (name: string, spec: string, qty: number) => {
      const item = await makeItem(t.db, { name, spec, minQty: 10 });
      if (qty > 0) await makeMovement(t.db, item.id, box.id, qty);
    };
    await stocked("BHCS Machine Screw", "M3×12", 3);
    await stocked("SHCS Machine Screw", "M3×8", 4);
    await stocked("BHCS Machine Screw", "M3×8", 40);
    await stocked("SHCS Machine Screw", "M3×12", 40);
    // Two out of stock, in two different crossings.
    await stocked("BHCS Machine Screw", "M3×16", 0);
    await stocked("SHCS Machine Screw", "M3×20", 0);
    const low = await viewOf({ category: "machine-screw", filter: "low" });
    expect(low.view.count).toBe(2);
    const types = low.tables[0]?.cells.flat().map((c) => c.type);
    expect(types?.filter((type) => type === "items")).toHaveLength(2);
    expect(types?.filter((type) => type === "hidden")).toHaveLength(2);
    expect(types).not.toContain("none");
    // The tab hid them: not "under another category", and the search is not needed to say so.
    const hidden = (low.tables[0]?.cells.flat() ?? []).filter(
      (c) => c.type === "hidden",
    );
    for (const cell of hidden) {
      expect(cell).toMatchObject({ why: "filtered" });
      expect(cell.spoken).toMatch(/, not in these results$/);
    }
    // The Out tab narrows in the same way: its empty crossings are dots too.
    const out = await viewOf({ category: "machine-screw", filter: "out" });
    expect(out.view.count).toBe(2);
    const outCells = out.tables[0]?.cells.flat() ?? [];
    expect(outCells.filter((c) => c.type === "items")).toHaveLength(2);
    expect(outCells.some((c) => c.type === "none")).toBe(false);
    const outHidden = outCells.filter((c) => c.type === "hidden");
    expect(outCells).toHaveLength(4);
    expect(outHidden).toHaveLength(2);
    for (const cell of outHidden) {
      expect(cell).toMatchObject({ why: "filtered" });
      expect(cell.spoken).toMatch(/, not in these results$/);
    }
  });

  it("the Low and Out counts of a category follow the tab as they do without it", async () => {
    const box = await makeLocation(t.db, { name: "Box 01" });
    const stocked = async (name: string, spec: string, qty: number) => {
      const item = await makeItem(t.db, { name, spec, minQty: 10 });
      if (qty > 0) await makeMovement(t.db, item.id, box.id, qty);
    };
    await stocked("BHCS Machine Screw", "M3×6", 3);
    await stocked("SHCS Machine Screw", "M3×8", 0);
    await stocked("FHCS Machine Screw", "M3×8", 40);
    const all = await viewOf({ category: "machine-screw" });
    expect(all.view).toMatchObject({ count: 3, low: 1, out: 1 });
    for (const filter of ["low", "out"]) {
      const tab = await viewOf({ category: "machine-screw", filter });
      expect(tab.view.count).toBe(1);
      expect(tab.view.low).toBe(all.view.low);
      expect(tab.view.out).toBe(all.view.out);
    }
  });

  it("names a typed category by what the owner typed when a search hides all its items", async () => {
    await seedParts([
      { name: "Gasket", category: "Springs" },
      { name: "Glue", category: "Adhesives" },
      { name: "Epoxy glue", category: "Adhesives" },
    ]);
    // The search finds none of the springs: the chip and the title still say "Springs".
    const none = await viewOf({ q: "zzz", category: "spring" });
    expect(none.chosen?.label).toBe("Springs");
    expect(none.chips.find((c) => c.key === "spring")).toEqual({
      key: "spring",
      label: "Springs",
      count: 0,
    });
    const some = await viewOf({ q: "glue", category: "spring" });
    expect(some.chosen?.label).toBe("Springs");
    expect(some.chips.map((c) => c.label)).toEqual(["Adhesives", "Springs"]);
    // A key nothing holds is still its own label.
    const unknown = await viewOf({ q: "glue", category: "no-such-thing" });
    expect(unknown.chosen?.label).toBe("no-such-thing");
  });

  it("a variant under another typed category is a dot, not a dash", async () => {
    await seedParts([
      { name: "BHCS Machine Screw", spec: "M3×6" },
      { name: "SHCS Machine Screw", spec: "M3×8" },
      { name: "SHCS Machine Screw", spec: "M3×6", category: "Other" },
    ]);
    const view = await viewOf({ category: "machine-screw" });
    const cells = view.tables[0]?.cells.flat() ?? [];
    const hidden = cells.filter((c) => c.type === "hidden");
    expect(hidden).toHaveLength(1);
    expect(hidden[0]).toMatchObject({ why: "elsewhere" });
    expect(cells.filter((c) => c.type === "none")).toHaveLength(1);
  });

  it("_none lists the items with no category as ordinary rows, and a typed key lists its own", async () => {
    await seedParts([
      { name: "Glue stick" },
      { name: "Cable ties" },
      { name: "Epoxy", category: "Adhesives" },
      { name: "BHCS Machine Screw", spec: "M3×6" },
      { name: "SHCS Machine Screw", spec: "M3×8" },
    ]);
    const none = await viewOf({ category: "_none" });
    expect(none.tables).toEqual([]);
    expect(none.chosen).toMatchObject({ key: "_none", label: "No category" });
    expect(none.results.items.map((i) => i.name).sort()).toEqual([
      "Cable ties",
      "Glue stick",
    ]);
    const typed = await viewOf({ category: "adhesive" });
    expect(typed.chosen).toMatchObject({
      label: "Adhesives",
      sources: { typed: 1, read: 0 },
    });
    expect(typed.results.items.map((i) => i.name)).toEqual(["Epoxy"]);
    // The chips: the built-in one, the typed one after it, then No category.
    expect(typed.chips.map((c) => [c.label, c.count])).toEqual([
      ["Machine screws", 2],
      ["Adhesives", 1],
      ["No category", 2],
    ]);
  });

  it("an unknown category is an empty view, still named", async () => {
    await seedParts([{ name: "BHCS Machine Screw", spec: "M3×6" }]);
    const view = await viewOf({ category: "no-such-thing" });
    expect(view.view.count).toBe(0);
    expect(view.chosen?.label).toBe("no-such-thing");
    expect(view.results.items).toEqual([]);
  });
});

describe("withChosenSize", () => {
  it("adds the chosen size with 0 in numeric order, and leaves a present one alone", () => {
    const sizes = [
      { size: "M3", count: 2 },
      { size: "M10", count: 1 },
    ];
    expect(withChosenSize(sizes, "M6")).toEqual([
      { size: "M3", count: 2 },
      { size: "M6", count: 0 },
      { size: "M10", count: 1 },
    ]);
    expect(withChosenSize(sizes, "M3")).toEqual(sizes);
    expect(withChosenSize(sizes, null)).toEqual(sizes);
  });
});
