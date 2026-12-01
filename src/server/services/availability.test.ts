import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeLocation } from "../../../test/helpers/factories";
import { items, publicCodes, supplierLinks } from "../db/schema";
import { ValidationError } from "../errors";
import {
  checkAvailability,
  MAX_LINES,
  namedSizes,
  prepareQuery,
  REASON_KINDS,
} from "./availability";
import { rememberBarcode } from "./barcodes";
import { allocateCode } from "./codes";
import { createItem } from "./items";

const t = setupTestDb();
const actor = "user:test";

beforeEach(async () => {
  await resetData(t.db);
});

async function fixture() {
  const box = await makeLocation(t.db, { name: "Box 01" });
  const b2 = await makeLocation(t.db, {
    name: "B2",
    kind: "compartment",
    parentId: box.id,
    rowIdx: 1,
    colIdx: 1,
  });
  const drawer = await makeLocation(t.db, { name: "Drawer 3", kind: "drawer" });
  const b2Code = await allocateCode(t.db, { locationId: b2.id });
  const brass = await createItem(
    t.db,
    {
      kind: "part",
      name: "Heat-Insert Nut",
      spec: "M3×5×4",
      material: "brass",
      placement: { locationId: b2.id, quantity: 12 },
      supplier: {
        url: "https://bindex.example.com/p/brass?id=1&utm_source=x",
        productName: "Heat-Insert Nut (20PCS) - AB012",
      },
    },
    actor,
  );
  const steel = await createItem(
    t.db,
    {
      kind: "part",
      name: "Insert Nut",
      spec: "M3x5x4",
      material: "steel",
      placement: { locationId: drawer.id, quantity: 3 },
    },
    actor,
  );
  const washer = await createItem(
    t.db,
    {
      kind: "part",
      name: "Flat Washer",
      spec: "M4",
      placement: { locationId: drawer.id, quantity: 30 },
    },
    actor,
  );
  const bolt = await createItem(
    t.db,
    {
      kind: "part",
      name: "Hex Bolt",
      spec: "M6×20",
      placement: { locationId: box.id, quantity: 0 },
      supplier: {
        url: "https://bindex.example.com/p/bolt",
        productName: "Hex Bolt - B-ZC003",
      },
    },
    actor,
  );
  return { box, b2, drawer, b2Code, brass, steel, washer, bolt };
}

describe("checkAvailability", () => {
  it("resolves a line by item id and reports where the stock is", async () => {
    const f = await fixture();
    const result = await checkAvailability(t.db, {
      lines: [{ itemId: f.brass.id, quantity: 10 }],
    });
    expect(result.lines[0]).toMatchObject({
      index: 0,
      status: "ok",
      itemId: f.brass.id,
      code: f.brass.code,
      name: "Heat-Insert Nut",
      have: 12,
      need: 10,
      candidates: [],
      reorder: null,
      locations: [{ path: "Box 01 / B2", code: f.b2Code, quantity: 12 }],
    });
    expect(result.summary).toEqual({
      ok: 1,
      short: 0,
      missing: 0,
      ambiguous: 0,
      total: 1,
    });
  });

  it("finds an item by a product code in either printed form, however the link stores it", async () => {
    const f = await fixture();
    const result = await checkAvailability(t.db, {
      lines: [
        // Linked as "AB012"; the parts list says "B-AB012".
        { productCode: "B-AB012", quantity: 1 },
        { query: "M3x5x4 Heat-Insert Nut (20PCS) - B-AB012", quantity: 1 },
        // Linked as "B-ZC003"; the parts list says "ZC003".
        { productCode: "zc003", quantity: 1 },
        { query: "Hex Bolt - ZC003", quantity: 1 },
      ],
    });
    expect(result.lines.map((line) => line.itemId)).toEqual([
      f.brass.id,
      f.brass.id,
      f.bolt.id,
      f.bolt.id,
    ]);
  });

  it("is ok at exactly the needed quantity and short one below", async () => {
    const f = await fixture();
    const exact = await checkAvailability(t.db, {
      lines: [{ itemId: f.brass.id, quantity: 12 }],
    });
    expect(exact.lines[0]?.status).toBe("ok");
    const over = await checkAvailability(t.db, {
      lines: [{ itemId: f.brass.id, quantity: 13 }],
    });
    expect(over.lines[0]?.status).toBe("short");
  });

  it("resolves by exact product code, case-insensitively", async () => {
    const f = await fixture();
    const result = await checkAvailability(t.db, {
      lines: [
        { productCode: "ab012", quantity: 1 },
        { productCode: "B-ZC003", quantity: 1 },
      ],
    });
    expect(result.lines[0]).toMatchObject({ status: "ok", itemId: f.brass.id });
    expect(result.lines[1]).toMatchObject({
      status: "short",
      itemId: f.bolt.id,
      have: 0,
    });
  });

  it("finds a product code inside the query text", async () => {
    const f = await fixture();
    const result = await checkAvailability(t.db, {
      lines: [{ query: "Heat-Insert Nut (20PCS) - AB012", quantity: 4 }],
    });
    expect(result.lines[0]).toMatchObject({ status: "ok", itemId: f.brass.id });
  });

  it("resolves by exact normalised spec", async () => {
    const f = await fixture();
    const result = await checkAvailability(t.db, {
      lines: [{ query: "M6 x 20 hex bolt", quantity: 1 }],
    });
    expect(result.lines[0]).toMatchObject({
      itemId: f.bolt.id,
      status: "short",
    });
  });

  it("does not accept a part that shares only the spec with what the line names, but offers it as the one candidate instead of saying it is missing", async () => {
    const f = await fixture();
    // The only M6×20 part is a hex bolt: a "nylon spacer" of that size is not
    // taken for it, and not reported missing either (it was "missing" before).
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "M6 x 20 nylon spacer", quantity: 2 },
        { query: "M6 x 20 bolts", quantity: 1 },
        { query: "M6x20", quantity: 1 },
      ],
    });
    expect(result.lines[0]).toMatchObject({
      status: "ambiguous",
      itemId: null,
    });
    expect(result.lines[0]?.candidates.map((c) => c.itemId)).toEqual([
      f.bolt.id,
    ]);
    expect(result.lines[1]).toMatchObject({ itemId: f.bolt.id });
    expect(result.lines[2]).toMatchObject({ itemId: f.bolt.id });
    expect(result.summary.ok).toBe(0);
    expect(result.summary.missing).toBe(0);
    expect(result.summary.ambiguous).toBe(1);
  });

  it("shows the socket cap screw for 'M3x23 bolt' instead of saying there is none", async () => {
    const screw = await createItem(
      t.db,
      {
        kind: "part",
        name: "Socket cap screw M3x23",
        spec: "M3x23",
        placement: {
          locationId: (
            await makeLocation(t.db, { name: "Tray", kind: "drawer" })
          ).id,
          quantity: 40,
        },
      },
      actor,
    );
    const result = await checkAvailability(t.db, {
      lines: [{ query: "M3x23 bolt", quantity: 4 }],
    });
    const line = result.lines[0];
    expect(line?.status).toBe("ambiguous");
    expect(line?.itemId).toBeNull();
    expect(line?.candidates).toHaveLength(1);
    expect(line?.candidates[0]).toMatchObject({
      itemId: screw.id,
      name: "Socket cap screw M3x23",
      spec: "M3×23",
      quantity: 40,
    });
  });

  it("ignores number and quantity words, so 'eight M3x12 screws' is the M3x12 screw", async () => {
    const screw = await createItem(
      t.db,
      {
        kind: "part",
        name: "Socket cap screw",
        spec: "M3x12",
        placement: {
          locationId: (
            await makeLocation(t.db, { name: "Tray", kind: "drawer" })
          ).id,
          quantity: 100,
        },
      },
      actor,
    );
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "eight M3x12 screws", quantity: 8 },
        { query: "M3 x 12 screws", quantity: 8 },
        { query: "a dozen M3x12 screws", quantity: 12 },
        { query: "about twenty M3 x 12 screws, 2 bags", quantity: 20 },
      ],
    });
    for (const line of result.lines) {
      expect(line).toMatchObject({ status: "ok", itemId: screw.id });
    }
  });

  it("is still missing when no item has the spec and the text finds nothing", async () => {
    await fixture();
    const result = await checkAvailability(t.db, {
      lines: [{ query: "M2.5 x 99 qqqqzzzz", quantity: 1 }],
    });
    expect(result.lines[0]).toMatchObject({
      status: "missing",
      itemId: null,
      candidates: [],
    });
  });

  it("uses the other words to choose between items sharing a spec, else is ambiguous", async () => {
    const f = await fixture();
    const chosen = await checkAvailability(t.db, {
      lines: [
        { query: "M3 x 5 x 4 brass insert", quantity: 2 },
        { query: "m3×5×4 steel", quantity: 2 },
      ],
    });
    expect(chosen.lines[0]).toMatchObject({ status: "ok", itemId: f.brass.id });
    expect(chosen.lines[1]).toMatchObject({ status: "ok", itemId: f.steel.id });

    const vague = await checkAvailability(t.db, {
      lines: [{ query: "M3x5x4", quantity: 2 }],
    });
    expect(vague.lines[0]?.status).toBe("ambiguous");
    expect(vague.lines[0]?.itemId).toBeNull();
    expect(vague.lines[0]?.candidates.map((c) => c.itemId).sort()).toEqual(
      [f.brass.id, f.steel.id].sort(),
    );
    expect(vague.lines[0]?.candidates[0]).toHaveProperty("path");
  });

  it("resolves by text, but a typo or a cut-off word is only a candidate", async () => {
    const f = await fixture();
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "flat washer", quantity: 5 },
        { query: "flat washr", quantity: 5 },
        { query: "hex bol", quantity: 1 },
      ],
    });
    expect(result.lines[0]).toMatchObject({
      status: "ok",
      itemId: f.washer.id,
    });
    // A misspelt word is not a fit: the washer is offered, not taken.
    for (const [i, item] of [
      [1, f.washer],
      [2, f.bolt],
    ] as const) {
      expect(result.lines[i], result.lines[i]?.query ?? "").toMatchObject({
        status: "ambiguous",
        itemId: null,
        reason: { kind: "different_description" },
      });
      expect(result.lines[i]?.candidates.map((c) => c.itemId)).toEqual([
        item.id,
      ]);
    }
  });

  it("is ambiguous with at most 3 candidates when several match equally", async () => {
    const f = await fixture();
    for (const name of ["Nut A", "Nut B", "Nut C", "Nut D"]) {
      await createItem(t.db, { kind: "part", name }, actor);
    }
    const result = await checkAvailability(t.db, {
      lines: [{ query: "nut", quantity: 1 }],
    });
    const line = result.lines[0];
    expect(line?.status).toBe("ambiguous");
    expect(line?.candidates.length).toBeLessThanOrEqual(3);
    expect(line?.candidates.length).toBeGreaterThan(1);
    expect(line?.have).toBe(0);
    expect(line?.reorder).toBeNull();
    expect(f.brass.id).toBeTruthy();
  });

  it("is missing when nothing matches", async () => {
    await fixture();
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "qqqqzzzz", quantity: 1 },
        { productCode: "ZZ999", quantity: 1 },
        { itemId: "00000000-0000-4000-8000-000000000000", quantity: 1 },
      ],
    });
    for (const line of result.lines) {
      expect(line).toMatchObject({
        status: "missing",
        itemId: null,
        have: 0,
        locations: [],
        candidates: [],
        reorder: null,
      });
    }
    expect(result.summary.missing).toBe(3);
  });

  it("an unknown item id falls back to the query on the same line", async () => {
    const f = await fixture();
    const result = await checkAvailability(t.db, {
      lines: [
        {
          itemId: "00000000-0000-4000-8000-000000000000",
          query: "flat washer",
          quantity: 1,
        },
      ],
    });
    expect(result.lines[0]).toMatchObject({
      itemId: f.washer.id,
      status: "ok",
    });
  });

  it("resolves in the documented order: item id, then product code, then text", async () => {
    const f = await fixture();
    const result = await checkAvailability(t.db, {
      lines: [
        {
          itemId: f.washer.id,
          productCode: "AB012",
          query: "hex bolt",
          quantity: 1,
        },
        { productCode: "AB012", query: "hex bolt", quantity: 1 },
      ],
    });
    expect(result.lines[0]?.itemId).toBe(f.washer.id);
    expect(result.lines[1]?.itemId).toBe(f.brass.id);
  });

  it("a short line carries reorder details with packs to cover the shortfall", async () => {
    const f = await fixture();
    const result = await checkAvailability(t.db, {
      lines: [
        { itemId: f.brass.id, quantity: 55, note: "for the printer" },
        { itemId: f.steel.id, quantity: 10 },
      ],
    });
    // 55 needed, 12 on hand: 43 short, packs of 20 -> 3.
    expect(result.lines[0]).toMatchObject({
      status: "short",
      have: 12,
      need: 55,
      note: "for the printer",
      reorder: {
        url: "https://bindex.example.com/p/brass?id=1",
        productCode: "AB012",
        packQty: 20,
        packsToBuy: 3,
      },
    });
    // No supplier link on the steel insert.
    expect(result.lines[1]).toMatchObject({ status: "short", reorder: null });
    expect(result.summary).toEqual({
      ok: 0,
      short: 2,
      missing: 0,
      ambiguous: 0,
      total: 2,
    });
  });

  it("reorder has a null pack count when the pack size is unknown", async () => {
    const f = await fixture();
    const { addSupplierLink } = await import("./suppliers");
    await addSupplierLink(t.db, f.steel.id, {
      url: "https://bindex.example.com/p/steel",
    });
    const result = await checkAvailability(t.db, {
      lines: [{ itemId: f.steel.id, quantity: 10 }],
    });
    expect(result.lines[0]?.reorder).toEqual({
      url: "https://bindex.example.com/p/steel",
      productCode: null,
      packQty: null,
      packsToBuy: null,
    });
  });

  it("sums stock across places and lists each", async () => {
    const f = await fixture();
    const { adjustStock } = await import("./stock");
    await adjustStock(
      t.db,
      { itemId: f.washer.id, locationId: f.b2.id, delta: 5, reason: "receive" },
      actor,
    );
    const result = await checkAvailability(t.db, {
      lines: [{ itemId: f.washer.id, quantity: 33 }],
    });
    expect(result.lines[0]).toMatchObject({ status: "ok", have: 35 });
    expect(result.lines[0]?.locations.map((l) => [l.path, l.quantity])).toEqual(
      [
        ["Drawer 3", 30],
        ["Box 01 / B2", 5],
      ],
    );
  });

  it("ignores archived items when searching but not when named by id", async () => {
    const f = await fixture();
    const { archiveItem } = await import("./items");
    await archiveItem(t.db, f.washer.id);
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "flat washer", quantity: 1 },
        { itemId: f.washer.id, quantity: 1 },
      ],
    });
    expect(result.lines[0]?.status).toBe("missing");
    expect(result.lines[1]?.status).toBe("ok");
  });

  it("mixes every status in one call and keeps request order", async () => {
    const f = await fixture();
    const result = await checkAvailability(t.db, {
      lines: [
        { itemId: f.brass.id, quantity: 1 },
        { itemId: f.bolt.id, quantity: 100 },
        { query: "qqqqzzzz", quantity: 1 },
        { query: "M3x5x4", quantity: 1 },
      ],
    });
    expect(result.lines.map((l) => [l.index, l.status])).toEqual([
      [0, "ok"],
      [1, "short"],
      [2, "missing"],
      [3, "ambiguous"],
    ]);
    expect(result.summary).toEqual({
      ok: 1,
      short: 1,
      missing: 1,
      ambiguous: 1,
      total: 4,
    });
  });

  it("accepts 100 lines and rejects 101, an empty list and malformed lines", async () => {
    const f = await fixture();
    const line = { itemId: f.brass.id, quantity: 1 };
    const hundred = await checkAvailability(t.db, {
      lines: Array.from({ length: 100 }, () => line),
    });
    expect(hundred.summary.total).toBe(100);
    for (const lines of [
      Array.from({ length: 101 }, () => line),
      [],
      [{ quantity: 1 }],
      [{ itemId: f.brass.id, quantity: 0 }],
      [{ itemId: f.brass.id, quantity: 1.5 }],
    ]) {
      await expect(checkAvailability(t.db, { lines })).rejects.toBeInstanceOf(
        ValidationError,
      );
    }
  });
});

// --- Repairs ---------------------------------------------------------------------------

describe("checkAvailability with one item on several lines", () => {
  it("checks the combined need: two lines of 60 against 100 are both short", async () => {
    const box = await makeLocation(t.db, { name: "Bin" });
    const screw = await createItem(
      t.db,
      {
        kind: "part",
        name: "Socket cap screw",
        placement: { locationId: box.id, quantity: 100 },
        supplier: {
          url: "https://bindex.example.com/p/screw",
          packQty: 50,
        },
      },
      actor,
    );
    const result = await checkAvailability(t.db, {
      lines: [
        { itemId: screw.id, quantity: 60 },
        { query: "Socket cap screw", quantity: 60 },
      ],
    });
    expect(result.lines.map((l) => l.status)).toEqual(["short", "short"]);
    expect(result.summary).toMatchObject({ ok: 0, short: 2 });
    for (const line of result.lines) {
      expect(line).toMatchObject({ have: 100, need: 60, totalNeed: 120 });
      // 20 short of the combined 120, in packs of 50.
      expect(line.reorder?.packsToBuy).toBe(1);
    }
  });

  it("stays ok when the lines together fit, and sums three lines", async () => {
    const box = await makeLocation(t.db, { name: "Bin" });
    const screw = await createItem(
      t.db,
      {
        kind: "part",
        name: "Socket cap screw",
        placement: { locationId: box.id, quantity: 100 },
      },
      actor,
    );
    const fits = await checkAvailability(t.db, {
      lines: [
        { itemId: screw.id, quantity: 60 },
        { itemId: screw.id, quantity: 40 },
      ],
    });
    expect(fits.lines.map((l) => [l.status, l.totalNeed])).toEqual([
      ["ok", 100],
      ["ok", 100],
    ]);
    const over = await checkAvailability(t.db, {
      lines: [
        { itemId: screw.id, quantity: 40 },
        { itemId: screw.id, quantity: 40 },
        { itemId: screw.id, quantity: 40 },
      ],
    });
    expect(over.lines.map((l) => l.status)).toEqual([
      "short",
      "short",
      "short",
    ]);
  });

  it("does not add up lines for different items or unresolved lines", async () => {
    const f = await fixture();
    const result = await checkAvailability(t.db, {
      lines: [
        { itemId: f.brass.id, quantity: 12 },
        { itemId: f.washer.id, quantity: 30 },
        { query: "qqqqzzzz", quantity: 7 },
      ],
    });
    expect(result.lines.map((l) => [l.status, l.totalNeed])).toEqual([
      ["ok", 12],
      ["ok", 30],
      ["missing", 7],
    ]);
  });
});

describe("checkAvailability with many lines", () => {
  it("fills in names for resolved and candidate items beyond 100 ids", async () => {
    const box = await makeLocation(t.db, { name: "Bin" });
    const ids: string[] = [];
    for (let i = 0; i < 99; i++) {
      const item = await createItem(
        t.db,
        {
          kind: "part",
          name: `Filler ${String(i).padStart(3, "0")}`,
          placement: { locationId: box.id, quantity: 1 },
        },
        actor,
      );
      ids.push(item.id);
    }
    for (const n of [1, 2, 3]) {
      await createItem(
        t.db,
        { kind: "part", name: `Twin ${n}`, spec: "M7x7x7" },
        actor,
      );
    }
    const result = await checkAvailability(t.db, {
      lines: [
        ...ids.map((itemId) => ({ itemId, quantity: 1 })),
        { query: "M7x7x7", quantity: 1 },
      ],
    });
    expect(result.lines).toHaveLength(100);
    expect(result.lines.slice(0, 99).every((l) => l.name !== null)).toBe(true);
    const ambiguous = result.lines[99];
    expect(ambiguous?.status).toBe("ambiguous");
    expect(ambiguous?.candidates).toHaveLength(3);
    expect(ambiguous?.candidates.every((c) => c.name.startsWith("Twin"))).toBe(
      true,
    );
  });
});

