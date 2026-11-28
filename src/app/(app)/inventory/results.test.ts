import { beforeEach, describe, expect, it } from "vitest";
import { countsByState, createItem } from "@/server/services/items";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
} from "../../../../test/helpers/factories";
import { PAGE_SIZE, parseInventoryQuery } from "./query";
import { loadChipCounts, loadResults, loadSizeCounts } from "./results";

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
