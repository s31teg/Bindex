import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { itemBarcodes } from "@/server/db/schema";
import { rememberBarcode } from "@/server/services/barcodes";
import { createItem } from "@/server/services/items";
import { createLocation } from "@/server/services/locations";
import { adjustStock, listMovements, setCount } from "@/server/services/stock";
import { setupTestDb } from "../../../../test/helpers/db";
import {
  backToList,
  barcodeRows,
  loadItemPage,
  resolveTarget,
  summariseMovements,
} from "./item-data";

const t = setupTestDb();
let rooms = 0;

async function world() {
  const room = await createLocation(t.db, {
    kind: "room",
    name: `Office ${++rooms}`,
  });
  const shelf = await createLocation(t.db, {
    kind: "shelf",
    name: "Shelf A",
    parentId: room.id,
  });
  const box = await createLocation(t.db, {
    kind: "other",
    name: "Box 01",
    parentId: shelf.id,
  });
  const item = await createItem(
    t.db,
    {
      kind: "part",
      name: "Heat-set insert",
      spec: "M3×5×4",
      minQty: 20,
      placement: { locationId: box.id, quantity: 132 },
      supplier: {
        url: "https://store.example.com/p/ab012",
        productName: "Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
      },
    },
    "user:test",
  );
  return { room, shelf, box, item };
}

describe("resolveTarget", () => {
  it("finds an item by its code in any case, with or without hyphens", async () => {
    const { item } = await world();
    const code = item.code as string;
    for (const written of [
      code,
      code.toLowerCase(),
      `${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase(),
      ` ${code} `,
      `https://bindex.example.com/I/${code}`,
    ]) {
      expect(await resolveTarget(t.db, written)).toEqual({
        type: "item",
        itemId: item.id,
      });
    }
  });

  it("finds an item by its id", async () => {
    const { item } = await world();
    expect(await resolveTarget(t.db, item.id)).toEqual({
      type: "item",
      itemId: item.id,
    });
  });

  it("says a place's code belongs to a place", async () => {
    const { box } = await world();
    const { getCodeFor } = await import("@/server/services/codes");
    const code = (await getCodeFor(t.db, { locationId: box.id })) as string;
    expect(await resolveTarget(t.db, code.toLowerCase())).toEqual({
      type: "place",
      code,
    });
  });

  it("finds nothing for an unknown code or for nonsense", async () => {
    expect(await resolveTarget(t.db, "ZZZZZZ")).toBeNull();
    expect(await resolveTarget(t.db, "not a code")).toBeNull();
    expect(await resolveTarget(t.db, "")).toBeNull();
    expect(await resolveTarget(t.db, "%E0%A4%A")).toBeNull();
  });
});

describe("loadItemPage", () => {
  it("gives the places with short labels and breadcrumb links", async () => {
    const { item, box, room } = await world();
    const page = await loadItemPage(t.db, item.id);
    expect(page.places).toHaveLength(1);
    expect(page.places[0]).toMatchObject({
      locationId: box.id,
      path: `${room.name} / Shelf A / Box 01`,
      label: "Shelf A / Box 01",
      quantity: 132,
    });
    expect(page.places[0]?.crumbs.map((c) => c.label)).toEqual([
      room.name,
      "Shelf A",
      "Box 01",
    ]);
    const [office, shelf, last] = page.places[0]?.crumbs ?? [];
    expect(office?.href).toMatch(/^\/places\/[0-9A-Z]{6}$/);
    expect(shelf?.href).toMatch(/^\/places\/[0-9A-Z]{6}$/);
    expect(last?.href).toBeUndefined();
  });

  it("offers every place as a destination and reads the primary store link", async () => {
    const { item, room } = await world();
    const page = await loadItemPage(t.db, item.id);
    const mine = page.destinations.filter((p) => p.path.startsWith(room.name));
    expect(mine.map((p) => p.path)).toEqual([
      room.name,
      `${room.name} / Shelf A`,
      `${room.name} / Shelf A / Box 01`,
    ]);
    expect(page.link).toMatchObject({ productCode: "AB012", packQty: 20 });
  });
});