// --- Sizes are hard evidence, words are soft ------------------------------------------

/** Items like the demo data, so the queries below read as a workshop would. */
async function shop() {
  const drawer = await makeLocation(t.db, { name: "Drawer 1", kind: "drawer" });
  const make = async (
    name: string,
    quantity: number,
    extra: { spec?: string; kind?: "part" | "tool"; material?: string } = {},
  ) =>
    createItem(
      t.db,
      {
        kind: extra.kind ?? "part",
        name,
        ...(extra.spec ? { spec: extra.spec } : {}),
        ...(extra.material ? { material: extra.material } : {}),
        placement: { locationId: drawer.id, quantity },
      },
      actor,
    );
  const socket = await make("Socket cap screw", 6, { spec: "M3×23" });
  const button = await make("Button head screw", 0, { spec: "M3×12" });
  const insert3 = await make("Heat-set insert", 132, {
    spec: "M3×5×4",
    material: "Brass",
  });
  const insert2 = await make("Heat-set insert", 20, {
    spec: "M2×3.5×4",
    material: "Brass",
  });
  const nut = await make("Hex nut", 210, { spec: "M3" });
  const magnet = await make("Disc magnet", 38, { spec: "6×3 mm" });
  const bearing = await make("Ball bearing", 6, { spec: "608-2RS" });
  const hex25 = await make("2.5 mm hex driver", 5, { kind: "tool" });
  const hex3 = await make("3 mm hex driver", 5, { kind: "tool" });
  const torx = await make("T10 Torx driver", 5, { kind: "tool" });
  const calipers = await make("Digital calipers 150 mm", 5, { kind: "tool" });
  const washer = await make("Flat washer", 400, { spec: "M3" });
  const machineScrew = await make("Machine screw", 50, { spec: "#6-32×1/2" });
  const hexBolt = await make("Hex bolt", 20, { spec: "1/4-20×1" });
  const rod = await make("Steel rod", 4, { spec: "8×300" });
  return {
    washer,
    machineScrew,
    hexBolt,
    rod,
    socket,
    button,
    insert3,
    insert2,
    nut,
    magnet,
    bearing,
    hex25,
    hex3,
    torx,
    calipers,
  };
}

describe("checkAvailability: a size nobody has is never matched to another size", () => {
  it("answers missing, with the nearest items as candidates that are not matches", async () => {
    const f = await shop();
    const cases: [string, string[]][] = [
      ["M3x8 socket cap screw", [f.socket.id]],
      ["T20 torx driver", [f.torx.id]],
      ["6x2 disc magnet", [f.magnet.id]],
      ["M3x5x6 heat set insert", [f.insert3.id]],
      ["625 bearing", [f.bearing.id]],
      ["M5 hex nut", [f.nut.id]],
      ["300 mm calipers", [f.calipers.id]],
      ["4 mm hex driver", [f.hex25.id, f.hex3.id]],
      ["2 mm hex driver", [f.hex25.id]],
      ["M30 hex nut", [f.nut.id]],
      ["609-2RS bearing", [f.bearing.id]],
    ];
    const result = await checkAvailability(t.db, {
      lines: cases.map(([query]) => ({ query, quantity: 1 })),
    });
    cases.forEach(([query, named], i) => {
      const line = result.lines[i];
      expect(line, query).toMatchObject({
        status: "missing",
        itemId: null,
        name: null,
        have: 0,
        locations: [],
        reorder: null,
      });
      const ids = line?.candidates.map((c) => c.itemId) ?? [];
      expect(ids.length, query).toBeLessThanOrEqual(3);
      for (const id of named) expect(ids, query).toContain(id);
    });
    expect(result.summary).toMatchObject({
      missing: cases.length,
      ok: 0,
      short: 0,
      ambiguous: 0,
    });
    // "2 mm" is not the 2.5 mm driver, which is only a candidate.
    const two = result.lines[8];
    expect(two?.candidates[0]).toMatchObject({
      itemId: f.hex25.id,
      name: "2.5 mm hex driver",
      quantity: 5,
    });
    expect(two?.candidates[0]).toHaveProperty("path");
  });

  it("answers missing, with or without candidates, for sizes no item carries at all", async () => {
    await shop();
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "two 625ZZ bearings", quantity: 2 },
        { query: "M7x33 grub screw", quantity: 4 },
      ],
    });
    expect(result.lines.map((l) => l.status)).toEqual(["missing", "missing"]);
    expect(result.lines.map((l) => l.itemId)).toEqual([null, null]);
    expect(result.summary).toMatchObject({ missing: 2, ok: 0 });
  });

  it("answers ok when the item carries every size the query names", async () => {
    const f = await shop();
    const cases: [string, number, string][] = [
      ["608 bearing", 1, f.bearing.id],
      ["608-2RS bearing", 1, f.bearing.id],
      ["6 x 3 mm disc magnets", 1, f.magnet.id],
      ["M3 heat set inserts", 1, f.insert3.id],
      ["M2 heat-set insert", 1, f.insert2.id],
      ["M3x23 socket cap screw", 1, f.socket.id],
      ["3 mm hex driver", 1, f.hex3.id],
      ["3mm hex driver", 1, f.hex3.id],
      ["2.5 mm hex driver", 1, f.hex25.id],
      ["2.50mm hex driver", 1, f.hex25.id],
      ["150mm calipers", 1, f.calipers.id],
      ["T10 torx", 1, f.torx.id],
      ["10 pcs M3 hex nuts", 10, f.nut.id],
      ["a dozen M3 hex nuts", 12, f.nut.id],
      ["4 off M3 hex nuts", 4, f.nut.id],
      ["8x M3 hex nuts", 8, f.nut.id],
      ["8 M3 hex nuts", 8, f.nut.id],
    ];
    const result = await checkAvailability(t.db, {
      lines: cases.map(([query, quantity]) => ({ query, quantity })),
    });
    cases.forEach(([query, , id], i) => {
      expect(result.lines[i], query).toMatchObject({
        status: "ok",
        itemId: id,
        candidates: [],
      });
    });
  });

  it("answers short for a count in front of or beside the size, not a different size", async () => {
    const f = await shop();
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "eight M3x12 screws", quantity: 8 },
        { query: "8x M3x12 screws", quantity: 8 },
        { query: "8 M3x12 screws", quantity: 8 },
      ],
    });
    for (const line of result.lines) {
      expect(line).toMatchObject({
        status: "short",
        itemId: f.button.id,
        have: 0,
      });
    }
  });

  it("answers ambiguous with the one item of the spec, or with the two that fit", async () => {
    const f = await shop();
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "M3x23 bolt", quantity: 1 },
        { query: "brass inserts", quantity: 1 },
      ],
    });
    expect(result.lines[0]).toMatchObject({
      status: "ambiguous",
      itemId: null,
    });
    expect(result.lines[0]?.candidates.map((c) => c.itemId)).toEqual([
      f.socket.id,
    ]);
    expect(result.lines[1]?.status).toBe("ambiguous");
    expect(result.lines[1]?.candidates.map((c) => c.itemId).sort()).toEqual(
      [f.insert3.id, f.insert2.id].sort(),
    );
  });

  it("does not take an item of the spec that lacks another size the query names", async () => {
    const f = await shop();
    const result = await checkAvailability(t.db, {
      lines: [{ query: "M3x23 socket cap screw 12 mm", quantity: 1 }],
    });
    expect(result.lines[0]).toMatchObject({
      status: "ambiguous",
      itemId: null,
    });
    expect(result.lines[0]?.candidates.map((c) => c.itemId)).toEqual([
      f.socket.id,
    ]);
  });

  it("is a size only as a whole token: M3 is not M30, 2 is not 2.5, 60 is not 608", async () => {
    await shop();
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "M30 hex nut", quantity: 1 },
        { query: "hex driver 2", quantity: 1 },
        { query: "bearing 60", quantity: 1 },
      ],
    });
    expect(result.lines.map((l) => l.status)).toEqual([
      "missing",
      "missing",
      "missing",
    ]);
  });

  it("carries a size by an item's tag or product code, too", async () => {
    const drawer = await makeLocation(t.db, {
      name: "Drawer 1",
      kind: "drawer",
    });
    const gauge = await createItem(
      t.db,
      {
        kind: "part",
        name: "Feeler gauge",
        tags: ["0.1 mm"],
        placement: { locationId: drawer.id, quantity: 2 },
        supplier: {
          url: "https://store.example.com/p/feeler",
          productName: "Feeler gauge - FG200",
        },
      },
      actor,
    );
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "0.10 mm feeler gauge", quantity: 1 },
        { query: "0.2 mm feeler gauge", quantity: 1 },
      ],
    });
    expect(result.lines[0]).toMatchObject({ status: "ok", itemId: gauge.id });
    expect(result.lines[1]?.status).toBe("missing");
  });

  it("never reports ok or short for an item when one number of its spec is changed", async () => {
    await shop();
    const all = await t.db.select().from(items);
    const withSpec = all.filter((item) => item.spec);
    expect(withSpec.length).toBeGreaterThanOrEqual(7);
    const queries: { query: string; itemId: string; n: number }[] = [];
    for (const item of withSpec) {
      const numbers = [...(item.spec ?? "").matchAll(/\d+(?:\.\d+)?/g)];
      numbers.forEach((match, n) => {
        const changed = (item.spec ?? "").replace(
          /\d+(?:\.\d+)?/g,
          (value, offset: number) =>
            offset === match.index ? String(Number(value) + 1) : value,
        );
        const query = `${item.name} ${changed}`;
        queries.push({ query, itemId: item.id, n });
      });
    }
    const result = await checkAvailability(t.db, {
      lines: queries.map(({ query }) => ({ query, quantity: 1 })),
    });
    queries.forEach(({ query, itemId }, i) => {
      const line = result.lines[i];
      const matched =
        line && (line.status === "ok" || line.status === "short")
          ? line.itemId
          : null;
      expect(matched, query).not.toBe(itemId);
    });
    expect(queries.length).toBeGreaterThanOrEqual(15);
  });
});

describe("checkAvailability: itemId is an id or a short code", () => {
  it("resolves a short code, and an id that matches nothing is a missing line", async () => {
    const f = await shop();
    const result = await checkAvailability(t.db, {
      lines: [
        { itemId: f.socket.code ?? "", quantity: 2 },
        { itemId: "ZZZZZZ", quantity: 1 },
        { itemId: "not an id", quantity: 1 },
      ],
    });
    expect(result.lines[0]).toMatchObject({
      status: "ok",
      itemId: f.socket.id,
    });
    expect(result.lines[1]).toMatchObject({ status: "missing", itemId: null });
    expect(result.lines[2]).toMatchObject({ status: "missing", itemId: null });
  });
});

describe("namedSizes", () => {
  it.each([
    ["T20 torx driver", ["t20"]],
    ["625 bearing", ["625"]],
    // R11: a letter suffix is a word, so "625ZZ" is the size 625 and the word ZZ.
    ["two 625ZZ bearings", ["625"]],
    ["608-2RS bearing", ["608", "2rs"]],
    ["609-2RS bearing", ["609", "2rs"]],
    ["M5 hex nut", ["m5"]],
    ["2.5 mm hex driver", ["2.5mm"]],
    ["2.50mm hex driver", ["2.5mm"]],
    ["150mm calipers", ["150mm"]],
    ["4 inch vice", ["4in"]],
    ["8 screws", []],
    ["10 pcs M3 hex nuts", ["m3"]],
    ["8x M3 screws", ["m3"]],
    ["4 off M5 bolts", ["m5"]],
    ["M5 bolts, 2 bags", ["m5"]],
    ["500 M3 nuts", ["m3"]],
    ["hex driver 2", ["2"]],
    ["a dozen M3 hex nuts", ["m3"]],
  ])("%s", (query, sizes) => {
    expect(namedSizes(query)).toEqual(sizes);
  });

  it("leaves the spec token out", () => {
    expect(namedSizes("8 M3x12 screws", "M3x12")).toEqual([]);
    expect(namedSizes("6 x 3 mm disc magnets", "6 x 3 mm")).toEqual([]);
    expect(namedSizes("M3x23 socket cap screw 12 mm", "M3x23")).toEqual([
      "12mm",
    ]);
  });
});

// --- Imperial sizes, kinds of part, counts, units on each dimension -----------------------

type Shop = Awaited<ReturnType<typeof shop>>;
type ShopKey = keyof Shop;

/** [phrasing, status, the item it must resolve to (ok/short), or the items it must offer as candidates]. */
type Phrasing = [
  query: string,
  status: "ok" | "short" | "missing" | "ambiguous",
  item?: ShopKey,
  offered?: ShopKey[],
];

const imperial: Phrasing[] = [
  // Not the "#6-32×1/2" machine screw: another thread, or a part of another size.
  ["#2-32 screw", "missing"],
  ["2-32 screw", "missing"],
  ["#1-32 screw", "missing"],
  ["1/2-32 screw", "missing"],
  ["6-1 screw", "missing"],
  // Not the "1/4-20×1" hex bolt.
  ["#4-20 bolt", "missing"],
  ["4-20 bolt", "missing"],
  ["1-20 bolt", "missing"],
  // The exact specs, written in full.
  ["1/4-20 x 1 hex bolt", "ok", "hexBolt"],
  ["1/4-20x1 bolt", "ok", "hexBolt"],
  ["1/4-20×1 hex bolts", "ok", "hexBolt"],
  ["#6-32 x 1/2 machine screws", "ok", "machineScrew"],
  ["#6-32x1/2 screw", "ok", "machineScrew"],
  // A designation without its length is carried whole and the words fit.
  ["1/4-20 hex bolt", "ok", "hexBolt"],
  ["#6-32 machine screw", "ok", "machineScrew"],
  ["6-32 machine screw", "ok", "machineScrew"],
  // A length the item does not have.
  ["1/4-20 x 2 hex bolt", "missing"],
  ["#6-32 x 3/4 machine screw", "missing"],
];

const kinds: Phrasing[] = [
  ["3 mm drill bit", "ambiguous", undefined, ["hex3"]],
  ["T10 drill bit", "ambiguous", undefined, ["torx"]],
  ["2.5 mm torx driver", "ambiguous", undefined, ["hex25"]],
  ["M 3 hex nut", "ok", "nut"],
  ["M 3 x 12 screws", "short", "button"],
  ["T 10 torx", "ok", "torx"],
  ["2.5 mm allen key", "ambiguous", undefined, ["hex25"]],
  ["3 mm hex driver", "ok", "hex3"],
  ["T10 torx", "ok", "torx"],
];

const counts: Phrasing[] = [
  ["M3 washers x4", "ok", "washer"],
  ["x4 M3 washer", "ok", "washer"],
  ["M3 hex nuts x 12", "ok", "nut"],
  ["M3 heat set insert x 10", "ok", "insert3"],
  ["M3 inserts (10)", "ok", "insert3"],
  ["M3 washers (10 pcs)", "ok", "washer"],
  ["M3 washers × 4", "ok", "washer"],
  ["4 x M3 washers", "ok", "washer"],
  ["4x M3 washers", "ok", "washer"],
  ["M3 washers, 4 off", "ok", "washer"],
  ["M3 washers qty 4", "ok", "washer"],
  ["M3 washers 4 pcs", "ok", "washer"],
  ["M3 washers 4 pieces", "ok", "washer"],
  ["M3 washers 4 ea", "ok", "washer"],
  ["M3 washers 4 each", "ok", "washer"],
  // A thread followed by "x N" is a dimension: the M3x12 button head screw.
  ["M3 x 12 screws", "short", "button"],
  ["M3 x 12 screws x4", "short", "button"],
  ["M3x12 screws (8)", "short", "button"],
  // A dimension, so a size nothing has.
  ["M3 x 4 screws", "missing"],
];

const units: Phrasing[] = [
  ["8mm x 300mm rod", "ok", "rod"],
  ["8 mm x 300 mm rod", "ok", "rod"],
  ["6mm x 3mm disc magnet", "ok", "magnet"],
  ["6mmx3mm magnet", "ok", "magnet"],
  ["6 x 3 mm disc magnets", "ok", "magnet"],
  ["6mm x 4mm disc magnet", "missing"],
];

describe("checkAvailability: phrasings", () => {
  it.each([
    ["imperial thread sizes are one size", imperial],
    ["a part of another kind is never the part with that size", kinds],
    ["a count is not a size", counts],
    ["a unit on each dimension is dropped", units],
  ])("%s", async (_name, table) => {
    const f = await shop();
    const result = await checkAvailability(t.db, {
      lines: table.map(([query]) => ({ query, quantity: 1 })),
    });
    table.forEach(([query, status, item, offered], i) => {
      const line = result.lines[i];
      expect(line?.status, query).toBe(status);
      if (status === "ok" || status === "short") {
        expect(line?.itemId, query).toBe(item ? f[item].id : null);
      } else {
        expect(line?.itemId, query).toBeNull();
      }
      for (const key of offered ?? []) {
        expect(
          line?.candidates.map((c) => c.itemId),
          `${query} offers ${key}`,
        ).toContain(f[key].id);
      }
    });
  });

  it("offers the items that carry the size when no item fits the words", async () => {
    const f = await shop();
    const result = await checkAvailability(t.db, {
      lines: [{ query: "3 mm drill bit", quantity: 1 }],
    });
    const ids = result.lines[0]?.candidates.map((c) => c.itemId) ?? [];
    // The 3 mm hex driver and the 6×3 mm magnet both carry "3 mm".
    expect(ids).toContain(f.hex3.id);
    expect(ids.length).toBeLessThanOrEqual(3);
    expect(result.lines[0]?.reason).toEqual({
      kind: "different_description",
      size: null,
    });
  });

  it("is a different kind of part when any word of the line is not a word of the item", async () => {
    const f = await shop();
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "M3 washers", quantity: 1 },
        { query: "M3 nylon washers", quantity: 1 },
        { query: "M3 hex nut", quantity: 1 },
        { query: "M3 hex lock nut", quantity: 1 },
        { query: "M3x23 socket head cap screw", quantity: 1 },
      ],
    });
    expect(result.lines[0]).toMatchObject({
      status: "ok",
      itemId: f.washer.id,
    });
    // One of the two words ("washer") fits: not all of them.
    expect(result.lines[1]?.status).toBe("ambiguous");
    expect(result.lines[1]?.candidates.map((c) => c.itemId)).toContain(
      f.washer.id,
    );
    expect(result.lines[2]).toMatchObject({ status: "ok", itemId: f.nut.id });
    // Two of three words fit, and "lock" is not a word of the nut: no longer a match.
    expect(result.lines[3]).toMatchObject({
      status: "ambiguous",
      itemId: null,
      reason: { kind: "different_description" },
    });
    expect(result.lines[3]?.candidates.map((c) => c.itemId)).toEqual([
      f.nut.id,
    ]);
    // "head" is not a word of "Socket cap screw", whatever the standard says.
    expect(result.lines[4]).toMatchObject({
      status: "ambiguous",
      itemId: null,
    });
    expect(result.lines[4]?.candidates.map((c) => c.itemId)).toEqual([
      f.socket.id,
    ]);
  });
});

