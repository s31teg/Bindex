import { describe, expect, it } from "vitest";
import { countsByState, createItem } from "@/server/services/items";
import { setupTestDb } from "../../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
} from "../../../../test/helpers/factories";
import { PAGE_SIZE, parseInventoryQuery } from "./query";
import { loadChipCounts, loadResults } from "./results";

const t = setupTestDb();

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
});