describe("the Barcodes card's rows", () => {
  const noon = (day: number) => new Date(Date.UTC(2026, 10, day, 12));

  it("are empty for an item with no barcodes", async () => {
    const { item } = await world();
    expect(await barcodeRows(t.db, item.id)).toEqual([]);
    expect((await loadItemPage(t.db, item.id)).barcodes).toEqual([]);
  });

  it("write how each came and the date as text, oldest first, with the other items that carry it", async () => {
    const { item } = await world();
    const other = await createItem(
      t.db,
      { kind: "part", name: "Hex nut", spec: "M4" },
      "user:test",
    );
    const dated = async (
      text: string,
      source: "scan" | "photo",
      day: number,
    ) => {
      const { barcode } = await rememberBarcode(t.db, {
        itemId: item.id,
        text,
        source,
      });
      await t.db
        .update(itemBarcodes)
        .set({ createdAt: noon(day) })
        .where(eq(itemBarcodes.id, barcode.id));
    };
    await dated("5012345678900", "scan", 30);
    await dated("0012345678905", "photo", 12);
    await rememberBarcode(t.db, {
      itemId: other.id,
      text: "5012345678900",
      source: "typed",
    });
    // Oldest first by the time it was remembered: the photo one (12 Nov) is older.
    const rows = (await loadItemPage(t.db, item.id)).barcodes;
    expect(rows.map((r) => [r.text, r.source, r.came])).toEqual([
      [
        "0012345678905",
        "photo",
        "Read from its photo when it was added, 12 Nov 2026",
      ],
      ["5012345678900", "scan", "Remembered in Put away, 30 Nov 2026"],
    ]);
    expect(rows[0]?.alsoOn).toEqual([]);
    expect(rows[1]?.alsoOn).toEqual([
      { name: "Hex nut M4", href: `/i/${other.code}` },
    ]);
  });
});

describe("summariseMovements", () => {
  it("works out what a count found and names places only when asked", async () => {
    const { item, box } = await world();
    await setCount(
      t.db,
      { itemId: item.id, locationId: box.id, quantity: 116 },
      "user:test",
    );
    await adjustStock(
      t.db,
      { itemId: item.id, locationId: box.id, delta: -4, reason: "consume" },
      "user:test",
    );
    const page = await loadItemPage(t.db, item.id);
    const { movements } = await listMovements(t.db, { itemId: item.id });
    const rows = summariseMovements(movements, page.places, {
      showPlace: false,
    });
    expect(rows.map((r) => [r.reason, r.delta])).toEqual([
      ["consume", -4],
      ["adjust", -16],
      ["initial", 132],
    ]);
    expect(rows.every((r) => r.detail === undefined)).toBe(true);
    const withPlaces = summariseMovements(movements, page.places, {
      showPlace: true,
    });
    expect(withPlaces[0]?.detail).toBe("Shelf A / Box 01");
  });

  it("marks an undone movement", async () => {
    const { item, box } = await world();
    const moved = await adjustStock(
      t.db,
      { itemId: item.id, locationId: box.id, delta: -4, reason: "consume" },
      "user:test",
    );
    const { undoMovement } = await import("@/server/services/stock");
    await undoMovement(t.db, moved.movement.id, "user:test");
    const page = await loadItemPage(t.db, item.id);
    const { movements } = await listMovements(t.db, { itemId: item.id });
    const rows = summariseMovements(movements, page.places, {
      showPlace: false,
    });
    expect(rows[0]?.detail).toContain("Undo");
    expect(rows[1]?.detail).toContain("Undone");
  });
});

describe("backToList", () => {
  it("returns to the search the person came from", () => {
    expect(backToList("/inventory?q=m3&filter=low")).toBe(
      "/inventory?q=m3&filter=low",
    );
    expect(backToList("/inventory")).toBe("/inventory");
  });

  it("returns to the place an item was added from", () => {
    expect(backToList("/places/ZJCD4C")).toBe("/places/ZJCD4C");
    expect(backToList("/places/ZJCD4C/../x")).toBe("/inventory");
    expect(backToList("/places/ZJCD4C?x=//evil.example")).toBe("/inventory");
  });

  it("falls back to the plain list for anything else", () => {
    for (const value of [
      undefined,
      "",
      "https://example.com/inventory",
      "//example.com",
      "/inventoryx",
      "/places",
      "/inventory?q=a#frag",
      "/inventory?next=//example.com",
    ]) {
      expect(backToList(value)).toBe("/inventory");
    }
    expect(backToList(["/inventory?q=m3"])).toBe("/inventory?q=m3");
  });
});