describe("checkAvailability: why a line is ambiguous or missing", () => {
  it("says several matches, a different description, or a size the item does not carry", async () => {
    const f = await shop();
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "brass inserts", quantity: 1 },
        { query: "M3x23 bolt", quantity: 1 },
        { query: "M3x23 socket cap screw T20", quantity: 1 },
        { query: "3 mm drill bit", quantity: 1 },
      ],
    });
    expect(result.lines.map((l) => l.status)).toEqual([
      "ambiguous",
      "ambiguous",
      "ambiguous",
      "ambiguous",
    ]);
    expect(result.lines.map((l) => l.reason)).toEqual([
      { kind: "several_matches", size: null },
      { kind: "different_description", size: null },
      { kind: "size_not_carried", size: "T20" },
      { kind: "different_description", size: null },
    ]);
    expect(result.lines[2]?.candidates.map((c) => c.itemId)).toEqual([
      f.socket.id,
    ]);
  });

  it("says no item has the size, no item fits the words, or the id or code is unknown", async () => {
    await shop();
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "M3x8 socket cap screw", quantity: 1 },
        { query: "T20 torx driver", quantity: 1 },
        { query: "#2-32 screw", quantity: 1 },
        { query: "qqqqzzzz", quantity: 1 },
        { itemId: "ZZZZZZ", quantity: 1 },
        { productCode: "ZZ999", quantity: 1 },
        { query: "x4", quantity: 1 },
      ],
    });
    expect(result.lines.map((l) => l.status)).toEqual(Array(7).fill("missing"));
    expect(result.lines.map((l) => l.reason)).toEqual([
      { kind: "size_not_found", size: "M3×8" },
      { kind: "size_not_found", size: "T20" },
      { kind: "size_not_found", size: "#2-32" },
      { kind: "nothing_matches", size: null },
      { kind: "unknown_item_id", size: null },
      { kind: "unknown_product_code", size: null },
      { kind: "nothing_matches", size: null },
    ]);
    expect(result.lines[4]).toMatchObject({
      requestedItemId: "ZZZZZZ",
      query: null,
      productCode: null,
    });
    expect(result.lines[0]?.requestedItemId).toBeNull();
  });

  it("has no reason on an ok or short line, and only the known kinds", async () => {
    const f = await shop();
    const result = await checkAvailability(t.db, {
      lines: [
        { itemId: f.nut.id, quantity: 1 },
        { itemId: f.button.id, quantity: 1 },
        { query: "qqqqzzzz", quantity: 1 },
      ],
    });
    expect(result.lines[0]?.reason).toBeNull();
    expect(result.lines[1]?.reason).toBeNull();
    expect(REASON_KINDS).toContain(result.lines[2]?.reason?.kind);
  });
});

describe("checkAvailability: every seeded item, with a count", () => {
  it("resolves an item's own name and spec to that item, however the count is written", async () => {
    await shop();
    const all = await t.db.select().from(items);
    expect(all.length).toBeGreaterThanOrEqual(15);
    const cases: { query: string; itemId: string }[] = [];
    for (const item of all) {
      const base = [item.name, item.spec].filter(Boolean).join(" ");
      // A count after a size is a dimension ("M3 x 4"), so the "x N" at the
      // end follows the name, and the count in front of a size follows a word.
      const reversed = [item.spec, item.name].filter(Boolean).join(" ");
      // A name that ends in a size ("Digital calipers 150 mm") has no word for
      // "x 4" to follow: that is the group 150 x 4 mm, not a count.
      const endsInSize = /(?:\d|mm|cm|in|inch|inches)$/i.test(reversed);
      const forms = [
        base,
        ...(endsInSize
          ? []
          : [`${reversed} x4`, `${reversed} x 4`, `${reversed} × 4`]),
        `x4 ${base}`,
        `× 4 ${base}`,
        `${base} (4)`,
        `${base} (4 pcs)`,
        `${base} qty 4`,
        `${base}, 4 off`,
        `${base} 4 pcs`,
        `${base} 4 pieces`,
        `${base} 4 ea`,
        `${base} 4 each`,
        `4 pcs ${base}`,
      ];
      if (!/^\d/.test(base)) forms.push(`4x ${base}`, `4 x ${base}`);
      for (const query of forms) cases.push({ query, itemId: item.id });
    }
    const lines: Awaited<ReturnType<typeof checkAvailability>>["lines"] = [];
    for (let at = 0; at < cases.length; at += MAX_LINES) {
      const chunk = cases.slice(at, at + MAX_LINES);
      const result = await checkAvailability(t.db, {
        lines: chunk.map(({ query }) => ({ query, quantity: 1 })),
      });
      lines.push(...result.lines);
    }
    cases.forEach(({ query, itemId }, i) => {
      const line = lines[i];
      expect(line?.itemId, query).toBe(itemId);
      expect(["ok", "short"], query).toContain(line?.status);
    });
  });
});

// --- Strict words, later dimensions, gauges and materials -----------------------------

type Row = [
  query: string,
  status: "ok" | "ambiguous" | "missing",
  item?: string,
  reason?: string,
];

/** Runs the rows against `made` (name to item) and checks status, item and reason of each. */
async function expectRows(
  made: Record<string, { id: string }>,
  rows: Row[],
): Promise<void> {
  const result = await checkAvailability(t.db, {
    lines: rows.map(([query]) => ({ query, quantity: 1 })),
  });
  rows.forEach(([query, status, item, reason], i) => {
    const line = result.lines[i];
    expect(line?.status, query).toBe(status);
    const id = item ? made[item]?.id : undefined;
    if (status === "ok") {
      expect(line?.itemId, query).toBe(id);
    } else {
      expect(line?.itemId, query).toBeNull();
      if (id) {
        expect(
          line?.candidates.map((c) => c.itemId),
          `${query} offers ${item}`,
        ).toContain(id);
      }
    }
    if (reason) expect(line?.reason?.kind, query).toBe(reason);
  });
}

async function wordShop() {
  const drawer = await makeLocation(t.db, { name: "Drawer 1", kind: "drawer" });
  const made: Record<string, Awaited<ReturnType<typeof createItem>>> = {};
  const make = async (
    key: string,
    name: string,
    extra: {
      spec?: string;
      material?: string;
      kind?: "part" | "tool";
      tags?: string[];
    } = {},
  ) => {
    made[key] = await createItem(
      t.db,
      {
        kind: extra.kind ?? "part",
        name,
        ...(extra.spec ? { spec: extra.spec } : {}),
        ...(extra.material ? { material: extra.material } : {}),
        ...(extra.tags ? { tags: extra.tags } : {}),
        placement: { locationId: drawer.id, quantity: 50 },
      },
      actor,
    );
  };
  await make("cutters", "Flush cutters", { kind: "tool" });
  await make("nut", "Hex nut", { spec: "M3" });
  await make("tapping", "Tapping tool", { kind: "tool" });
  await make("bearing", "Ball bearing", { spec: "608-2RS" });
  await make("knob", "Knurled knob");
  await make("driver", "Screwdriver", { kind: "tool" });
  await make("solder", "Solder");
  await make("nylon", "Nylon spacer", { spec: "M3×6" });
  await make("insert", "Heat-set insert", { spec: "M3×5×4" });
  await make("zzBearing", "Shielded bearing", { spec: "625-ZZ" });
  await make("magnet", "Disc magnet", { spec: "6×3 mm", material: "N52" });
  await make("rod", "Rod", { spec: "8×300 mm" });
  await make("led", "LED", { spec: "5 mm" });
  await make("bolt", "Hex bolt", { spec: "1/4-20×1" });
  await make("screw", "Machine screw", { spec: "#6-32×1/2" });
  await make("button", "Button head screw", { spec: "M3×12" });
  await make("socket", "Socket cap screw", { spec: "M3×23" });
  await make("a2", "Grub screw", { spec: "M5×10", material: "A2" });
  return made;
}

describe("checkAvailability: every describing word is a whole word of the item", () => {
  it("takes whole words only, singular and plural alike, hyphen and space alike", async () => {
    const made = await wordShop();
    await expectRows(made, [
      ["cutter", "ok", "cutters"],
      ["flush cutters", "ok", "cutters"],
      ["M3 nuts", "ok", "nut"],
      ["M3 hex nut", "ok", "nut"],
      ["heatset insert M3", "ok", "insert"],
      ["heat-set insert M3", "ok", "insert"],
      ["heat set insert M3", "ok", "insert"],
      ["heat set inserts M3x5x4", "ok", "insert"],
      ["ball bearing", "ok", "bearing"],
      ["solder", "ok", "solder"],
    ]);
  });

  it("never takes a word from the inside of another: pin, ring, led, screw", async () => {
    const made = await wordShop();
    const queries = ["pin", "ring", "led knob", "screw"];
    const result = await checkAvailability(t.db, {
      lines: queries.map((query) => ({ query, quantity: 1 })),
    });
    // "pin" is not in "Tapping tool", "ring" not in "Ball bearing", "led" not
    // in "Knurled knob", "screw" not in "Screwdriver".
    result.lines.forEach((line, i) => {
      expect(["ok", "short"], queries[i]).not.toContain(line.status);
      expect(line.itemId, queries[i]).toBeNull();
    });
    // "led" is the LED, not "knurled".
    const led = await checkAvailability(t.db, {
      lines: [{ query: "led", quantity: 1 }],
    });
    expect(led.lines[0]).toMatchObject({ status: "ok", itemId: made.led?.id });
  });

  it("does not take a misspelt word either, and offers the item it is a letter off", async () => {
    const made = await wordShop();
    await expectRows(made, [
      ["holder", "ambiguous", "solder", "different_description"],
      ["nyloc spacer M3x6", "ambiguous", "nylon", "different_description"],
      ["M3 hex nutt", "ambiguous", "nut", "different_description"],
      ["M3 hex nuts", "ok", "nut"],
    ]);
  });

  it("counts every word, however short: the T of a T-nut, ZZ, UV, SS", async () => {
    const made = await wordShop();
    await expectRows(made, [
      ["M3 T-nut", "ambiguous", "nut", "different_description"],
      ["M3 T nut", "ambiguous", "nut", "different_description"],
      ["M3 U nut", "ambiguous", "nut", "different_description"],
      ["M3 SS hex nut", "ambiguous", "nut", "different_description"],
      ["5mm UV LED", "ambiguous", "led", "different_description"],
      ["608-ZZ ball bearing", "ambiguous", "bearing", "different_description"],
      // The ZZ of a spec is a word of the item.
      ["625-ZZ shielded bearing", "ok", "zzBearing"],
      ["ZZ shielded bearing 625", "ok", "zzBearing"],
    ]);
  });

  it("leaves the function words and quantities out of the words", async () => {
    const made = await wordShop();
    const neutral = ["a", "an", "of", "x", "in", "to", "or", "by", "on", "at"];
    const rows: Row[] = [
      ...neutral.map((word): Row => [`${word} M3 hex nut`, "ok", "nut"]),
      // "a" and "an" are articles only where they open the line: at its end
      // they may be a type letter ("USB cable type A").
      ...neutral
        .filter((word) => word !== "a" && word !== "an")
        .map((word): Row => [`M3 hex nut ${word}`, "ok", "nut"]),
      ["M3 hex nut a", "ambiguous", "nut", "different_description"],
      ["M3 hex nut an", "ambiguous", "nut", "different_description"],
      ["M3 hex nut pc", "ok", "nut"],
      ["M3 hex nut ea", "ok", "nut"],
      ["No. 6-32 machine screw", "ok", "screw"],
      ["a dozen M3 hex nuts", "ok", "nut"],
    ];
    await expectRows(made, rows);
  });

  it("is ambiguous with the item as a candidate when a word is not in it, whatever the other words say", async () => {
    const made = await wordShop();
    await expectRows(made, [
      [
        "M3x12 countersunk head screw",
        "ambiguous",
        "button",
        "different_description",
      ],
      ["M3x12 pan head screw", "ambiguous", "button", "different_description"],
      ["M3x12 flat head screw", "ambiguous", "button", "different_description"],
      ["M3x12 head screw", "ok", "button"],
      ["M3 flange hex nut", "ambiguous", "nut", "different_description"],
      ["M3 nyloc hex nut", "ambiguous", "nut", "different_description"],
      [
        "6x3 mm ceramic disc magnet",
        "ambiguous",
        "magnet",
        "different_description",
      ],
    ]);
  });

  it("says less than the item: the only M3 nut and the only magnet resolve", async () => {
    const made = await wordShop();
    await expectRows(made, [
      ["M3 nut", "ok", "nut"],
      ["magnet", "ok", "magnet"],
    ]);
  });
});

describe("checkAvailability: a later dimension is not the size of the part", () => {
  it("never resolves a line that hits an item only on a later dimension", async () => {
    const made = await wordShop();
    await expectRows(made, [
      ["3mm magnet", "ambiguous", "magnet", "other_dimension"],
      ["3 mm disc magnet", "ambiguous", "magnet", "other_dimension"],
      ["300mm rod", "ambiguous", "rod", "other_dimension"],
      ["1/2 machine screw", "ambiguous", "screw", "other_dimension"],
      ["1 inch hex bolt", "ambiguous", "bolt", "other_dimension"],
      ["23 mm socket cap screw", "ambiguous", "socket", "other_dimension"],
      ["4 mm heat set insert", "ambiguous", "insert", "other_dimension"],
      ["5 mm heat set insert", "ambiguous", "insert", "other_dimension"],
      // Later dimensions are millimetres in a metric thread group.
      ["12mm button head screw", "ambiguous", "button", "other_dimension"],
      // A later dimension next to a part number does not make the line the part.
      ["3mm N52 magnet", "ambiguous", "magnet", "other_dimension"],
    ]);
    const line = (
      await checkAvailability(t.db, {
        lines: [{ query: "3mm magnet", quantity: 1 }],
      })
    ).lines[0];
    expect(line?.reason).toEqual({ kind: "other_dimension", size: "3mm" });
    const spaced = (
      await checkAvailability(t.db, {
        lines: [{ query: "300 mm rod", quantity: 1 }],
      })
    ).lines[0];
    expect(spaced?.reason).toEqual({ kind: "other_dimension", size: "300 mm" });
  });

  it("resolves a line that names the first dimension alone, or the whole group", async () => {
    const made = await wordShop();
    await expectRows(made, [
      ["6mm magnet", "ok", "magnet"],
      ["8mm rod", "ok", "rod"],
      ["8mm x 300 rod", "ok", "rod"],
      ["5 mm LED", "ok", "led"],
      ["M3x12mm button head screw", "ok", "button"],
      ["12mm M3 button head screw", "ok", "button"],
      ["M3 x 23 mm socket cap screw", "ok", "socket"],
      ["M3 4 mm heat set insert", "ok", "insert"],
      ["6x3 mm magnet", "ok", "magnet"],
      ["6mm x 3mm magnet", "ok", "magnet"],
    ]);
  });

  it("reads a leading bare integer as a count, unless it is a later dimension or a thread pitch of the one item", async () => {
    const made = await wordShop();
    await expectRows(made, [
      ["8 M3 hex nuts", "ok", "nut"],
      ["6 machine screws", "ok", "screw"],
      ["23 socket cap screws", "ambiguous", "socket", "other_dimension"],
      ["32 machine screws", "ambiguous", "screw", "size_not_carried"],
      ["20 hex bolts", "ambiguous", "bolt", "size_not_carried"],
    ]);
    const line = (
      await checkAvailability(t.db, {
        lines: [{ query: "23 socket cap screws", quantity: 23 }],
      })
    ).lines[0];
    expect(line?.reason).toEqual({ kind: "other_dimension", size: "23" });
  });
});

describe("checkAvailability: imperial gauges and materials", () => {
  it("carries #6 only by a designation with that gauge, and 1/4 by 1/4-20", async () => {
    const made = await wordShop();
    await expectRows(made, [
      ["#6 machine screw", "ok", "screw"],
      ["1/4 hex bolt", "ok", "bolt"],
      ['1/4" bolt', "ok", "bolt"],
      ["1/4 inch hex bolt", "ok", "bolt"],
      ["#6 magnet", "ambiguous", "screw", "different_description"],
      ["#6 led", "ambiguous", "screw", "different_description"],
      // 6 and 32 are not read one by one.
      ["6-1 screw", "missing"],
      ["32 machine screw", "ambiguous", "screw"],
    ]);
  });

  it("reads sizes from the material as well", async () => {
    const made = await wordShop();
    await expectRows(made, [
      ["N52 magnet", "ok", "magnet"],
      ["A2 grub screw", "ok", "a2"],
      ["A4 grub screw", "missing"],
    ]);
  });
});

describe("checkAvailability: a size the best item lacks comes first", () => {
  it("offers the item with every word and the first size before items with the sizes and other words", async () => {
    const made = await wordShop();
    const result = await checkAvailability(t.db, {
      lines: [{ query: "M3 hex nut, need 12", quantity: 1 }],
    });
    const line = result.lines[0];
    expect(line?.status).toBe("ambiguous");
    // The M3 hex nut fits every word and carries M3 but not 12; the M3×12
    // button head screw carries both under another description.
    expect(line?.candidates.map((c) => c.itemId)).toEqual([
      made.nut?.id,
      made.button?.id,
    ]);
    expect(line?.reason).toEqual({ kind: "size_not_carried", size: "12" });
  });
});

describe("prepareQuery", () => {
  it.each([
    ["M3 washers x4", "M3 washers"],
    ["x4 M3 washer", "M3 washer"],
    ["M3 hex nuts x 12", "M3 hex nuts"],
    ["M3 inserts (10)", "M3 inserts"],
    ["M3 inserts (10 pcs)", "M3 inserts"],
    ["4 x M3 washers", "M3 washers"],
    ["4x M3 washers", "M3 washers"],
    ["M3 washers, 4 off", "M3 washers,"],
    ["M3 washers qty 4", "M3 washers"],
    ["M3 washers 4 ea", "M3 washers"],
    // A dimension, not a count.
    ["M3 x 4", "M3 x 4"],
    ["M3 x 12 screws", "M3 x 12 screws"],
    ["6 x 3 mm disc magnets", "6 x 3 mm disc magnets"],
    ["M3x4 x 5", "M3x4 x 5"],
    ["rod x 300 mm", "rod x 300 mm"],
    // A prefix that stands alone joins its number.
    ["M 3 hex nut", "M3 hex nut"],
    ["T 10 torx", "T10 torx"],
    ["hex driver 2", "hex driver 2"],
    // A unit on an inner dimension is dropped.
    ["8mm x 300mm rod", "8 x 300mm rod"],
    ["6mmx3mm magnet", "6x3mm magnet"],
    // "No. 6" is the gauge "#6"; a pack or a bag of N is a count.
    ["No. 6 washer", "#6 washer"],
    ["no.6 washer", "#6 washer"],
    ["no lock nut", "no lock nut"],
    ["M3 hex nuts, pack of 10", "M3 hex nuts,"],
    ["bag of 50 M3 hex nuts", "M3 hex nuts"],
    ["set of 4 6x3 magnets", "6x3 magnets"],
    // A x N after a number with a unit or an inch mark is a dimension (R7):
    // the group, with the unit after it.
    ["8mm x 3 o-ring", "8 x 3 mm o-ring"],
    ["8 mm x 3 o-ring", "8 x 3 mm o-ring"],
    ["8 MM x 3 o-ring", "8 x 3 mm o-ring"],
    ["6mm x3 magnet", "6 x 3 mm magnet"],
    ["6 mm × 3 magnet", "6 x 3 mm magnet"],
    ["8mm. x 3 o-ring", "8 x 3 mm o-ring"],
    ["8mm x 3 x 2 magnet", "8 x 3 x 2 mm magnet"],
    ["8in x 3", "8 x 3 in"],
    ["8 inch x 3", "8 x 3 in"],
    ["8-inch x 3 bolt", "8 x 3 in bolt"],
    ['1/4" x 2 bolt', "1/4 x 2 in bolt"],
    ["1/4 in x 2 bolt", "1/4 x 2 in bolt"],
    ["1/4 inch x 2 bolt", "1/4 x 2 in bolt"],
    ["2.5mm x 50 drill bit", "2.5 x 50 mm drill bit"],
    // The next dimension has a unit of its own: only the same unit is dropped.
    ["8mm x 300mm rod", "8 x 300mm rod"],
    ["8mm x 3in o-ring", "8mm x 3in o-ring"],
    ["8in x 3mm o-ring", "8in x 3mm o-ring"],
    // A word after N stays a word, and a x N after a number is not a pcs count.
    ["8mm x 3 pcs o-ring", "8 x 3 mm pcs o-ring"],
    ["6 x 4 pcs magnet", "6 x 4 pcs magnet"],
    // A count after a word, or opening the line, stays a count.
    ["M3 washers × 4", "M3 washers"],
    ["8mm rod x 3", "8mm rod"],
    ["8 mm rod x 3", "8 mm rod"],
    ["608-2RS x 2", "608-2RS"],
    ["M3 x 12 screws x4", "M3 x 12 screws"],
    ["x 4 M3 washer", "M3 washer"],
    // A number before a unit is a size, not the count of a pack or a quantity.
    ["pack of 4 mm washers", "pack of 4 mm washers"],
    ["qty 4 mm washer", "qty 4 mm washer"],
    ["pack of 4 x 6 mm magnets", "pack of 4 x 6 mm magnets"],
    // The marks are the plain ones (R8).
    ["1/4” x 2 bolt", "1/4 x 2 in bolt"],
    ["1/4-20 x 1” bolt", '1/4-20 x 1" bolt'],
    ["1/4-20 x 1'' bolt", '1/4-20 x 1" bolt'],
    ["1/4-20 x 1’’ bolt", '1/4-20 x 1" bolt'],
    ["1/4-20 x 1″ bolt", '1/4-20 x 1" bolt'],
    ["6x3” magnet", '6x3" magnet'],
    ["M3×12", "M3x12"],
    ["M3*12", "M3x12"],
    ["M3X12", "M3x12"],
    ["M3 × 12 × 4", "M3 x 12 x 4"],
    ["Bob’s M3 nut", "Bob's M3 nut"],
    // A decimal without its leading zero is still a decimal.
    [".5 mm shim", "0.5 mm shim"],
    ["shim .5", "shim 0.5"],
    ["6 x .5 shim", "6 x 0.5 shim"],
    ["M3 x .5 nut", "M3 x 0.5 nut"],
    ["0.5 mm shim", "0.5 mm shim"],
    // A number word joined to a word is a size ("2-pin"), not the count "two".
    ["two-pin JST connector", "2pin JST connector"],
    ["JST connector two-pin", "JST connector 2pin"],
    ["two JST connectors", "two JST connectors"],
  ])("%s", (query, prepared) => {
    expect(prepareQuery(query)).toBe(prepared);
  });
});

describe("namedSizes: counts, fractions and thread designations", () => {
  it.each([
    ["M3 washers x4", ["m3"]],
    ["x4 M3 washer", ["m3"]],
    ["M3 inserts (10)", ["m3"]],
    ["4 x M3 washers", ["m3"]],
    ["M3 washers, 4 off", ["m3"]],
    ["M 3 hex nut", ["m3"]],
    ["1/4-20 hex bolt", ["1/4-20"]],
    ["1/4-20 x 1 hex bolt", ["1/4-20x1"]],
    ["#6-32 x 1/2 machine screws", ["6-32x1/2"]],
    ["#6-32 screw", ["6-32"]],
    ["6-32 screw", ["6-32"]],
    ["4-20 bolt", ["4-20"]],
    ["6-1 screw", ["6", "1"]],
    ["1/2 washer", ["1/2"]],
    ["1/2 inch washer", ["1/2in"]],
    ["608-2RS bearing", ["608", "2rs"]],
    // A gauge is not a bare number; a product code keeps its digits.
    ["#6 x 3 magnet", ["#6", "3"]],
    ["No. 6 washer", ["#6"]],
    ["AB12 insert", ["ab12"]],
    ["AB012 insert", ["ab012"]],
    ["1/4 x 1 bolt", ["1/4", "1"]],
    ["1/4-20 x 1 mm bolt", ["1/4-20x1mm"]],
    ["M3 hex nuts, pack of 10", ["m3"]],
  ])("%s", (query, sizes) => {
    expect(namedSizes(query)).toEqual(sizes);
  });
});

// --- A number after a unit is a dimension; a number after a word is a count ------------------

async function unitShop() {
  const drawer = await makeLocation(t.db, { name: "Drawer 2", kind: "drawer" });
  const made: Record<string, Awaited<ReturnType<typeof createItem>>> = {};
  const make = async (
    key: string,
    name: string,
    extra: { spec?: string; material?: string } = {},
  ) => {
    made[key] = await createItem(
      t.db,
      {
        kind: "part",
        name,
        ...(extra.spec ? { spec: extra.spec } : {}),
        ...(extra.material ? { material: extra.material } : {}),
        placement: { locationId: drawer.id, quantity: 50 },
      },
      actor,
    );
  };
  await make("oring", "O-ring", { spec: "8×2 mm", material: "Nitrile" });
  await make("magnet", "Disc magnet", { spec: "6×3 mm", material: "N52" });
  await make("block", "Block magnet", { spec: "10×2 mm", material: "N35" });
  await make("dowel", "Dowel pin", { spec: "3×8 mm", material: "Steel" });
  await make("rod", "Rod", { spec: "8×300 mm", material: "Steel" });
  await make("bolt", "Hex bolt", { spec: "1/4-20×1" });
  await make("drill", "Drill bit", { spec: "2.5 mm" });
  await make("belt", "GT2 belt", { spec: "6 mm" });
  await make("washer", "Washer", { spec: "M3", material: "Steel" });
  await make("bearing", "Ball bearing", { spec: "608-2RS" });
  await make("screw", "Button head screw", { spec: "M3×12" });
  return made;
}

describe("checkAvailability: a x N after a number with a unit is a dimension (R7)", () => {
  it("never resolves a line whose second number the item lacks: it is a size the item must carry", async () => {
    await unitShop();
    const lines = [
      "8mm x 3 o-ring",
      "8 mm x 3 o-ring",
      "6mm x 2 magnet",
      "6 mm x 2 magnet",
      "6 mm × 4 magnet",
      "10mm x 5 magnet",
      "10 mm x 5 disc magnet",
      "3mm x 12 dowel pin",
      "3 mm x 20 dowel pin",
      '1/4" x 2 bolt',
      "1/4 in x 2 hex bolt",
      "1/4 inch x 3 bolt",
      "2.5mm x 50 drill bit",
      "6mm x 10 belt",
      // The unit in upper case, with a full stop, with a hyphen, in inches.
      "8MM x 3 o-ring",
      "8 mm. x 3 o-ring",
      "8mm x3 o-ring",
      "8mm×3 o-ring",
      "8-inch x 3 o-ring",
      "8in x 3 o-ring",
      "8 inch x 3 o-ring",
      "8 in x 3 o-ring",
      "1/4 in x 2 bolt",
      "1/4-inch x 2 bolt",
      // Three dimensions, a mixed unit, a count word after N.
      "8mm x 3 x 2 o-ring",
      "8mm x 3in o-ring",
      "8mm x 3 pcs o-ring",
      "6 x 4 pcs magnet",
      // The written-out forms were right before and stay so.
      "6mm x 2mm magnet",
      "6 x 2 magnet",
    ];
    const result = await checkAvailability(t.db, {
      lines: lines.map((query) => ({ query, quantity: 1 })),
    });
    lines.forEach((query, i) => {
      const line = result.lines[i];
      expect(["ok", "short"], query).not.toContain(line?.status);
      expect(line?.itemId, query).toBeNull();
    });
  });

  it("reads the group as the plain group does: 6mm x 3 is 6 x 3 mm", async () => {
    const made = await unitShop();
    await expectRows(made, [
      ["6 mm x 3 magnet", "ok", "magnet"],
      ["6mm x 3 magnet", "ok", "magnet"],
      ["6mm x3 magnet", "ok", "magnet"],
      ["6 mm × 3 magnet", "ok", "magnet"],
      ["6MM x 3 magnet", "ok", "magnet"],
      ["6 mm. x 3 magnet", "ok", "magnet"],
      ["6 x 3 mm magnet", "ok", "magnet"],
      ["8mm x 300 rod", "ok", "rod"],
      ["8 x 300 mm rod", "ok", "rod"],
      ["8mm x 2 o-ring", "ok", "oring"],
      ["10 mm x 2 block magnet", "ok", "block"],
      ["3mm x 8 dowel pin", "ok", "dowel"],
      ["1/4 in x 1 hex bolt", "ok", "bolt"],
      ['1/4" x 1 bolt', "ok", "bolt"],
      ["1/4 inch x 1 bolt", "ok", "bolt"],
    ]);
  });

  it("a count after a word, or at the front, stays a count", async () => {
    const made = await unitShop();
    await expectRows(made, [
      ["M3 washers x 4", "ok", "washer"],
      ["M3 washers × 4", "ok", "washer"],
      ["x4 M3 washer", "ok", "washer"],
      ["x 4 M3 washer", "ok", "washer"],
      ["M3 washer x4", "ok", "washer"],
      ["608-2RS x 2", "ok", "bearing"],
      ["ball bearing 608-2RS x 2", "ok", "bearing"],
      ["8mm rod x 3", "ok", "rod"],
      ["8 mm rod × 3", "ok", "rod"],
      ["6 x 3 mm magnet x 4", "ok", "magnet"],
      ["6mm x 3 magnet x 4", "ok", "magnet"],
      ["4x M3 washer", "ok", "washer"],
      ["4 x M3 washer", "ok", "washer"],
    ]);
  });

  it("the second number must be carried: it is the size_not_found of the group", async () => {
    await unitShop();
    const line = (
      await checkAvailability(t.db, {
        lines: [{ query: "8mm x 3 o-ring", quantity: 1 }],
      })
    ).lines[0];
    expect(line?.status).toBe("missing");
    expect(line?.reason).toEqual({ kind: "size_not_found", size: "8×3 mm" });
  });

  it("a number before a unit is a size, not the count of a pack or a quantity", async () => {
    const made = await unitShop();
    await expectRows(made, [
      ["pack of 4 mm washers", "missing"],
      ["qty 4 mm drill bit", "missing"],
      ["bag of 6 mm belt", "ok", "belt"],
    ]);
  });
});

describe("checkAvailability: typographic marks are the plain ones (R8)", () => {
  it("the curly double quote, the double prime and two apostrophes are the inch mark", async () => {
    const made = await unitShop();
    await expectRows(made, [
      // The length of the 1/4-20×1 bolt written with every mark.
      ['1/4-20 x 1" bolt', "ok", "bolt"],
      ["1/4-20 x 1” bolt", "ok", "bolt"],
      ["1/4-20 x 1″ bolt", "ok", "bolt"],
      ["1/4-20 x 1'' bolt", "ok", "bolt"],
      ["1/4-20 x 1’’ bolt", "ok", "bolt"],
      // Another length is not the bolt, whichever mark.
      ['1/4-20 x 2" bolt', "missing"],
      ["1/4-20 x 2” bolt", "missing"],
      ["1/4” x 2 bolt", "missing"],
      ["1/4″ x 2 bolt", "missing"],
      // Inches are not millimetres.
      ['6x3" magnet', "missing"],
      ["6x3” magnet", "missing"],
      ["6x3″ magnet", "missing"],
      ["6x3'' magnet", "missing"],
    ]);
  });

  it("x, X, × and * between numbers are one sign", async () => {
    const made = await unitShop();
    expect(made.screw).toBeDefined();
    const lines = ["M3×12 screw", "M3*12 screw", "M3X12 screw", "M3x12 screw"];
    const first = await checkAvailability(t.db, {
      lines: lines.map((query) => ({ query, quantity: 1 })),
    });
    const [a, ...rest] = first.lines;
    expect(a).toMatchObject({ status: "ok", itemId: made.screw?.id });
    for (const line of rest) {
      expect(line.status).toBe(a?.status);
      expect(line.itemId).toBe(a?.itemId ?? null);
      expect(line.reason).toEqual(a?.reason);
    }
    await expectRows(made, [
      ["6×3 mm magnet", "ok", "magnet"],
      ["6*3 mm magnet", "ok", "magnet"],
      ["6X3 mm magnet", "ok", "magnet"],
      ["6 X 3 mm magnet", "ok", "magnet"],
    ]);
  });
});

// --- The second reviewer's wrong answers ---------------------------------------------------

async function reviewShop() {
  const drawer = await makeLocation(t.db, { name: "Drawer 5", kind: "drawer" });
  const made: Record<string, Awaited<ReturnType<typeof createItem>>> = {};
  const make = async (
    key: string,
    name: string,
    extra: { spec?: string; material?: string; tool?: boolean } = {},
  ) => {
    made[key] = await createItem(
      t.db,
      {
        kind: extra.tool ? "tool" : "part",
        name,
        ...(extra.spec ? { spec: extra.spec } : {}),
        ...(extra.material ? { material: extra.material } : {}),
        placement: { locationId: drawer.id, quantity: 50 },
      },
      actor,
    );
  };
  await make("drill", "Drill bit", { spec: "2.5 mm" });
  await make("drill8", "Drill bit", { spec: "8 mm" });
  await make("magnet", "Disc magnet", { spec: "6×3 mm", material: "N52" });
  await make("led", "LED", { spec: "5 mm" });
  await make("hinge", "Butt hinge", { spec: "2 in" });
  await make("cable", "USB cable", { spec: "6 ft" });
  await make("shim", "Shim", { spec: "5 mm", material: "Steel" });
  await make("rod", "Rod", { spec: "8×300 mm", material: "Steel" });
  await make("bracket", "Shelf bracket", { spec: "6×8 in" });
  await make("cap", "Electrolytic capacitor", { spec: "100 uF" });
  await make("relay", "Relay", { spec: "12 V" });
  await make("fuse", "Fuse", { spec: "5 A" });
  await make("belt", "Y-axis belt", { material: "Rubber" });
  await make("usbc", "USB C cable");
  await make("jst", "JST connector 3-pin");
  await make("battery", "AA battery");
  await make("toolbox", "Tool box");
  await make("spacer6", "Brass spacer", { spec: "M4×6" });
  await make("spacer8", "Brass spacer", { spec: "M4×8" });
  await make("wing", "Wing nut M4");
  await make("knurled", "Knurled thumb nut", { spec: "M4" });
  await make("woodscrew", "Wood screw", { spec: "#8×1" });
  return made;
}

/** Each line is neither ok nor short, and names no item. */
async function expectUnresolved(lines: string[]) {
  const result = await checkAvailability(t.db, {
    lines: lines.map((query) => ({ query, quantity: 1 })),
  });
  lines.forEach((query, i) => {
    const line = result.lines[i];
    expect(["ok", "short"], query).not.toContain(line?.status);
    expect(line?.itemId, query).toBeNull();
  });
}

describe("checkAvailability: the second reviewer's wrong answers", () => {
  it("an inch mark after a lone number is inches, never millimetres", async () => {
    const made = await reviewShop();
    await expectUnresolved([
      '2.5" drill bit',
      '6" disc magnet',
      '5" LED',
      "8” rod",
      "8'' rod",
      "8’’ rod",
      "8″ rod",
      'drill bit 2.5"',
      'LED 5"',
      "drill bit 2.5''",
      "2.5 in drill bit",
      "2.5 inch drill bit",
    ]);
    await expectRows(made, [
      ['2" hinge', "ok", "hinge"],
      ["2” hinge", "ok", "hinge"],
      ["2 in hinge", "ok", "hinge"],
      ["2 inch hinge", "ok", "hinge"],
      ["2.5 mm drill bit", "ok", "drill"],
    ]);
  });

  it("a mark for feet is feet, never millimetres", async () => {
    const made = await reviewShop();
    await expectUnresolved([
      "6' disc magnet",
      "6’ disc magnet",
      "6′ disc magnet",
      "drill bit 2.5'",
      "3 ft USB cable",
    ]);
    await expectRows(made, [
      ["6' USB cable", "ok", "cable"],
      ["6 ft USB cable", "ok", "cable"],
      ["6 feet USB cable", "ok", "cable"],
    ]);
  });

  it("a decimal without its leading zero is still a decimal", async () => {
    const made = await reviewShop();
    await expectUnresolved([
      ".5 mm shim",
      "shim .5mm",
      "shim .5 mm",
      "steel shim .5",
      "6 x .5 shim",
      "drill bit .8mm",
      ".8mm drill bit",
      "drill bit .8",
    ]);
    await expectRows(made, [
      ["0.5 mm shim", "missing"],
      ["5 mm shim", "ok", "shim"],
    ]);
  });

  it("a unit in upper case is a unit: 6x3 IN is not 6x3 mm", async () => {
    const made = await reviewShop();
    await expectUnresolved([
      "6x3 INCH magnet",
      "6x3 In magnet",
      "6x3IN magnet",
      "6X3 IN disc magnet",
      "6x3 Inches magnet",
      "6 x 3 CM magnet",
      "8x300 CM rod",
      "8 x 300 M rod",
    ]);
    await expectRows(made, [
      ["6x3 MM magnet", "ok", "magnet"],
      ["8 x 300 MM rod", "ok", "rod"],
    ]);
  });

  it("a spec without a unit is in millimetres: 6x8 is not the 6×8 in bracket", async () => {
    const made = await reviewShop();
    await expectUnresolved([
      "6x8 shelf bracket",
      "6 x 8 bracket",
      "6×8 shelf bracket",
    ]);
    await expectRows(made, [
      ["6x8 in shelf bracket", "ok", "bracket"],
      ['6x8" shelf bracket', "ok", "bracket"],
    ]);
  });

  it("a number in front of a unit the check does not convert is a size, not a count", async () => {
    const made = await reviewShop();
    await expectUnresolved([
      "10 uF capacitor",
      "47 uF electrolytic capacitor",
      "5 V relay",
      "24 V relay",
      "3 A fuse",
      "10 A fuse",
      // "two-pin" is the size 2pin, not the count two.
      "two-pin JST connector",
      "JST connector two-pin",
    ]);
    await expectRows(made, [
      ["100 uF capacitor", "ok", "cap"],
      ["12 V relay", "ok", "relay"],
      ["5 A fuse", "ok", "fuse"],
      ["8 fuses", "ok", "fuse"],
    ]);
  });

  it("x, a, pack, bag and the number words describe the part where they are not function words", async () => {
    const made = await reviewShop();
    await expectRows(made, [
      ["X-axis belt", "ambiguous", "belt", "different_description"],
      ["X axis belt", "ambiguous", "belt"],
      ["USB A cable", "ambiguous", "usbc"],
      ["USB-A to C cable", "ambiguous", "usbc"],
      ["battery pack", "ambiguous", "battery"],
      ["AA battery pack", "ambiguous", "battery"],
      ["tool bag", "ambiguous", "toolbox"],
      // An "a" that ends the line is a word too: it may be a type letter.
      ["USB C cable, a", "ambiguous", "usbc"],
      // Function words: a count or a quantity, still ignored.
      ["Y-axis belt", "ok", "belt"],
      ["a USB C cable", "ok", "usbc"],
      ["two tool boxes", "ok", "toolbox"],
      ["a pack of AA batteries", "ok", "battery"],
      ["AA battery, 2 packs", "ok", "battery"],
      ["AA batteries x 4", "ok", "battery"],
    ]);
  });

  it("several items that all carry the size fit equally: the spec that equals the line does not win", async () => {
    const made = await reviewShop();
    await expectRows(made, [
      ["M4", "ambiguous", "knurled", "several_matches"],
      ["M4 knurled thumb nut", "ok", "knurled"],
      ["M4 wing nut", "ok", "wing"],
    ]);
    expect(made.spacer6).toBeDefined();
  });

  it("a gauge is not a bare number on the item side either", async () => {
    const made = await reviewShop();
    await expectUnresolved(["wood screw 8", "wood screw 1"]);
    await expectRows(made, [
      ["#8 wood screw", "ok", "woodscrew"],
      ["#8 x 1 wood screw", "ok", "woodscrew"],
    ]);
  });
});

describe("checkAvailability: items whose spec is typed in other forms", () => {
  async function formsShop() {
    const drawer = await makeLocation(t.db, {
      name: "Drawer 6",
      kind: "drawer",
    });
    const made: Record<string, Awaited<ReturnType<typeof createItem>>> = {};
    const make = async (key: string, name: string, spec: string) => {
      made[key] = await createItem(
        t.db,
        {
          kind: "part",
          name,
          spec,
          placement: { locationId: drawer.id, quantity: 50 },
        },
        actor,
      );
    };
    await make("magnet", "Disc magnet", "Ø6×3 mm");
    await make("rod", "Rod", "8mm x 300");
    await make("dowel", "Dowel", "6 mm dia × 30 mm");
    await make("tube", "Tube", "8 mm OD x 6 mm ID");
    await make("dowelrod", "Dowel rod", "1/4×36 in");
    await make("pipe", "Pipe", '1/2" x 12"');
    return made;
  }

  it("a later dimension never resolves, the first dimension does", async () => {
    const made = await formsShop();
    await expectUnresolved([
      "3mm magnet",
      "300 rod",
      "rod 300",
      "30mm dowel",
      "dowel 30 mm",
      "6mm tube",
      "4 in dowel rod",
      "dowel rod 36",
      "pipe 2",
      "copper pipe 2",
      "pipe 12",
    ]);
    await expectRows(made, [
      ["6mm magnet", "ok", "magnet"],
      ["8mm rod", "ok", "rod"],
      ["6mm dowel", "ok", "dowel"],
      ["8mm tube", "ok", "tube"],
      ["1/4 in dowel rod", "ok", "dowelrod"],
      ['1/2" pipe', "ok", "pipe"],
    ]);
  });
});

// --- Everyday lines (R9 to R13) ---------------------------------------------------------

type Everyday = Record<string, Awaited<ReturnType<typeof createItem>>>;

/** Parts a maker types the way an owner types them: sizes glued or spaced, a suffix on a bearing, a unit that is also a word. */
async function everydayShop(): Promise<Everyday> {
  const drawer = await makeLocation(t.db, { name: "Drawer 7", kind: "drawer" });
  const made: Everyday = {};
  const make = async (
    key: string,
    name: string,
    extra: { spec?: string; material?: string } = {},
  ) => {
    made[key] = await createItem(
      t.db,
      {
        kind: "part",
        name,
        ...(extra.spec ? { spec: extra.spec } : {}),
        ...(extra.material ? { material: extra.material } : {}),
        placement: { locationId: drawer.id, quantity: 100 },
      },
      actor,
    );
  };
  await make("fan4010", "Fan 4010", { spec: "24 V" });
  await make("blower5015", "Blower fan 5015", { spec: "24V" });
  await make("ext2020", "Aluminium extrusion 2020", { spec: "500 mm" });
  await make("ext2040", "Aluminium extrusion 2040", { spec: "400 mm" });
  await make("b608", "Ball bearing 608ZZ", { spec: "8×22×7 mm" });
  await make("b625", "Ball bearing 625ZZ", { spec: "5×16×5 mm" });
  await make("b608rs", "Ball bearing 608-2RS", { spec: "8×22×7 mm" });
  await make("mr105", "Ball bearing MR105ZZ", { spec: "5×10×4 mm" });
  await make("mgn12", "Linear rail MGN12H", { spec: "300 mm" });
  await make("mgn9", "Linear rail", { spec: "MGN9×250" });
  await make("carriage", "Carriage MGN12H");
  await make("servo", "Servo MG996R");
  await make("res10k", "Resistor", { spec: "10 k" });
  await make("cap", "Electrolytic capacitor", { spec: "100 uF" });
  await make("battery", "Battery 18650", { spec: "3.7 V" });
  await make("relay", "Relay", { spec: "5 V 12 A" });
  await make("heater", "Heater cartridge", { spec: "24 V 40 W" });
  await make("elbow", "Elbow", { spec: "90 °" });
  await make("wire", "Hookup wire", { spec: "22 AWG" });
  await make("hinge", "Butt hinge", { spec: "2 in" });
  await make("usbc", "USB C cable", { spec: "2 m" });
  await make("usb6", "USB cable", { spec: "6 ft" });
  await make("ribbonmm", "Ribbon cable", { spec: "6×2" });
  await make("ribbonft", "Ribbon cable", { spec: "6×2 ft" });
  await make("bracket", "Bracket", { spec: "6×8 in" });
  await make("clamp", "C clamp", { spec: "4 in" });
  await make("thermo", "J-type thermocouple");
  await make("magnet", "Disc magnet", { spec: "6×3 mm", material: "N52" });
  await make("rod", "Rod", { spec: "8×300 mm" });
  await make("board", "Pine board", { spec: '2×4"' });
  await make("bolt", "Hex bolt", { spec: "1/4-20×1" });
  await make("washer", "Washer", { spec: "M3", material: "Steel" });
  await make("screw12", "Socket cap screw", { spec: "M3×12" });
  await make("standoff", "Standoff", { spec: "M3×10", material: "Brass" });
  await make("gauge8", "Machine screw", { spec: "#8-32×1/2" });
  return made;
}

describe("checkAvailability: a number that opens the line (R9)", () => {
  it("reads an opening integer over 99 as a size unless a lettered size, a group or a designation follows", () => {
    // A size: the item must carry it.
    expect(namedSizes("4010 fan 24V")).toEqual(["4010", "24v"]);
    expect(namedSizes("2020 extrusion 400mm")).toEqual(["2020", "400mm"]);
    expect(namedSizes("1206 resistor 10 k")).toEqual(["1206", "10k"]);
    expect(namedSizes("200 heat inserts M3")).toEqual(["200", "m3"]);
    // A count: a lettered size, a group, a gauge or a designation follows.
    expect(namedSizes("100 M3 washers")).toEqual(["m3"]);
    expect(namedSizes("200 M3x12 screws", "M3x12")).toEqual([]);
    expect(namedSizes("150 6x3 magnets", "6x3")).toEqual([]);
    expect(namedSizes("300 T10 bits")).toEqual(["t10"]);
    expect(namedSizes("500 #8 screws")).toEqual(["#8"]);
    expect(namedSizes("200 1/4-20 bolts")).toEqual(["1/4-20"]);
    expect(namedSizes("1000 GT2 belts")).toEqual(["gt2"]);
    // At most 99 stays a count, as before.
    expect(namedSizes("12 heat inserts M3")).toEqual(["m3"]);
  });

  it("never gives an item the opening integer of another part", async () => {
    const made = await everydayShop();
    await expectUnresolved([
      "4020 fan 24V",
      "3030 extrusion 500 mm",
      "2020 extrusion 400mm",
      "2060 extrusion 400 mm",
      "686 bearing 5x16x5",
      "628 bearing 8x22x7",
      "1206 resistor 10 k",
      "14500 battery 3.7 V",
      "200 heat inserts M3",
    ]);
    await expectRows(made, [
      ["4010 fan 24V", "ok", "fan4010"],
      ["4010 fan 24 V", "ok", "fan4010"],
      ["24V 4010 fan", "ok", "fan4010"],
      ["5015 blower fan 24 V", "ok", "blower5015"],
      ["2020 extrusion 500mm", "ok", "ext2020"],
      ["2040 extrusion 400 mm", "ok", "ext2040"],
      ["100 M3 washers", "ok", "washer"],
      ["200 M3x12 screws", "ok", "screw12"],
      ["150 6x3 magnets", "ok", "magnet"],
      ["500 #8 screws", "ok", "gauge8"],
      ["12 M3 washers", "ok", "washer"],
    ]);
  });
});

describe("checkAvailability: a unit belongs to its number (R10)", () => {
  it("reads a number and its unit as one size, glued or spaced", () => {
    expect(namedSizes("12V relay")).toEqual(["12v"]);
    expect(namedSizes("12 V relay")).toEqual(["12v"]);
    expect(namedSizes("12-V relay")).toEqual(["12v"]);
    expect(namedSizes("100uF capacitor")).toEqual(["100uf"]);
    expect(namedSizes("100 µF capacitor")).toEqual(["100uf"]);
    expect(namedSizes("100 μF capacitor")).toEqual(["100uf"]);
    expect(namedSizes("10k resistor")).toEqual(["10k"]);
    expect(namedSizes("100 ohms resistor")).toEqual(["100ohm"]);
    expect(namedSizes("100Ω resistor")).toEqual(["100ohm"]);
    expect(namedSizes("90deg elbow")).toEqual(["90deg"]);
    expect(namedSizes("90 ° elbow")).toEqual(["90deg"]);
    expect(namedSizes("90 degrees elbow")).toEqual(["90deg"]);
    expect(namedSizes("22AWG wire")).toEqual(["22awg"]);
    expect(namedSizes("5 lbs weight")).toEqual(["5lb"]);
    expect(namedSizes("500mA fuse")).toEqual(["500ma"]);
    expect(namedSizes("6 feet cable")).toEqual(["6ft"]);
  });

  it("matches the number with its unit, never the number alone and never the unit alone", async () => {
    const made = await everydayShop();
    await expectUnresolved([
      "12 V relay",
      "12V relay",
      "relay 12",
      "relay 5",
      "40 V heater cartridge",
      "24 W heater cartridge",
      "47 uF capacitor",
      "100 V capacitor",
      "100 resistor",
      "22 ga hookup wire",
      "45 deg elbow",
    ]);
    await expectRows(made, [
      ["5 V relay", "ok", "relay"],
      ["5V relay", "ok", "relay"],
      ["12 A relay", "ok", "relay"],
      ["24V 40W heater cartridge", "ok", "heater"],
      ["40 W heater cartridge", "ok", "heater"],
      ["100uF capacitor", "ok", "cap"],
      ["100 µF capacitor", "ok", "cap"],
      ["10k resistor", "ok", "res10k"],
      ["10 k resistor", "ok", "res10k"],
      ["90deg elbow", "ok", "elbow"],
      ["90° elbow", "ok", "elbow"],
      ["22 AWG hookup wire", "ok", "wire"],
      ["22AWG hookup wire", "ok", "wire"],
      ["18650 battery 3.7V", "ok", "battery"],
    ]);
  });

  it("offers the item when the line has its number in another unit", async () => {
    const made = await everydayShop();
    await expectRows(made, [
      ["relay 12", "missing", "relay", "size_not_found"],
      ["relay 5", "ambiguous", "relay", "size_not_carried"],
      ["hinge 2", "missing", "hinge"],
      ["bracket 6", "ambiguous", "bracket", "size_not_carried"],
      // The ribbon cable carries a bare 2, so the line is ambiguous, with the 2 m cable offered.
      ["USB C cable 2", "ambiguous", "usbc", "size_not_carried"],
      ["clamp 4", "missing", "clamp"],
    ]);
  });

  it("a bare number is millimetres or no unit: a size in another unit is not carried bare", async () => {
    const made = await everydayShop();
    await expectUnresolved([
      "hinge 2",
      "USB C cable 2",
      "clamp 4",
      "bracket 6",
      "bracket 8",
      "USB cable 6",
    ]);
    await expectRows(made, [
      ['2" hinge', "ok", "hinge"],
      ["2 in hinge", "ok", "hinge"],
      ["USB C cable 2 m", "ok", "usbc"],
      ["2m USB C cable", "ok", "usbc"],
      ["4 in C clamp", "ok", "clamp"],
      ["6 in bracket", "ok", "bracket"],
      ["6x8 in bracket", "ok", "bracket"],
      // Millimetres and no unit keep the bare number: nothing changes there.
      ["6mm magnet", "ok", "magnet"],
      ["8mm rod", "ok", "rod"],
      ["magnet 6", "ok", "magnet"],
    ]);
  });

  it("a unit that does not follow a number stays an ordinary word", async () => {
    const made = await everydayShop();
    await expectUnresolved([
      "USB A cable",
      "G clamp",
      "K-type thermocouple",
      "V belt",
      "L bracket",
      // The V and the W of "5 V" and "40 W" are no words of the item.
      "V relay",
      "W heater cartridge",
    ]);
    await expectRows(made, [
      ["C clamp", "ok", "clamp"],
      ["J-type thermocouple", "ok", "thermo"],
      ["USB C cable", "ok", "usbc"],
    ]);
  });

  it("does not change imperial designations", async () => {
    const made = await everydayShop();
    await expectRows(made, [
      ["1/4 bolt", "ok", "bolt"],
      ["1/4 x 1 bolt", "ok", "bolt"],
      ["#8 x 1/2 machine screw", "ok", "gauge8"],
    ]);
  });
});

describe("checkAvailability: a letter suffix is a word (R11)", () => {
  it("is the number and the suffix as a describing word, in a line and in an item alike", () => {
    expect(prepareQuery("608ZZ bearing")).toBe("608-ZZ bearing");
    expect(prepareQuery("608-ZZ bearing")).toBe("608-ZZ bearing");
    expect(prepareQuery("608 ZZ bearing")).toBe("608 ZZ bearing");
    expect(prepareQuery("MR105ZZ bearing")).toBe("MR105-ZZ bearing");
    expect(prepareQuery("MGN12H carriage")).toBe("MGN12-H carriage");
    expect(prepareQuery("6202ZZ")).toBe("6202-ZZ");
    expect(prepareQuery("MG996R servo")).toBe("MG996-R servo");
    expect(prepareQuery("WS2812B strip")).toBe("WS2812-B strip");
    expect(prepareQuery("GT2 pulley 20T")).toBe("GT2 pulley 20-T");
    // Left whole: letters between digits, a decimal, a unit, a count word,
    // a designation, a product code.
    for (const whole of [
      "2N2222A transistor",
      "4k7 resistor",
      "17HS4401 motor",
      "7K2Q9X",
      "2.5mm drill",
      "12V relay",
      "100uF capacitor",
      "6-32UNC screw",
      "AB012 insert",
      "LM8UU bearing",
      "SG90 servo",
    ]) {
      expect(prepareQuery(whole), whole).toBe(whole);
    }
    // A count word or an x is no suffix: the count is removed as before.
    for (const count of ["100pcs nuts", "4off nuts", "100x nuts", "4ea nuts"]) {
      expect(prepareQuery(count), count).toBe("nuts");
    }
    expect(namedSizes("608ZZ bearing")).toEqual(["608"]);
    expect(namedSizes("20T pulley")).toEqual(["20"]);
  });

  it("resolves the commonest bearing line and the lines that say less than the item", async () => {
    const made = await everydayShop();
    await expectRows(made, [
      ["625 bearing", "ok", "b625"],
      ["625ZZ bearing", "ok", "b625"],
      ["625-ZZ bearing", "ok", "b625"],
      ["625 ZZ bearing", "ok", "b625"],
      ["MR105 bearing", "ok", "mr105"],
      ["MR105ZZ bearing", "ok", "mr105"],
      ["MGN12 carriage", "ok", "carriage"],
      ["MGN12H carriage", "ok", "carriage"],
      ["MG996 servo", "ok", "servo"],
      ["MG996R servo", "ok", "servo"],
      // Two bearings carry 608: the line is not sure.
      ["608 bearing", "ambiguous", "b608", "several_matches"],
      ["608ZZ bearing", "ok", "b608"],
      ["608-ZZ bearing", "ok", "b608"],
      ["608 ZZ bearing", "ok", "b608"],
      ["608-2RS bearing", "ok", "b608rs"],
    ]);
    await expectUnresolved([
      "608RS bearing",
      "625-2RS bearing",
      "625RS bearing",
      "MGN12C carriage",
      "MG995 servo",
      "MG90S servo",
      "MR105RS bearing",
    ]);
  });

  it("matches a whole-line label code as it stands, before a suffix can be split off it", async () => {
    const made = await everydayShop();
    // A code of the shape letters, digits, letters ("AB12CD") is still one token,
    // and a query that is nothing but the code names the item (R23).
    await t.db
      .update(publicCodes)
      .set({ code: "AB12CD" })
      .where(eq(publicCodes.itemId, made.servo?.id ?? ""));
    const result = await checkAvailability(t.db, {
      lines: [{ query: "AB12CD", quantity: 1 }],
    });
    expect(result.lines[0]).toMatchObject({
      status: "ok",
      itemId: made.servo?.id,
      reason: null,
    });
  });
});

describe("checkAvailability: a label code is read only from a query that is nothing but a code (R23)", () => {
  it("does not read words that normalise to a code as that code", async () => {
    const made = await everydayShop();
    // "LED 5mm" with the spaces dropped and L read as 1 is the code 1ED5MM.
    await t.db
      .update(publicCodes)
      .set({ code: "1ED5MM" })
      .where(eq(publicCodes.itemId, made.servo?.id ?? ""));
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "LED 5mm", quantity: 1 },
        { query: "1ed-5mm", quantity: 1 },
      ],
    });
    expect(result.lines[0]?.itemId).not.toBe(made.servo?.id);
    expect(result.lines[1]).toMatchObject({
      status: "ok",
      itemId: made.servo?.id,
    });
  });
});

describe("checkAvailability: a number glued to a word of four letters or more", () => {
  const rows: ShopRow[] = [
    { key: "em3", name: "End mill 8 mm 3flute" },
    { key: "em2", name: "End mill 4 mm 2 flute" },
    { key: "sock", name: "Socket 10 mm 6point" },
  ];

  it("reads 3flute as 3 flute, in the item as in the line", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["3 flute end mill", "ok", "em3"],
      ["8mm 3 flute end mill", "ok", "em3"],
      ["3flute end mill", "ok", "em3"],
      ["2 flute end mill", "ok", "em2"],
      ["10mm 6 point socket", "ok", "sock"],
    ]);
    await expectUnresolved(["4mm 3 flute end mill", "12 point socket"]);
  });

  it("leaves a number and a unit whole", () => {
    expect(prepareQuery("5inch pipe")).toBe("5inch pipe");
    expect(prepareQuery("12volts fan")).toBe("12volts fan");
    expect(prepareQuery("3flute end mill")).toBe("3-flute end mill");
  });
});

describe("checkAvailability: a designation of up to four letters starts a group (R12)", () => {
  it("makes the later dimension of MGN9×250 millimetres", async () => {
    const made = await everydayShop();
    await expectRows(made, [
      ["linear rail 250", "ambiguous", "mgn9", "other_dimension"],
      ["250mm linear rail", "ambiguous", "mgn9", "other_dimension"],
      ["linear rail 250 mm", "ambiguous", "mgn9", "other_dimension"],
      ["MGN9 linear rail", "ok", "mgn9"],
      ["MGN9 linear rail 250", "ok", "mgn9"],
      ["MGN9x250 linear rail", "ok", "mgn9"],
      ["MGN9 × 250 linear rail", "ok", "mgn9"],
      ["linear rail 300", "ok", "mgn12"],
    ]);
    await expectUnresolved([
      "MGN9 linear rail 300",
      "MGN7 linear rail 250",
      "MGN9x300 linear rail",
    ]);
  });
});

describe("checkAvailability: feet are a length unit everywhere (R13)", () => {
  it("reads a foot mark or ft in a group, as a group of its own", async () => {
    expect(prepareQuery("6 ft x 2 USB cable")).toBe("6 x 2 ft USB cable");
    expect(prepareQuery("6' x 2 USB cable")).toBe("6 x 2 ft USB cable");
    expect(prepareQuery("6 feet x 2 USB cable")).toBe("6 x 2 ft USB cable");
    // A count after a word is still a count.
    expect(prepareQuery("USB cable x 2")).toBe("USB cable");
    const made = await everydayShop();
    await expectUnresolved(["6 ft x 2 USB cable", "6' x 2 USB cable"]);
    await expectRows(made, [
      ["USB cable 6 ft", "ok", "usb6"],
      ["USB cable 6'", "ok", "usb6"],
      ["6 ft USB cable", "ok", "usb6"],
      ["USB cable 6 foot", "ok", "usb6"],
      // The group in feet is the foot item, never the millimetre one.
      ["6 ft x 2 ribbon cable", "ok", "ribbonft"],
      ["6' x 2 ribbon cable", "ok", "ribbonft"],
      ["6' x 2' ribbon cable", "ok", "ribbonft"],
      ["6ft x 2ft ribbon cable", "ok", "ribbonft"],
      ["6x2 ribbon cable", "ok", "ribbonmm"],
    ]);
  });

  it("reads ft on the length of an imperial designation, as mm already is", async () => {
    const made = await everydayShop();
    await expectUnresolved([
      "1/4-20 x 1 ft hex bolt",
      "1/4-20 x 1' hex bolt",
      "1/4-20 x 25 mm hex bolt",
    ]);
    await expectRows(made, [
      ["1/4-20 x 1 hex bolt", "ok", "bolt"],
      ["1/4-20 x 1 in hex bolt", "ok", "bolt"],
    ]);
  });
});

describe("checkAvailability: a x N after a group with its unit (R7 amendment) and off (R1 amendment)", () => {
  it("is one more dimension of the group", async () => {
    expect(prepareQuery("6x3mm x 3 magnet")).toBe("6x3 x 3 mm magnet");
    expect(prepareQuery("8x300 mm x 8 rod")).toBe("8x300 x 8 mm rod");
    expect(prepareQuery('pine board 2x4" x 2')).toBe("pine board 2x4 x 2 in");
    // After a word it is still a count.
    expect(prepareQuery("6x3mm magnet x 3")).toBe("6x3mm magnet");
    const made = await everydayShop();
    await expectUnresolved([
      "6x3mm x 3 magnet",
      "6x3 mm x 3 magnet",
      "8x300 mm x 8 rod",
      'pine board 2x4" x 2',
    ]);
    await expectRows(made, [
      ["6x3mm magnet", "ok", "magnet"],
      ["6x3mm magnet x 3", "ok", "magnet"],
      ["8x300 mm rod", "ok", "rod"],
      ['pine board 2x4"', "ok", "board"],
    ]);
  });

  it("makes off a count word only straight after a number", async () => {
    const made = await everydayShop();
    await expectRows(made, [
      ["M3 stand-off", "ok", "standoff"],
      ["M3 stand off", "ok", "standoff"],
      ["M3 standoff", "ok", "standoff"],
      ["M3 standoff, 4 off", "ok", "standoff"],
      ["4 off M3 washer", "ok", "washer"],
      ["M3 washer 4 off", "ok", "washer"],
    ]);
    await expectUnresolved(["M3 off washer"]);
  });
});

describe("checkAvailability: the size of a group with a fraction is reported whole (E5)", () => {
  it("gives 1/4×2 in, as 8mm x 3 gives 8×3 mm", async () => {
    await everydayShop();
    const lines = [
      "1/4 in x 2 hex bolt",
      '1/4" x 2 bolt',
      "1/4 inch x 2 bolt",
      "8mm x 3 o-ring",
      "8in x 3 o-ring",
    ];
    const result = await checkAvailability(t.db, {
      lines: lines.map((query) => ({ query, quantity: 1 })),
    });
    expect(result.lines.map((l) => l.reason?.size)).toEqual([
      "1/4×2 in",
      "1/4×2 in",
      "1/4×2 in",
      "8×3 mm",
      "8×3 in",
    ]);
  });
});

async function reviewerShopFour() {
  const drawer = await makeLocation(t.db, { name: "Drawer 9", kind: "drawer" });
  const made: Record<string, Awaited<ReturnType<typeof createItem>>> = {};
  const make = async (key: string, name: string, spec?: string) => {
    made[key] = await createItem(
      t.db,
      {
        kind: "part",
        name,
        ...(spec ? { spec } : {}),
        placement: { locationId: drawer.id, quantity: 100 },
      },
      actor,
    );
  };
  await make("ext2040", "Aluminium extrusion 2040 V-slot", "1000mm");
  await make("vgroove", "V-groove bearing 625ZZ");
  await make("bracket", "Corner bracket 2020 L-shape");
  await make("holder", "Fuse holder 5x20 mm in-line");
  await make("jstxh3", "JST XH connector 3-pin", "2.54mm");
  await make("jstph2", "JST PH connector 2 pin", "2.0 mm");
  await make("relay2", "Relay module 2 channel", "5V");
  await make("term", "Terminal block 3 way");
  await make("hub", "USB hub 7 port");
  await make("pulley", "GT2 pulley 20 tooth", "5 mm bore");
  await make("fan12", "Cooling fan 12 VDC");
  await make("tnut", "T-nut M5 for 2020");
  await make("wood", "Wood screw", "#8 x 1-1/4");
  await make("fan3010", "Fan 30mm", "12 V 0.2 A 30x30x10");
  await make("pcb", "Prototype PCB 7x9 cm");
  return made;
}

describe("checkAvailability: the fourth reviewer's everyday lines", () => {
  it("reads a unit letter that opens a hyphenated word as that word, not as a unit", async () => {
    const made = await reviewerShopFour();
    await expectRows(made, [
      ["2040 extrusion", "ok", "ext2040"],
      ["2040 V-slot", "ok", "ext2040"],
      ["aluminium extrusion 2040", "ok", "ext2040"],
      ["625 V-groove bearing", "ok", "vgroove"],
      ["corner bracket 2020", "ok", "bracket"],
      ["5x20 in-line fuse holder", "ok", "holder"],
    ]);
    await expectUnresolved(["2020 V-slot", "624 V-groove bearing"]);
  });

  it("reads a number before pin, way, channel, port or tooth as a size, not a count", async () => {
    const made = await reviewerShopFour();
    await expectRows(made, [
      ["2 channel relay module", "ok", "relay2"],
      ["3 way terminal block", "ok", "term"],
      ["7 port USB hub", "ok", "hub"],
      ["20 tooth GT2 pulley", "ok", "pulley"],
      ["2 pin JST PH connector", "ok", "jstph2"],
      ["3 pin JST XH connector", "ok", "jstxh3"],
    ]);
    await expectUnresolved([
      "2 pin JST XH connector",
      "4 pin JST XH connector",
      "3 pin JST PH connector",
      "1 channel relay module",
      "4 channel relay module",
      "2 way terminal block",
      "4 port USB hub",
      "16 tooth GT2 pulley",
    ]);
  });

  it("reads VDC, volt, amp and watt as units, so a count is never taken for one", async () => {
    const made = await reviewerShopFour();
    await expectRows(made, [
      ["12V cooling fan", "ok", "fan12"],
      ["12 volt cooling fan", "ok", "fan12"],
    ]);
    await expectUnresolved([
      "24 VDC cooling fan",
      "24 volt cooling fan",
      "5 VDC fan",
    ]);
  });

  it("takes an opening integer over 999 for an extrusion profile, not a count, unless it is a round hundred", async () => {
    const made = await reviewerShopFour();
    await expectRows(made, [
      ["2020 M5 T-nut", "ok", "tnut"],
      ["1000 M5 T-nuts", "ok", "tnut"],
      ["200 M5 T-nuts", "ok", "tnut"],
    ]);
    await expectUnresolved(["3030 M5 T-nut", "4040 M5 T-nut", "1515 M5 T-nut"]);
  });

  it("reads a mixed-number length as one size", async () => {
    const made = await reviewerShopFour();
    await expectRows(made, [
      ["#8 x 1-1/4 wood screw", "ok", "wood"],
      ["#8 wood screw", "ok", "wood"],
    ]);
    await expectUnresolved([
      "#8 x 1 wood screw",
      "#8 x 1/4 wood screw",
      "1/4 wood screw",
      "#8 x 1-1/2 wood screw",
    ]);
  });

  it("finds a group written in the name or in a longer spec", async () => {
    const made = await reviewerShopFour();
    await expectRows(made, [
      ["30x30x10 fan", "ok", "fan3010"],
      ["12V fan 30x30x10", "ok", "fan3010"],
      ["7x9 cm prototype PCB", "ok", "pcb"],
      ["fuse holder 5x20mm", "ok", "holder"],
    ]);
    await expectUnresolved([
      "40x40x10 fan",
      "30x30x10 in fan",
      "prototype PCB 7x9",
      "prototype PCB 7x9 mm",
    ]);
  });

  it("does not join the PH of a JST connector to its pin count", async () => {
    const made = await reviewerShopFour();
    await expectRows(made, [
      ["JST PH 2 pin", "ok", "jstph2"],
      ["JST PH 2.0 2-pin connector", "ok", "jstph2"],
    ]);
    await expectUnresolved(["JST PH 3 pin"]);
  });
});

// --- Measure words, names, ranges, mixed units, fractions (R14 to R23) --------------------

type ShopRow = {
  key: string;
  name: string;
  spec?: string;
  material?: string;
  tags?: string[];
  /** A supplier product code, written at the end of the product name. */
  code?: string;
};

/** Items by key, each with 100 on hand in one drawer. */
async function buildShop(rows: ShopRow[]): Promise<Everyday> {
  const drawer = await makeLocation(t.db, {
    name: "Drawer 11",
    kind: "drawer",
  });
  const made: Everyday = {};
  for (const row of rows) {
    made[row.key] = await createItem(
      t.db,
      {
        kind: "part",
        name: row.name,
        ...(row.spec ? { spec: row.spec } : {}),
        ...(row.material ? { material: row.material } : {}),
        ...(row.tags ? { tags: row.tags } : {}),
        placement: { locationId: drawer.id, quantity: 100 },
        ...(row.code
          ? {
              supplier: {
                url: `https://store.example.com/p/${row.key}`,
                productName: `${row.name} - ${row.code}`,
              },
            }
          : {}),
      },
      actor,
    );
  }
  return made;
}

describe("checkAvailability: more units for a number (R10)", () => {
  const rows: ShopRow[] = [
    { key: "disc80", name: "Sanding disc 125 mm 80 grit" },
    { key: "epoxy30", name: "Epoxy 30 min", spec: "25 ml" },
    { key: "paint5", name: "Masonry paint 5 litre" },
    { key: "sd64", name: "SD card 64 GB" },
    { key: "usb32", name: "USB stick", spec: "32GB" },
    { key: "blade18", name: "Hacksaw blade 18 tpi", spec: "300 mm" },
    { key: "bucket", name: "Bucket 5 gallon" },
    { key: "rx", name: "Receiver 2.4 GHz" },
    { key: "timer", name: "Timer relay", spec: "2 hr" },
    { key: "drive", name: "Flash drive", spec: "512 MB" },
  ];

  it("keeps a unit and its number together, and every spelling of one unit is one", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["80 grit sanding disc", "ok", "disc80"],
      ["80grit sanding disc", "ok", "disc80"],
      ["80-grit sanding disc", "ok", "disc80"],
      ["sanding disc 80 grit", "ok", "disc80"],
      ["30 min epoxy", "ok", "epoxy30"],
      ["30 minute epoxy", "ok", "epoxy30"],
      ["30 minutes epoxy", "ok", "epoxy30"],
      ["30min epoxy", "ok", "epoxy30"],
      ["5 litre masonry paint", "ok", "paint5"],
      ["5 L masonry paint", "ok", "paint5"],
      ["5 liters masonry paint", "ok", "paint5"],
      ["masonry paint 5l", "ok", "paint5"],
      ["64 GB SD card", "ok", "sd64"],
      ["SD card 64GB", "ok", "sd64"],
      ["32 GB USB stick", "ok", "usb32"],
      ["18 tpi hacksaw blade", "ok", "blade18"],
      ["hacksaw blade 18tpi", "ok", "blade18"],
      ["5 gallon bucket", "ok", "bucket"],
      ["5 gallons bucket", "ok", "bucket"],
      ["2.4GHz receiver", "ok", "rx"],
      ["2.4 GHz receiver", "ok", "rx"],
      ["2 hrs timer relay", "ok", "timer"],
      ["2 hours timer relay", "ok", "timer"],
      ["512MB flash drive", "ok", "drive"],
    ]);
    await expectUnresolved([
      "60 grit sanding disc",
      "5 min epoxy",
      "90 minute epoxy",
      "10 litre masonry paint",
      "16 GB SD card",
      "32GB SD card",
      "24 tpi hacksaw blade",
      "2 gallon bucket",
      "5.8GHz receiver",
      "1 hr timer relay",
      "1 GB flash drive",
    ]);
  });

  it("does not split a unit off a number, and reads a unit that follows no number as a word", () => {
    expect(namedSizes("64GB SD card")).toEqual(["64gb"]);
    expect(namedSizes("18tpi blade")).toEqual(["18tpi"]);
    expect(namedSizes("10hrs timer")).toEqual(["10hr"]);
    expect(namedSizes("5 gallons bucket")).toEqual(["5gal"]);
    expect(namedSizes("80-grit disc")).toEqual(["80grit"]);
    expect(namedSizes("10 litres paint")).toEqual(["10l"]);
    expect(namedSizes("30 minutes epoxy")).toEqual(["30min"]);
    // No number in front: an ordinary word, so no size.
    expect(namedSizes("grit paper")).toEqual([]);
    expect(namedSizes("min switch")).toEqual([]);
    expect(namedSizes("hour glass")).toEqual([]);
  });

  it("does not take a number in front of a new unit for a count", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [["3 sanding discs", "ok", "disc80"]]);
    // 16 is a size ("16 GB"), not "16 SD cards".
    const result = await checkAvailability(t.db, {
      lines: [{ query: "16 GB SD card", quantity: 1 }],
    });
    expect(result.lines[0]?.reason?.kind).toBe("size_not_found");
  });
});

describe("checkAvailability: a count in front of a word (R14)", () => {
  const rows: ShopRow[] = [
    { key: "socket6", name: "Socket 10 mm 6 point" },
    { key: "end2", name: "End mill 6 mm 2 flute" },
    { key: "end4", name: "End mill 6 mm 4 flute" },
    { key: "chuck3", name: "3 jaw chuck", spec: "80 mm" },
    { key: "pot10", name: "Potentiometer 10 turn", spec: "10k" },
    { key: "oil2", name: "2 stroke oil", spec: "1 L" },
    { key: "adc16", name: "ADC module 16 bit" },
    { key: "nema", name: "NEMA 17 stepper motor" },
    { key: "sdc", name: "Class 10 SD card" },
    { key: "pg7", name: "PG 7 cable gland" },
    { key: "spring", name: "Ender 3 bed springs" },
    { key: "dolly", name: "4 wheel dolly" },
    { key: "bearing", name: "608 ball bearing" },
  ];

  it("rules out an item whose number belongs to the word in front of which the line puts its count", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["12 point socket", "ambiguous", "socket6", "size_not_carried"],
      ["12 point socket 10mm", "ambiguous", "socket6", "size_not_carried"],
      ["4 jaw chuck", "ambiguous", "chuck3", "size_not_carried"],
      ["25 turn potentiometer", "ambiguous", "pot10", "size_not_carried"],
      ["4 stroke oil", "ambiguous", "oil2", "size_not_carried"],
      ["12 bit ADC module", "ambiguous", "adc16", "size_not_carried"],
      ["2 wheel dolly", "ambiguous", "dolly", "size_not_carried"],
      ["2 wheel dollies", "ambiguous", "dolly", "size_not_carried"],
      ["twelve point socket", "ambiguous", "socket6", "size_not_carried"],
    ]);
  });

  it("says which number and word it read, as the line wrote them, with the items as candidates", async () => {
    const made = await buildShop(rows);
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "12 point socket", quantity: 1 },
        { query: "Two wheel dolly", quantity: 1 },
        { query: "25 turn potentiometer", quantity: 1 },
      ],
    });
    expect(result.lines[0]).toMatchObject({
      status: "ambiguous",
      reason: { kind: "size_not_carried", size: "12 point" },
    });
    expect(result.lines[0]?.candidates.map((c) => c.itemId)).toEqual([
      made.socket6?.id,
    ]);
    expect(result.lines[1]?.reason).toEqual({
      kind: "size_not_carried",
      size: "Two wheel",
    });
    expect(result.lines[2]?.reason?.size).toBe("25 turn");
  });

  it("keeps the item when the number is the line's, the line names it elsewhere, or the word is the last one", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["6 point socket", "ok", "socket6"],
      ["6 point socket 10mm", "ok", "socket6"],
      ["3 jaw chuck", "ok", "chuck3"],
      ["10 turn potentiometer", "ok", "pot10"],
      ["2 stroke oil", "ok", "oil2"],
      ["two stroke oil", "ok", "oil2"],
      ["16 bit ADC module", "ok", "adc16"],
      ["4 wheel dolly", "ok", "dolly"],
      // The word is the last describing word: the number counts those things.
      ["1 dolly", "ok", "dolly"],
      ["4 bearings", "ok", "bearing"],
      ["2 bearings", "ok", "bearing"],
      // The line names the item's number as a size elsewhere.
      ["4 ball bearings 608", "ok", "bearing"],
    ]);
  });

  it("keeps the item when its number follows a word the line does not use, or is 100 or more and opens the name", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["2 stepper motors", "ok", "nema"],
      ["NEMA 17 stepper motor", "ok", "nema"],
      ["2 SD cards", "ok", "sdc"],
      ["5 cable glands", "ok", "pg7"],
      ["4 bed springs", "ok", "spring"],
      ["4 ball bearings", "ok", "bearing"],
    ]);
    await expectUnresolved(["NEMA 23 stepper motor", "PG 9 cable gland"]);
  });

  it("states its limits: a number of 100 or more that opens the name, and a word the line does not use in front of the number", async () => {
    const made = await buildShop([
      { key: "torch", name: "300 lumen torch" },
      { key: "hss", name: "End mill HSS 4 flute coated" },
    ]);
    await expectRows(made, [
      ["50 lumen torch", "ok", "torch"],
      ["2 flute end mills", "ok", "hss"],
    ]);
  });

  it("resolves to the one item that stays when others are ruled out", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["4 flute end mill", "ok", "end4"],
      ["2 flute end mill", "ok", "end2"],
      ["4 flute end mill 6mm", "ok", "end4"],
      ["four flute end mill", "ok", "end4"],
    ]);
    // Neither has 3 flutes.
    await expectRows(made, [
      ["3 flute end mill", "ambiguous", "end2", "size_not_carried"],
    ]);
  });

  it("applies on the spec-token path and on the product-code path", async () => {
    const made = await buildShop([
      { key: "endspec", name: "End mill 2 flute", spec: "M6×30" },
      { key: "endcode", name: "End mill 2 flute", spec: "6 mm", code: "AB123" },
    ]);
    await expectRows(made, [
      ["4 flute end mill M6x30", "ambiguous", "endspec", "size_not_carried"],
      ["2 flute end mill M6x30", "ok", "endspec"],
      ["4 flute end mill AB123", "ambiguous", "endcode", "size_not_carried"],
      ["2 flute end mill AB123", "ok", "endcode"],
    ]);
  });

  it("reads the count of a line, never a size, when it opens the line before a word", () => {
    expect(namedSizes("12 point socket")).toEqual([]);
    expect(namedSizes("12 point socket 10mm")).toEqual(["10mm"]);
  });
});

describe("checkAvailability: a group whose dimensions carry different units (R15)", () => {
  const rows: ShopRow[] = [
    { key: "duct", name: "Duct tape", spec: "50 mm × 25 m" },
    { key: "elec", name: "Electrical tape", spec: "19 mm×20 m" },
    { key: "kapton", name: "Kapton tape 10 mm x 33 m" },
    { key: "foam", name: "Foam tape", spec: "6 mm×2 m" },
  ];

  it("writes each dimension with its own unit, with the sign spaced", () => {
    expect(prepareQuery("duct tape 50mm×25m")).toBe("duct tape 50mm x 25m");
    expect(prepareQuery("duct tape 19 mm×20 m")).toBe("duct tape 19mm x 20m");
    expect(prepareQuery("10 mm x 33 m kapton")).toBe("10mm x 33m kapton");
    // One unit throughout is still the group of the unit.
    expect(prepareQuery("6mmx3mm magnet")).toBe("6x3mm magnet");
    expect(namedSizes("duct tape 50mm x 25m")).toEqual(["50mm", "25m"]);
  });

  it("finds the tape by its first dimension, by the whole group, and by the second dimension with its unit", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["50mm duct tape", "ok", "duct"],
      ["duct tape 50 mm", "ok", "duct"],
      ["duct tape 50mm x 25m", "ok", "duct"],
      ["duct tape 50 mm × 25 m", "ok", "duct"],
      ["duct tape 50mm×25m", "ok", "duct"],
      ["duct tape 25 m", "ok", "duct"],
      ["19mm electrical tape", "ok", "elec"],
      ["electrical tape 19mm x 20m", "ok", "elec"],
      ["10mm x 33m kapton tape", "ok", "kapton"],
      ["kapton tape 10mm", "ok", "kapton"],
      ["6 mm×2 m foam tape", "ok", "foam"],
      // Known limit: the two dimensions are looked up one by one, in either order.
      ["duct tape 25m x 50mm", "ok", "duct"],
    ]);
  });

  it("never resolves to a tape of another size", async () => {
    const made = await buildShop(rows);
    await expectUnresolved([
      "48mm duct tape",
      "duct tape 50mm x 50m",
      "duct tape 50mm x 25",
      "duct tape 25",
      "electrical tape 19mm x 33m",
      "kapton tape 20mm",
      "kapton tape 33",
      "foam tape 6mm x 3m",
    ]);
    expect(made.duct).toBeDefined();
  });
});

describe("checkAvailability: a range with a unit is one size (R16)", () => {
  const rows: ShopRow[] = [
    { key: "hose", name: "Hose clamp", spec: "12-22 mm" },
    { key: "chuck", name: "Drill chuck", spec: "1.5-13 mm" },
    { key: "motor", name: "DC motor", spec: "6-12 V" },
    { key: "psu", name: "Power supply", spec: "100-240 V" },
    { key: "bearing", name: "Bearing 608 - 8 mm bore" },
    { key: "screw", name: "Machine screw", spec: "#10-24" },
    { key: "bolt", name: "Hex bolt", spec: "1/4-20×1 in" },
  ];

  it("reads the range as one size in a line, in either order of words", () => {
    expect(namedSizes("hose clamp 12-22 mm")).toEqual(["12-22mm"]);
    expect(namedSizes("12-22mm hose clamp")).toEqual(["12-22mm"]);
    expect(namedSizes("hose clamp 12 - 22 mm")).toEqual(["12-22mm"]);
    expect(namedSizes("hose clamp 12–22 mm")).toEqual(["12-22mm"]);
    expect(namedSizes("drill chuck 1.5-13mm")).toEqual(["1.5-13mm"]);
    expect(namedSizes("DC motor 6-12 V")).toEqual(["6-12v"]);
    expect(namedSizes("6-12V DC motor")).toEqual(["6-12v"]);
    expect(namedSizes("psu 100-240 V")).toEqual(["100-240v"]);
    // Not ascending: no range.
    expect(namedSizes("bearing 608 - 8 mm bore")).toEqual(["608", "8mm"]);
  });

  it("finds the item by its range, and by each end with the unit", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["hose clamp 12-22 mm", "ok", "hose"],
      ["12-22mm hose clamp", "ok", "hose"],
      ["hose clamp 12 – 22mm", "ok", "hose"],
      ["drill chuck 1.5-13mm", "ok", "chuck"],
      ["13mm drill chuck", "ok", "chuck"],
      ["DC motor 6-12 V", "ok", "motor"],
      ["6-12V DC motor", "ok", "motor"],
      ["12V DC motor", "ok", "motor"],
      ["6 V DC motor", "ok", "motor"],
      ["power supply 100-240 V", "ok", "psu"],
      ["100-240V power supply", "ok", "psu"],
      // An imperial designation is unchanged.
      ["#10-24 machine screw", "ok", "screw"],
      ["10-24 machine screw", "ok", "screw"],
      ["1/4-20 x 1 in hex bolt", "ok", "bolt"],
      ["608 bearing", "ok", "bearing"],
    ]);
  });

  it("never resolves to an item whose range is another one, though an end is the same", async () => {
    const made = await buildShop(rows);
    await expectUnresolved([
      "hose clamp 16-27 mm",
      "hose clamp 8-12 mm",
      "hose clamp 12-24 mm",
      "DC motor 12-24V",
      "24V DC motor",
      "12-24V DC motor",
      "power supply 100-120 V",
    ]);
    expect(made.hose).toBeDefined();
  });

  it("is no thread designation: a range without a unit is not found as one", async () => {
    const made = await buildShop(rows);
    await expectUnresolved(["hose clamp 12-22"]);
    expect(made.hose).toBeDefined();
  });
});

describe("checkAvailability: an X that begins a name is a letter (R17)", () => {
  const rows: ShopRow[] = [
    { key: "xt60", name: "XT60 connector" },
    { key: "xt30", name: "XT30 connector" },
    { key: "x1c", name: "X1C nozzle", spec: "0.4 mm" },
    { key: "x5sa", name: "X5SA frame" },
    { key: "washer", name: "Washer", spec: "M3" },
  ];

  it("keeps XT60, X1C and X5SA whole, with the count in front of them", () => {
    expect(namedSizes("2 XT60 connectors")).toEqual(["xt60"]);
    expect(namedSizes("4 XT60 connector")).toEqual(["xt60"]);
    expect(namedSizes("XT60 connector")).toEqual(["xt60"]);
    expect(namedSizes("2 X1C nozzles")).toEqual(["x1c"]);
    expect(namedSizes("10 XT30 connectors")).toEqual(["xt30"]);
    expect(namedSizes("3 X5SA frames")).toEqual(["x5sa"]);
    expect(prepareQuery("2 XT60 connectors")).toBe("2 XT60 connectors");
    // An x between numbers, or alone, is still a sign.
    expect(prepareQuery("2 x XT60 connector")).toBe("XT60 connector");
    expect(prepareQuery("2x XT60 connector")).toBe("XT60 connector");
    expect(prepareQuery("4x M3 washer")).toBe("M3 washer");
    expect(prepareQuery("4xM3 washer")).toBe("M3 washer");
    expect(prepareQuery("M3 washer x4")).toBe("M3 washer");
    expect(prepareQuery("x4 M3 washer")).toBe("M3 washer");
  });

  it("resolves a count and a name that starts with X, and never another name", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["2 XT60 connectors", "ok", "xt60"],
      ["4 XT60 connector", "ok", "xt60"],
      ["XT60", "ok", "xt60"],
      ["10 XT30 connectors", "ok", "xt30"],
      ["2 X1C nozzles", "ok", "x1c"],
      ["X1C nozzle 0.4mm", "ok", "x1c"],
      ["2 x XT60 connector", "ok", "xt60"],
      ["2x XT60 connector", "ok", "xt60"],
      ["3 X5SA frames", "ok", "x5sa"],
      ["4 x M3 washers", "ok", "washer"],
      ["4x M3 washers", "ok", "washer"],
      ["M3 washers x4", "ok", "washer"],
    ]);
    await expectUnresolved([
      "XT90 connector",
      "2 XT90 connectors",
      "X1C nozzle 0.6mm",
      "2 X1D nozzles",
    ]);
  });
});

describe("checkAvailability: in-line is one word (R18)", () => {
  const rows: ShopRow[] = [
    { key: "holder", name: "Fuse holder", spec: "5x20 mm in-line" },
    { key: "named", name: "In line fuse holder", spec: "6x30 mm" },
  ];

  it("reads in-line, in line and inline alike where the in does not follow a number", async () => {
    expect(prepareQuery("in-line fuse holder")).toBe("inline fuse holder");
    expect(prepareQuery("in line fuse holder")).toBe("inline fuse holder");
    expect(prepareQuery("5x20 in-line fuse holder")).toBe(
      "5x20 inline fuse holder",
    );
    const made = await buildShop(rows);
    await expectRows(made, [
      ["5x20 in-line fuse holder", "ok", "holder"],
      ["inline fuse holder 5x20mm", "ok", "holder"],
      ["in-line fuse holder 5x20 mm", "ok", "holder"],
      ["in line fuse holder 5x20", "ok", "holder"],
      ["fuse holder 5x20", "ok", "holder"],
      ["inline fuse holder 6x30", "ok", "named"],
      ["in-line fuse holder 6x30mm", "ok", "named"],
    ]);
    await expectUnresolved([
      "6x30 inline fuse holder 5x20",
      "5x20 mm in-line fuse holder 6x30",
    ]);
  });

  it("does not resolve a size the item lacks", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["7x40 inline fuse holder", "missing", undefined, "size_not_found"],
    ]);
    expect(made.holder).toBeDefined();
  });
});

describe("checkAvailability: a bare fraction is inches (R19)", () => {
  const rows: ShopRow[] = [
    { key: "fender", name: "Fender washer", spec: "1/4 in" },
    { key: "bsp", name: "BSP adaptor", spec: '1/2"' },
    { key: "drill", name: "Drill bit", spec: "1/8 in" },
    { key: "ply", name: "Plywood sheet", spec: "1/4 inch" },
    { key: "hex", name: "Hex key 3/8" },
    { key: "pipe", name: "Pipe", spec: "1-1/4 in" },
    { key: "rod", name: "Threaded rod", spec: "5/16×36 in" },
    { key: "bare", name: "Ball valve", spec: "3/4" },
  ];

  it("reads a bare fraction as the fraction in inches, in the line and in the item", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["1/4 fender washer", "ok", "fender"],
      ['1/4" fender washer', "ok", "fender"],
      ["1/4 in fender washer", "ok", "fender"],
      ["1/4 inch fender washer", "ok", "fender"],
      ["1/2 BSP adaptor", "ok", "bsp"],
      ["1/2 in BSP adaptor", "ok", "bsp"],
      ["1/8 drill bit", "ok", "drill"],
      ["1/4 plywood sheet", "ok", "ply"],
      ["3/8 hex key", "ok", "hex"],
      ["3/8 in hex key", "ok", "hex"],
      ["1-1/4 pipe", "ok", "pipe"],
      ["1-1/4 in pipe", "ok", "pipe"],
      ["3/4 ball valve", "ok", "bare"],
      ["3/4 in ball valve", "ok", "bare"],
      ["5/16 threaded rod", "ok", "rod"],
    ]);
  });

  it("never resolves another fraction, or the fraction in another unit", async () => {
    const made = await buildShop(rows);
    await expectUnresolved([
      "3/8 fender washer",
      "fender washer 1/4 mm",
      "3/4 BSP adaptor",
      "1/2 plywood sheet",
      "1/4 hex key",
      "1-1/2 pipe",
      "1/4 pipe",
      "pipe 1-1/4 mm",
    ]);
    expect(made.fender).toBeDefined();
  });

  it("leaves whole and decimal numbers as R10 says", async () => {
    const made = await buildShop([
      { key: "hinge", name: "Hinge", spec: "2 in" },
      { key: "led", name: "LED", spec: "5 mm" },
    ]);
    await expectRows(made, [
      ["2 in hinge", "ok", "hinge"],
      ["LED 5", "ok", "led"],
    ]);
    await expectUnresolved(["hinge 2", "0.25 inch hinge"]);
  });
});

describe("checkAvailability: a designation written in the name (R20, R21)", () => {
  const rows: ShopRow[] = [
    { key: "bolt", name: "Hex bolt 3/8-16×2" },
    { key: "screw", name: "Machine screw", tags: ["#6-32×1/2"] },
    { key: "nut", name: "Hex nut", spec: "3/8-16, grade 8" },
    { key: "plate", name: "Plate 3/8-16 x 2 in x 2" },
  ];

  it("finds a designation in the name, a tag or a longer spec like one in the spec field", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["3/8-16 x 2 bolt", "ok", "bolt"],
      ['3/8-16 x 2" bolt', "ok", "bolt"],
      ["3/8-16 x 2 in bolt", "ok", "bolt"],
      ["3/8-16x2 hex bolt", "ok", "bolt"],
      ["#6-32 x 1/2 machine screw", "ok", "screw"],
      ["6-32x1/2 machine screw", "ok", "screw"],
      ["3/8-16 hex nut", "ok", "nut"],
    ]);
    await expectUnresolved([
      "3/8-16 x 3 bolt",
      "3/8-16 x 2 mm bolt",
      "3/8-24 x 2 bolt",
      "#8-32 x 1/2 machine screw",
    ]);
  });

  it("takes a x N after a length with a unit as one more dimension the item must carry (R21)", async () => {
    const made = await buildShop(rows);
    await expectUnresolved([
      '3/8-16 x 2" x 2 bolt',
      "3/8-16 x 2 in x 2 bolt",
      "3/8-16 x 2 in x 3 bolt",
    ]);
    expect(prepareQuery('3/8-16 x 2" x 2 bolt')).toBe('3/8-16 x 2" x 2 bolt');
    expect(namedSizes('3/8-16 x 2" x 2 bolt')).toEqual(["3/8-16x2x2"]);
    // The item that writes all three dimensions is found.
    await expectRows(made, [["3/8-16 x 2 in x 2 plate", "ok", "plate"]]);
  });
});

describe("checkAvailability: a group without a unit is in millimetres (R22)", () => {
  const rows: ShopRow[] = [
    { key: "oring", name: "O-ring", spec: "8×2" },
    { key: "pin", name: "Dowel pin 3" },
    { key: "plain", name: "Spacer", spec: "M3×10" },
  ];

  it("carries the first dimension and the later ones as millimetres", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["8mm o-ring", "ok", "oring"],
      ["8x2mm o-ring", "ok", "oring"],
      ["o-ring 8x2", "ok", "oring"],
      ["8 o-ring", "ok", "oring"],
      ["o-ring 2mm", "ambiguous", "oring", "other_dimension"],
    ]);
    await expectUnresolved(["10mm o-ring", "8x3mm o-ring", "o-ring 2 in"]);
  });

  it("leaves a lone bare number in a name as it is", async () => {
    const made = await buildShop(rows);
    // Known limit: a bare whole number in a name against a line that says mm.
    await expectUnresolved(["3mm dowel pin"]);
    await expectRows(made, [["dowel pin 3", "ok", "pin"]]);
  });
});

describe("checkAvailability: a query that is nothing but a label code (R23)", () => {
  it("names the item like an itemId, in any case and with a dash in the middle", async () => {
    const made = await buildShop([
      { key: "a", name: "Hex nut", spec: "M3" },
      { key: "b", name: "Hex nut", spec: "M4" },
    ]);
    const code = made.a?.code ?? "";
    const result = await checkAvailability(t.db, {
      lines: [
        { query: code, quantity: 1 },
        { query: code.toLowerCase(), quantity: 1 },
        { query: `${code.slice(0, 3)}-${code.slice(3)}`, quantity: 1 },
        { query: `${code} nut`, quantity: 1 },
      ],
    });
    expect(result.lines[0]).toMatchObject({ status: "ok", itemId: made.a?.id });
    expect(result.lines[1]).toMatchObject({ status: "ok", itemId: made.a?.id });
    expect(result.lines[2]).toMatchObject({ status: "ok", itemId: made.a?.id });
    // The code among other words is just text.
    expect(result.lines[3]?.status).not.toBe("ok");
  });

  it("is missing when no item has that code", async () => {
    await buildShop([{ key: "a", name: "Hex nut", spec: "M3" }]);
    const result = await checkAvailability(t.db, {
      lines: [{ query: "ZZZZZZ", quantity: 1 }],
    });
    expect(result.lines[0]?.status).toBe("missing");
  });
});

describe("checkAvailability: a number before a word anywhere in the line (R14)", () => {
  const rows: ShopRow[] = [
    { key: "s12", name: "Socket 12 mm 6 point" },
    { key: "s6", name: "Socket 6 mm 12 point" },
    { key: "em2", name: "End mill 2 mm 4 flute" },
    { key: "em6", name: "End mill 6 mm 2 flute" },
    { key: "cassette", name: "Cassette 10 speed 11-32T" },
  ];

  it("never takes an item whose own number before that word is another", async () => {
    const made = await buildShop(rows);
    await expectUnresolved([
      "socket 12mm 12 point",
      "12-point socket 12mm",
      "12mm socket 12-point",
      "6mm 6 point socket",
      "2mm 2 flute end mill",
      "end mill 2mm 2 flute",
      "11 speed cassette",
    ]);
    await expectRows(made, [
      ["12mm 6 point socket", "ok", "s12"],
      ["socket 12 point", "ok", "s6"],
      ["end mill 2 flute", "ok", "em6"],
      ["4-flute end mill", "ok", "em2"],
      ["10 speed cassette", "ok", "cassette"],
      ["2mm 2-flute end mill", "ambiguous", "em2", "size_not_carried"],
    ]);
  });
});

describe("checkAvailability: two numbers before two words of the line (R14)", () => {
  const rows: ShopRow[] = [
    { key: "g1w2", name: "Light switch", spec: "1 gang 2 way" },
    { key: "g2w2", name: "Light switch", spec: "2 gang 2 way" },
    { key: "rotary", name: "Rotary switch 3 pole 4 way" },
    { key: "bearing", name: "608 ball bearing" },
  ];

  it("does not let an item off for a number the line writes before another of its words", async () => {
    const made = await buildShop(rows);
    await expectUnresolved([
      "2 gang 1 way switch",
      "1 gang 1 way light switch",
      "rotary switch 4 pole 3 way",
    ]);
    await expectRows(made, [
      ["2 gang 1 way light switch", "ambiguous", "g1w2", "size_not_carried"],
      ["light switch 2 gang 1 way", "ambiguous", "g1w2", "size_not_carried"],
      ["2-gang 1-way light switch", "ambiguous", "g1w2", "size_not_carried"],
      ["4 pole 3 way rotary switch", "ambiguous", "rotary", "size_not_carried"],
      ["1 gang 2 way light switch", "ok", "g1w2"],
      ["light switch 2 way 1 gang", "ok", "g1w2"],
      ["2 gang 2 way light switch", "ok", "g2w2"],
      ["3 pole 4 way rotary switch", "ok", "rotary"],
      // A size the line names on its own still lets the item off.
      ["4 ball bearings 608", "ok", "bearing"],
    ]);
  });

  it("says which number and word the item lacks, as the line wrote them", async () => {
    await buildShop(rows);
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "2 gang 1 way light switch", quantity: 1 },
        { query: "1 gang 1 way light switch", quantity: 1 },
      ],
    });
    expect(result.lines[0]?.reason).toEqual({
      kind: "size_not_carried",
      size: "2 gang",
    });
    expect(result.lines[1]?.reason).toEqual({
      kind: "size_not_carried",
      size: "1 way",
    });
  });
});

describe("checkAvailability: a letter that ends the line is a word", () => {
  const rows: ShopRow[] = [
    { key: "usb", name: "USB cable", tags: ["type C"] },
    { key: "card", name: "Memory card", spec: "CFexpress Type B 128 GB" },
    { key: "nut", name: "Hex nut", spec: "M3" },
  ];

  it("never drops an a at the end of a line as an article", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["USB cable type A", "ambiguous", "usb", "different_description"],
      ["USB cable A", "ambiguous", "usb", "different_description"],
      ["usb cable type a", "ambiguous", "usb", "different_description"],
      ["128GB memory card type A", "ambiguous", "card"],
      ["memory card 128 GB type A", "ambiguous", "card"],
      ["M3 hex nut, a", "ambiguous", "nut", "different_description"],
      // The article that opens a line is still a function word.
      ["a USB cable", "ok", "usb"],
      ["an M3 hex nut", "ok", "nut"],
      ["USB cable type C", "ok", "usb"],
      ["128GB memory card type B", "ok", "card"],
    ]);
  });
});

describe("checkAvailability: a comma between two digits", () => {
  const rows: ShopRow[] = [
    { key: "m2x5", name: "Pan head screw", spec: "M2×5" },
    { key: "m25", name: "Pan head screw", spec: "M2.5×8" },
    { key: "grub", name: "Grub screw", spec: "M3×5" },
    { key: "comma", name: "Machine screw", spec: "M2,5×10" },
    { key: "nut", name: "Hex nut", spec: "M3" },
  ];

  it("never resolves to an item that does not write the comma itself", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["M2,5 pan head screw", "ambiguous", "m2x5", "size_not_carried"],
      ["4x M2,5 pan head screws", "ambiguous", "m2x5", "size_not_carried"],
      ["M3,5 grub screw", "ambiguous", "grub", "size_not_carried"],
      // The item that writes the comma is found by it.
      ["M2,5x10 machine screw", "ok", "comma"],
      ["M2,5 machine screw", "ok", "comma"],
      // A count after a comma is no size, and a point is a decimal.
      ["hex nut M3,4 pcs", "ok", "nut"],
      ["M2.5x8 pan head screw", "ok", "m25"],
      ["M2x5 pan head screw", "ok", "m2x5"],
    ]);
  });

  it("says which token it could not read, and trusts an itemId", async () => {
    const made = await buildShop(rows);
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "M2,5 pan head screw", quantity: 1 },
        { query: "M2,5 pan head screw", itemId: made.m2x5?.id, quantity: 1 },
        // A comma or a full stop after the token is punctuation.
        { query: "M2,5, pan head screw", quantity: 1 },
        { query: "pan head screw M2,5.", quantity: 1 },
      ],
    });
    expect(result.lines[0]?.reason).toEqual({
      kind: "size_not_carried",
      size: "M2,5",
    });
    expect(result.lines[1]?.status).toBe("ok");
    expect(result.lines[1]?.itemId).toBe(made.m2x5?.id);
    expect(result.lines[2]?.reason?.size).toBe("M2,5");
    expect(result.lines[3]?.reason?.size).toBe("M2,5");
  });

  it("wants the same digits whole, in the name or the spec of the item", async () => {
    const made = await buildShop([
      { key: "set", name: "Drill bit set", spec: "2 mm 5 mm 8 mm 12,5 mm" },
      {
        key: "tube",
        name: "Silicone tube",
        spec: "2 mm ID 5 mm OD",
        tags: ["2,5 m roll"],
      },
      { key: "wire", name: "Hook-up wire 0,5 mm" },
    ]);
    await expectRows(made, [
      // "12,5" is not "2,5", and a tag is not the size of the part.
      ["2,5 mm drill bit set", "ambiguous", "set", "size_not_carried"],
      ["drill bit set 2,5mm", "ambiguous", "set", "size_not_carried"],
      ["silicone tube 2,5 mm ID", "ambiguous", "tube", "size_not_carried"],
      ["12,5 mm drill bit set", "ok", "set"],
      ["hook-up wire 0,5 mm", "ok", "wire"],
    ]);
  });
});

describe("checkAvailability: the limits the documents state", () => {
  it("is cautious about an area, a temperature and a thread followed by a unit word", async () => {
    const made = await buildShop([
      { key: "cable", name: "Twin and earth cable", spec: "2.5 mm² 50 m" },
      { key: "fuse", name: "Thermal fuse", spec: "142 °C 10 A" },
      { key: "tap", name: "Tap", spec: "10-32 NF" },
    ]);
    await expectUnresolved([
      "2.5mm² twin and earth cable",
      "2.5 mm² twin and earth cable",
      "thermal fuse 142°",
      "thermal fuse 142 deg",
      "10-32 tap",
    ]);
    await expectRows(made, [
      ["twin and earth 2.5", "ok", "cable"],
      ["thermal fuse 142 °C", "ok", "fuse"],
      ["thermal fuse 142°C", "ok", "fuse"],
      ["thermal fuse 142C", "ok", "fuse"],
      ["10-32 NF tap", "ok", "tap"],
    ]);
  });

  it("takes a number up to 99 that opens the line for a count, whatever grit the item states", async () => {
    const made = await buildShop([
      { key: "disc", name: "Sanding disc", spec: "80 grit" },
    ]);
    await expectUnresolved(["sanding disc 60", "60 grit sanding disc"]);
    await expectRows(made, [
      ["60 sanding disc", "ok", "disc"],
      ["80 grit sanding disc", "ok", "disc"],
    ]);
  });

  it("looks at an item whose whole spec is the group before the longer specs", async () => {
    const made = await buildShop([
      { key: "plain", name: "Glass fuse", spec: "5x20 mm" },
      { key: "two", name: "Glass fuse", spec: "5x20 mm 2 A" },
      { key: "ten", name: "Glass fuse", spec: "5x20 mm 10 A" },
    ]);
    await expectRows(made, [
      ["5x20 glass fuse", "ok", "plain"],
      ["5x20 glass fuse 2A", "ambiguous", "plain", "size_not_carried"],
      ["glass fuse 2A", "ok", "two"],
    ]);
  });

  it("answers the same lines as written when the rating is in the name", async () => {
    const made = await buildShop([
      { key: "plain", name: "Glass fuse", spec: "5x20 mm" },
      { key: "two", name: "Glass fuse 2 A", spec: "5x20 mm" },
      { key: "ten", name: "Glass fuse 10 A", spec: "5x20 mm" },
    ]);
    await expectRows(made, [
      ["5x20 glass fuse", "ambiguous", "plain", "several_matches"],
      ["5x20 glass fuse 2A", "ok", "two"],
      ["glass fuse 2A", "ok", "two"],
    ]);
  });
});

describe("checkAvailability: grades, gauges and turns the item writes", () => {
  const rows: ShopRow[] = [
    { key: "wool", name: "Steel wool grade 00" },
    { key: "screw", name: "Wood screw No. 10 x 2" },
    { key: "valve", name: "Ball valve 15 mm 1/4 turn" },
    { key: "disc", name: "Cutting disc", spec: "115 × 1.0 mm" },
  ];

  it("keeps a grade of zeros whole and never reads it as a count", async () => {
    const made = await buildShop(rows);
    await expectUnresolved([
      "0000 steel wool",
      "steel wool 0000",
      "000 steel wool",
      "steel wool grade 0",
    ]);
    await expectRows(made, [["steel wool 00", "ok", "wool"]]);
  });

  it("reads No. 10 in an item as the gauge #10", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["No. 10 x 2 wood screw", "ok", "screw"],
      ["#10 x 2 wood screws", "ok", "screw"],
    ]);
    await expectUnresolved(["#8 x 2 wood screw"]);
  });

  it("gives a fraction before 'turn' no inch size", async () => {
    const made = await buildShop(rows);
    await expectUnresolved(['1/4" ball valve', "1/4 inch ball valve"]);
    await expectRows(made, [["15mm 1/4 turn ball valve", "ok", "valve"]]);
  });

  it("compares a group in an item by the value of its numbers", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["115 x 1 cutting disc", "ok", "disc"],
      ["115x1.0 cutting disc", "ok", "disc"],
    ]);
    await expectUnresolved(["115 x 1.6 cutting disc"]);
  });
});

describe("checkAvailability: an X glued to letters is a letter (R17)", () => {
  const rows: ShopRow[] = [
    { key: "xlr", name: "XLR cable 3 m" },
    { key: "xh", name: "JST XH connector kit" },
    { key: "y", name: "Y-axis belt" },
  ];

  it("keeps XLR, XH and X-axis whole after a count", async () => {
    const made = await buildShop(rows);
    await expectRows(made, [
      ["2 XLR cables", "ok", "xlr"],
      ["2 XH connector kits", "ok", "xh"],
      ["2 Y-axis belts", "ok", "y"],
      ["2 x XLR cable", "ok", "xlr"],
    ]);
    await expectUnresolved(["2 X-axis belts", "X-axis belt"]);
  });
});

describe("checkAvailability: an end of a range, a group in its own unit, a longer designation", () => {
  const rows: ShopRow[] = [
    { key: "stripper", name: "Wire stripper 10-22 AWG" },
    { key: "motor", name: "DC motor", spec: "6-12 V" },
    { key: "header", name: "Pin header 2×40 2.54 mm" },
    { key: "oring", name: "O-ring", spec: "8×2" },
    { key: "bolt", name: "Hex bolt 3/8-16×2" },
  ];

  it("takes an end of a range only when the line names the whole item", async () => {
    const made = await buildShop(rows);
    await expectUnresolved(["22 AWG wire"]);
    await expectRows(made, [
      ["wire stripper 22 AWG", "ok", "stripper"],
      ["12V DC motor", "ok", "motor"],
    ]);
  });

  it("reads a unit-less group as millimetres only when the item states no length unit of its own", async () => {
    const made = await buildShop(rows);
    await expectUnresolved(["2mm pin header", "2.0mm pin header"]);
    await expectRows(made, [
      ["2x40 pin header", "ok", "header"],
      ["8mm o-ring", "ok", "oring"],
    ]);
  });

  it("reads a x N after the length of a designation as one more dimension (R7, R21)", async () => {
    const made = await buildShop(rows);
    await expectUnresolved(["3/8-16 x 2 x 2 bolt", "3/8-16 x 2 x 3 bolt"]);
    await expectRows(made, [["3/8-16 x 2 bolt", "ok", "bolt"]]);
  });
});

describe("checkAvailability: a number and word that close a name, a spec found elsewhere, groups that count", () => {
  it("rules out an item whose number and word close its name when the line puts another count before that word (R14)", async () => {
    const made = await buildShop([
      { key: "adc", name: "ADC module 16 bit" },
      { key: "socket", name: "Socket wrench 12 point", spec: "13 mm" },
      { key: "mill", name: "End mill HSS 4 flute coated" },
    ]);
    await expectRows(made, [
      ["24 bit ADC", "ambiguous", "adc", "size_not_carried"],
      ["12 bit ADC", "ambiguous", "adc", "size_not_carried"],
      ["6 point socket", "ambiguous", "socket", "size_not_carried"],
      ["16 bit ADC", "ok", "adc"],
      ["12 point socket", "ok", "socket"],
      ["2 sockets", "ok", "socket"],
      // Known limit: the number and word do not close the name.
      ["2 flute end mill", "ok", "mill"],
    ]);
  });

  it("looks at items that write the spec in a longer text when no item with the whole spec fits the words (R18, R20)", async () => {
    const made = await buildShop([
      { key: "fuse3", name: "Glass fuse 3 A", spec: "5x20 mm" },
      { key: "fuse5", name: "Glass fuse 5 A", spec: "5x20 mm" },
      { key: "holder", name: "Fuse holder", spec: "5x20 mm in-line" },
      { key: "bolt", name: "Hex bolt", spec: "1/4-20×1" },
      { key: "tap", name: "Tap 1/4-20" },
      { key: "rod", name: "Threaded rod", spec: "1 m", tags: ["1/4-20"] },
      { key: "magnet", name: "Disc magnet", spec: "6×3 mm" },
      { key: "cup", name: "Magnetic cup 6x3 mm countersunk" },
    ]);
    await expectRows(made, [
      ["5x20 in-line fuse holder", "ok", "holder"],
      ["fuse holder 5x20", "ok", "holder"],
      ["3A glass fuse 5x20", "ok", "fuse3"],
      ["5x20 fuse", "ambiguous", undefined, "several_matches"],
      ["1/4-20 tap", "ok", "tap"],
      ["1/4-20 threaded rod", "ok", "rod"],
      ["1/4-20 x 1 bolt", "ok", "bolt"],
      ["6x3 magnetic cup", "ok", "cup"],
      ["6x3 disc magnet", "ok", "magnet"],
    ]);
    await expectUnresolved(["6x30 fuse holder", "5/16-18 tap", "1/4-20 die"]);
  });

  it("takes a x N after the length of a designation as one more dimension, with or without a unit (R21, R7)", async () => {
    const made = await buildShop([
      { key: "bolt", name: "Hex bolt 3/8-16×2" },
      { key: "bolt14", name: "Hex bolt", spec: "1/4-20×1" },
    ]);
    await expectUnresolved(["3/8-16 x 2 x 2 bolt", "1/4-20 x 1 x 1 bolt"]);
    expect(namedSizes("3/8-16 x 2 x 2 bolt")).toEqual(["3/8-16x2x2"]);
    await expectRows(made, [
      ["3/8-16 x 2 bolt", "ok", "bolt"],
      ["1/4-20 x 1 bolt", "ok", "bolt14"],
    ]);
  });

  it("reads an X glued to letters as a letter of the word, after a count as well (R17)", async () => {
    const made = await buildShop([
      { key: "gl", name: "Nitrile gloves L" },
      { key: "gxl", name: "Nitrile gloves XL" },
      { key: "xh", name: "JST XH connector 4 pin" },
      { key: "xlr", name: "XLR connector 3 pin" },
    ]);
    expect(prepareQuery("2 XL gloves")).toBe("2 XL gloves");
    expect(prepareQuery("2x XL gloves")).toBe("XL gloves");
    expect(prepareQuery("4xM3 washer")).toBe("M3 washer");
    await expectRows(made, [
      ["2 XL gloves", "ok", "gxl"],
      ["2 x XL gloves", "ok", "gxl"],
      ["2 XH connectors", "ok", "xh"],
      ["2 XLR connectors", "ok", "xlr"],
    ]);
    await expectUnresolved(["2 XXL gloves", "2 XS gloves"]);
  });

  it("reads a glued X1 before a word as a name, not as a count of one (R17)", async () => {
    const made = await buildShop([
      { key: "p1s", name: "P1S nozzle 0.4 mm", tags: ["Bambu Lab"] },
    ]);
    await expectUnresolved(["X1 nozzle", "Bambu X1 nozzle", "x1 nozzle 0.4mm"]);
    await expectRows(made, [
      ["P1S nozzle x1", "ok", "p1s"],
      ["P1S nozzle x 1", "ok", "p1s"],
      ["x 1 P1S nozzle", "ok", "p1s"],
    ]);
  });

  it("reads a group without a unit as millimetres in the spec field only, not where a name counts things (R22)", async () => {
    const made = await buildShop([
      { key: "matrix", name: "LED matrix 8x8 MAX7219" },
      { key: "lcd", name: "LCD 16x2", tags: ["I2C"] },
      { key: "perf", name: "Perfboard 5x7" },
      { key: "led", name: "LED 5 mm red" },
      { key: "oring", name: "O-ring", spec: "8×2" },
    ]);
    await expectUnresolved(["8mm LED", "16mm LCD", "5mm perfboard"]);
    await expectRows(made, [
      ["8x8 LED matrix", "ok", "matrix"],
      ["16x2 LCD", "ok", "lcd"],
      ["5mm LED", "ok", "led"],
      ["8mm o-ring", "ok", "oring"],
    ]);
  });
});

describe("checkAvailability: a line that is only a remembered barcode (step 1c)", () => {
  // Every number is made up (design-spec amendment 45).
  const EAN13 = "5012345678900";
  const EAN13_B = "5012345678917";

  async function twoItems() {
    const f = await fixture();
    return f;
  }

  it("resolves a 13-digit barcode one item carries, which step 4 would read as a size", async () => {
    const f = await twoItems();
    await rememberBarcode(t.db, {
      itemId: f.brass.id,
      text: EAN13,
      source: "scan",
    });
    const result = await checkAvailability(t.db, {
      lines: [
        { query: EAN13, quantity: 2 },
        // The camera's form of a printed UPC-A, and a spaced form, are the same barcode.
        { query: "5 012345 678900", quantity: 1 },
        { query: "(01)05012345678900(10)AB12", quantity: 1 },
      ],
    });
    for (const line of result.lines) {
      expect(line, line.query ?? undefined).toMatchObject({
        status: "ok",
        itemId: f.brass.id,
        name: "Heat-Insert Nut",
      });
    }
  });

  it("is ambiguous, several matches, for a barcode two items carry", async () => {
    const f = await twoItems();
    for (const item of [f.brass, f.steel]) {
      await rememberBarcode(t.db, {
        itemId: item.id,
        text: EAN13_B,
        source: "scan",
      });
    }
    const result = await checkAvailability(t.db, {
      lines: [{ query: EAN13_B, quantity: 1 }],
    });
    expect(result.lines[0]).toMatchObject({
      status: "ambiguous",
      reason: { kind: "several_matches", size: null },
    });
    expect(result.lines[0]?.candidates.map((c) => c.itemId).sort()).toEqual(
      [f.brass.id, f.steel.id].sort(),
    );
  });

  it("is ambiguous for a barcode on one item and the same text as a store code on another", async () => {
    const f = await twoItems();
    await rememberBarcode(t.db, {
      itemId: f.washer.id,
      text: "BX-4417-M3",
      source: "typed",
    });
    await t.db.insert(supplierLinks).values({
      itemId: f.bolt.id,
      url: "https://bindex.example.com/p/other",
      productCode: "BX-4417-M3",
      isPrimary: false,
    });
    const result = await checkAvailability(t.db, {
      lines: [{ query: "BX-4417-M3", quantity: 1 }],
    });
    expect(result.lines[0]).toMatchObject({
      status: "ambiguous",
      reason: { kind: "several_matches" },
    });
    expect(result.lines[0]?.candidates.map((c) => c.itemId).sort()).toEqual(
      [f.washer.id, f.bolt.id].sort(),
    );
  });

  it("resolves a store code that is not in item_barcodes as it did, and a barcode with other words as before", async () => {
    const f = await twoItems();
    await rememberBarcode(t.db, {
      itemId: f.steel.id,
      text: EAN13,
      source: "scan",
    });
    const result = await checkAvailability(t.db, {
      lines: [
        { query: "AB012", quantity: 1 },
        { query: `${EAN13} flat washer`, quantity: 1 },
        // A given productCode is never read as a barcode.
        { productCode: EAN13, quantity: 1 },
      ],
    });
    expect(result.lines[0]).toMatchObject({
      status: "ok",
      itemId: f.brass.id,
    });
    // Its whole query is not a barcode: the line is read as before and does not go to the carrier.
    expect(result.lines[1]?.itemId).not.toBe(f.steel.id);
    expect(result.lines[2]?.status).toBe("missing");
  });

  it("leaves an archived carrier out and passes a number nobody carries on to step 2", async () => {
    const f = await twoItems();
    await rememberBarcode(t.db, {
      itemId: f.steel.id,
      text: EAN13,
      source: "scan",
    });
    await t.db
      .update(items)
      .set({ archivedAt: new Date() })
      .where(eq(items.id, f.steel.id));
    const result = await checkAvailability(t.db, {
      lines: [
        { query: EAN13, quantity: 1 },
        { query: "5012345678924", quantity: 1 },
      ],
    });
    expect(result.lines.map((l) => l.status)).toEqual(["missing", "missing"]);
  });
});
