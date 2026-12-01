import { rm, stat } from "node:fs/promises";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  cellName,
  formatPath as formatPathFromLib,
  spanName,
} from "@/lib/grid";
import { resetData, rowsOf, setupTestDb } from "../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
} from "../../../test/helpers/factories";
import { transaction } from "../db/client";
import {
  items,
  labelPrintJobs,
  locations,
  looseContents,
  photos,
  publicCodes,
  stock,
  stockCheckLines,
  stockChecks,
  stockMovements,
} from "../db/schema";
import { resetEnvCache } from "../env";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { archiveItem } from "./items";
import {
  archiveLocation,
  createBox,
  createCompartment,
  createLocation,
  deleteLocation,
  findPlaceForNewItem,
  formatPath,
  getBoxGrid,
  getContents,
  getLocation,
  getPath,
  getRemovalState,
  getResizePlan,
  getSplitPlan,
  getTree,
  listChildren,
  mergeCompartments,
  moveLocation,
  resizeBox,
  searchLocations,
  splitCompartment,
  unarchiveLocation,
  updateLocation,
} from "./locations";
import {
  removePlacePhoto,
  saveLooseLines,
  storePlacePhoto,
} from "./loose-contents";
import { resolveMediaPath } from "./media";
import { makeMediaDir, makePlainPhoto } from "./media.fixtures";
import { moveStock, unassignLocation } from "./stock";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

/** The compartment a merge left (the service also answers with what it hid and its undo). */
async function mergeCells(...args: Parameters<typeof mergeCompartments>) {
  return (await mergeCompartments(...args)).compartment;
}

/** The compartments a split left, row by row. */
async function splitCells(...args: Parameters<typeof splitCompartment>) {
  return (await splitCompartment(...args)).compartments;
}

/** The compartment of a box with this name. */
async function cell(boxId: string, name: string) {
  const [row] = await t.db
    .select()
    .from(locations)
    .where(and(eq(locations.parentId, boxId), eq(locations.name, name)));
  if (!row) throw new Error(`no compartment ${name}`);
  return row;
}

/** The names of a box's compartments as the map shows them: hidden cells are left out. */
async function compartmentNames(boxId: string): Promise<string[]> {
  const rows = await t.db
    .select({ name: locations.name })
    .from(locations)
    .where(and(eq(locations.parentId, boxId), isNull(locations.archivedAt)))
    .orderBy(locations.rowIdx, locations.colIdx);
  return rows.map((r) => r.name);
}

/** The names of the cells a merge hid in a box. */
async function hiddenNames(boxId: string): Promise<string[]> {
  const rows = await t.db
    .select({ name: locations.name })
    .from(locations)
    .where(and(eq(locations.parentId, boxId), isNotNull(locations.archivedAt)))
    .orderBy(locations.rowIdx, locations.colIdx);
  return rows.map((r) => r.name);
}

/**
 * Merges cells the way a merge worked before cells were hidden: the other cells
 * are deleted (their codes with them) and the first one takes the rectangle.
 * For the boxes the owner merged before this change, which have no hidden cells.
 */
async function mergeTheOldWay(
  boxId: string,
  rect: { rowIdx: number; colIdx: number; rowSpan: number; colSpan: number },
) {
  const rows = await t.db
    .select()
    .from(locations)
    .where(and(eq(locations.parentId, boxId), isNull(locations.archivedAt)));
  const inside = rows.filter(
    (c) =>
      (c.rowIdx ?? 0) >= rect.rowIdx &&
      (c.rowIdx ?? 0) < rect.rowIdx + rect.rowSpan &&
      (c.colIdx ?? 0) >= rect.colIdx &&
      (c.colIdx ?? 0) < rect.colIdx + rect.colSpan,
  );
  const top = inside.find(
    (c) => c.rowIdx === rect.rowIdx && c.colIdx === rect.colIdx,
  );
  if (!top) throw new Error("no top-left cell");
  for (const other of inside.filter((c) => c.id !== top.id)) {
    await t.db.delete(publicCodes).where(eq(publicCodes.locationId, other.id));
    await t.db.delete(locations).where(eq(locations.id, other.id));
  }
  await t.db
    .update(locations)
    .set({
      rowSpan: rect.rowSpan,
      colSpan: rect.colSpan,
      name: spanName(rect),
    })
    .where(eq(locations.id, top.id));
  return top;
}

async function stockIn(
  locationId: string,
  qty: number,
  minQty?: number,
  name?: string,
) {
  const item = await makeItem(t.db, {
    ...(minQty === undefined ? {} : { minQty }),
    ...(name === undefined ? {} : { name }),
  });
  if (qty === 0) {
    await t.db.insert(stock).values({ itemId: item.id, locationId, qty: 0 });
  } else {
    await makeMovement(t.db, item.id, locationId, qty);
  }
  return item;
}

async function countRows(table: typeof locations | typeof publicCodes) {
  const result = await t.db.select().from(table);
  return result.length;
}

describe("createLocation", () => {
  it("creates a location with a short code and trims the name", async () => {
    const room = await createLocation(t.db, {
      kind: "room",
      name: "  Office  ",
      notes: " the study ",
    });
    expect(room.name).toBe("Office");
    expect(room.notes).toBe("the study");
    expect(room.kind).toBe("room");
    expect(room.parentId).toBeNull();
    expect(room.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);
    const [row] = await t.db
      .select()
      .from(publicCodes)
      .where(eq(publicCodes.locationId, room.id));
    expect(row?.code).toBe(room.code);
  });

  it("nests a location and honours sort", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Garage" });
    const shelf = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Shelf A",
      sort: 3,
    });
    expect(shelf.parentId).toBe(room.id);
    expect(shelf.sort).toBe(3);
  });

  it("makes a plain box without a grid", async () => {
    const bin = await createLocation(t.db, { kind: "box", name: "Bin" });
    expect(bin.gridRows).toBeNull();
    expect(bin.gridCols).toBeNull();
  });

  it("refuses sibling names that differ only in case, at the top level", async () => {
    await createLocation(t.db, { kind: "room", name: "Garage" });
    const error = await createLocation(t.db, {
      kind: "room",
      name: "garage",
    }).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toContain('"garage"');
    expect(error.message).toMatch(/choose another name/i);
  });

  it("refuses sibling names that differ only in case, under a parent", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Garage" });
    await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Shelf A",
    });
    await expect(
      createLocation(t.db, {
        parentId: room.id,
        kind: "cabinet",
        name: "SHELF a",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("allows the same name under different parents", async () => {
    const a = await createLocation(t.db, { kind: "room", name: "A" });
    const b = await createLocation(t.db, { kind: "room", name: "B" });
    await createLocation(t.db, { parentId: a.id, kind: "shelf", name: "Top" });
    await expect(
      createLocation(t.db, { parentId: b.id, kind: "shelf", name: "Top" }),
    ).resolves.toBeDefined();
  });

  it("leaves nothing behind when it fails", async () => {
    await createLocation(t.db, { kind: "room", name: "Garage" });
    const codes = await countRows(publicCodes);
    await createLocation(t.db, { kind: "room", name: "GARAGE" }).catch(
      () => {},
    );
    expect(await countRows(publicCodes)).toBe(codes);
    expect(await countRows(locations)).toBe(1);
  });

  it("validates names, sort and the kind", async () => {
    await expect(
      createLocation(t.db, { kind: "room", name: "   " }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createLocation(t.db, { kind: "room", name: "x".repeat(121) }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createLocation(t.db, { kind: "room", name: "R", sort: 1.5 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createLocation(t.db, { kind: "compartment", name: "A1" }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects an unknown parent and a malformed parent id", async () => {
    await expect(
      createLocation(t.db, {
        parentId: "00000000-0000-4000-8000-000000000000",
        kind: "shelf",
        name: "S",
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      createLocation(t.db, { parentId: "nope", kind: "shelf", name: "S" }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("refuses to put a place inside a compartment, a gridded box or an archived place", async () => {
    const { box, compartments } = await createBox(t.db, {
      name: "Box 01",
      rows: 1,
      cols: 2,
    });
    await expect(
      createLocation(t.db, {
        parentId: compartments[0]?.id,
        kind: "other",
        name: "x",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createLocation(t.db, { parentId: box.id, kind: "other", name: "x" }),
    ).rejects.toBeInstanceOf(ValidationError);
    const room = await createLocation(t.db, { kind: "room", name: "Attic" });
    await archiveLocation(t.db, room.id);
    await expect(
      createLocation(t.db, { parentId: room.id, kind: "shelf", name: "S" }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("joins the caller's transaction", async () => {
    await t.db
      .transaction(async (tx) => {
        await createLocation(tx, { kind: "room", name: "Temp" });
        throw new Error("abort");
      })
      .catch(() => {});
    expect(await countRows(locations)).toBe(0);
    expect(await countRows(publicCodes)).toBe(0);
  });
});

describe("createBox", () => {
  it("creates a 6 x 4 box with 24 named compartments, each with its own code", async () => {
    const { box, compartments } = await createBox(t.db, {
      name: "Box 01",
      rows: 6,
      cols: 4,
    });
    expect(box.kind).toBe("box");
    expect(box.gridRows).toBe(6);
    expect(box.gridCols).toBe(4);
    expect(compartments).toHaveLength(24);
    expect(compartments.map((c) => c.name)).toEqual([
      ...["A1", "B1", "C1", "D1"],
      ...["A2", "B2", "C2", "D2"],
      ...["A3", "B3", "C3", "D3"],
      ...["A4", "B4", "C4", "D4"],
      ...["A5", "B5", "C5", "D5"],
      ...["A6", "B6", "C6", "D6"],
    ]);
    const b2 = compartments[5];
    expect(b2?.name).toBe("B2");
    expect([b2?.rowIdx, b2?.colIdx, b2?.rowSpan, b2?.colSpan]).toEqual([
      1, 1, 1, 1,
    ]);
    expect(compartments.every((c) => c.kind === "compartment")).toBe(true);
    expect(compartments.every((c) => c.parentId === box.id)).toBe(true);
    const codes = new Set([box.code, ...compartments.map((c) => c.code)]);
    expect(codes.size).toBe(25);
    expect(
      [...codes].every((c) => c && /^[0-9A-HJKMNP-TV-Z]{6}$/.test(c)),
    ).toBe(true);
    expect(await countRows(publicCodes)).toBe(25);
  });

  it("names columns past Z with two letters", async () => {
    const { compartments } = await createBox(t.db, {
      name: "Wide",
      rows: 1,
      cols: 24,
    });
    expect(compartments.at(-1)?.name).toBe("X1");
    expect(compartments.map((c) => c.name)).toEqual(
      Array.from({ length: 24 }, (_, i) => cellName(0, i)),
    );
  });

  it("allows the extremes and refuses anything outside 1-12 rows and 1-24 columns", async () => {
    await expect(
      createBox(t.db, { name: "Small", rows: 1, cols: 1 }),
    ).resolves.toBeDefined();
    await expect(
      createBox(t.db, { name: "Big", rows: 12, cols: 24 }),
    ).resolves.toMatchObject({ compartments: expect.any(Array) });
    for (const [rows, cols] of [
      [0, 4],
      [13, 4],
      [4, 0],
      [4, 25],
      [2.5, 4],
      [-1, 4],
    ] as const) {
      await expect(
        createBox(t.db, { name: `Bad ${rows} ${cols}`, rows, cols }),
      ).rejects.toBeInstanceOf(ValidationError);
    }
  });

  it("refuses a duplicate name and creates no compartments", async () => {
    await createBox(t.db, { name: "Box 01", rows: 2, cols: 2 });
    const before = await countRows(locations);
    const codes = await countRows(publicCodes);
    await expect(
      createBox(t.db, { name: "box 01", rows: 2, cols: 2 }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await countRows(locations)).toBe(before);
    expect(await countRows(publicCodes)).toBe(codes);
  });

  it("can live under a shelf, and the compartments are named the same in every box", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const one = await createBox(t.db, {
      parentId: shelf.id,
      name: "Box 01",
      rows: 2,
      cols: 2,
    });
    const two = await createBox(t.db, {
      parentId: shelf.id,
      name: "Box 02",
      rows: 2,
      cols: 2,
    });
    expect(one.box.parentId).toBe(shelf.id);
    expect(await compartmentNames(two.box.id)).toEqual([
      "A1",
      "B1",
      "A2",
      "B2",
    ]);
  });
});

describe("createCompartment", () => {
  it("fills a cell that has no compartment", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    const b2 = await cell(box.id, "B2");
    await deleteLocation(t.db, b2.id);
    const again = await createCompartment(t.db, box.id, {
      rowIdx: 1,
      colIdx: 1,
    });
    expect(again.name).toBe("B2");
    expect(again.code).toBeTruthy();
    expect((await getBoxGrid(t.db, box.id)).uncovered).toEqual([]);
  });

  it("refuses a cell outside the grid or overlapping a sibling, and a non-box parent", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    await expect(
      createCompartment(t.db, box.id, { rowIdx: 2, colIdx: 0 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createCompartment(t.db, box.id, { rowIdx: 0, colIdx: 0, colSpan: 3 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createCompartment(t.db, box.id, { rowIdx: 0, colIdx: 0 }),
    ).rejects.toThrow(/overlaps the compartment A1/);
    const bin = await createLocation(t.db, { kind: "box", name: "Bin" });
    await expect(
      createCompartment(t.db, bin.id, { rowIdx: 0, colIdx: 0 }),
    ).rejects.toBeInstanceOf(ValidationError);
    const room = await createLocation(t.db, { kind: "room", name: "Room" });
    await expect(
      createCompartment(t.db, room.id, { rowIdx: 0, colIdx: 0 }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("mergeCompartments", () => {
  it("with no stocked cell keeps the top-left one, renamed to the range, and hides the others", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 4, cols: 4 });
    const a3 = await cell(box.id, "A3");
    const a3Code = (await getLocation(t.db, a3.id))?.code;
    const merged = await mergeCells(t.db, box.id, {
      rowIdx: 2,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 3,
    });
    expect(merged.id).toBe(a3.id);
    expect(merged.name).toBe("A3-C4");
    expect(merged.code).toBe(a3Code);
    expect([
      merged.rowIdx,
      merged.colIdx,
      merged.rowSpan,
      merged.colSpan,
    ]).toEqual([2, 0, 2, 3]);
    const names = await compartmentNames(box.id);
    expect(names).toHaveLength(16 - 6 + 1);
    // The other five cells are hidden, not deleted: their rows and codes stay.
    expect(await hiddenNames(box.id)).toEqual(["B3", "C3", "A4", "B4", "C4"]);
    expect(await countRows(publicCodes)).toBe(1 + 16);
    expect((await getBoxGrid(t.db, box.id)).uncovered).toEqual([]);
  });

  it("with one stocked cell moves its stock into the top-left cell, which keeps its code", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 3, cols: 3 });
    const a1 = await cell(box.id, "A1");
    const b2 = await cell(box.id, "B2");
    const a1Code = (await getLocation(t.db, a1.id))?.code;
    const item = await stockIn(b2.id, 7, undefined, "M3 nuts");
    const merged = await mergeCells(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 2,
    });
    expect(merged.id).toBe(a1.id);
    expect(merged.code).toBe(a1Code);
    expect(merged.name).toBe("A1-B2");
    expect([merged.rowIdx, merged.colIdx]).toEqual([0, 0]);
    const grid = await getBoxGrid(t.db, box.id);
    const mergedCell = grid.compartments.find((c) => c.id === a1.id);
    expect(mergedCell?.items).toEqual([
      expect.objectContaining({ itemId: item.id, qty: 7, name: "M3 nuts" }),
    ]);
    expect(await compartmentNames(box.id)).toEqual([
      "A1-B2",
      "C1",
      "C2",
      "A3",
      "B3",
      "C3",
    ]);
    // B2 is hidden and holds nothing; the ledger shows the move out and in.
    expect(await hiddenNames(box.id)).toEqual(["B1", "A2", "B2"]);
    expect(
      await t.db.select().from(stock).where(eq(stock.locationId, b2.id)),
    ).toEqual([]);
  });

  it("takes an empty stock row (quantity 0) of another cell along as a home in the top-left cell", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const item = await stockIn(b1.id, 0);
    const merged = await mergeCells(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    expect(merged.id).toBe(a1.id);
    expect(merged.name).toBe("A1-B1");
    const rows = await t.db
      .select()
      .from(stock)
      .where(eq(stock.itemId, item.id));
    expect(rows).toEqual([
      expect.objectContaining({ locationId: a1.id, qty: 0 }),
    ]);
  });

  it("merges two cells that both hold stock: one transfer per row, nothing lost", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const b2 = await cell(box.id, "B2");
    const first = await stockIn(a1.id, 3, undefined, "First");
    const second = await stockIn(b2.id, 4, undefined, "Second");
    const before = await t.db.select().from(stockMovements);
    const result = await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 2,
    });
    expect(result.compartment.id).toBe(a1.id);
    const rows = await t.db.select().from(stock).orderBy(stock.qty);
    expect(rows.map((r) => [r.itemId, r.locationId, r.qty])).toEqual([
      [first.id, a1.id, 3],
      [second.id, a1.id, 4],
    ]);
    // Every movement of before is still there; B2's one row made one transfer (two legs).
    const after = await t.db.select().from(stockMovements);
    expect(after.length).toBe(before.length + 2);
    for (const m of before) expect(after.map((x) => x.id)).toContain(m.id);
    expect(result.hidden.map((h) => h.name)).toEqual(["B1", "A2", "B2"]);
  });

  it("merges cells with ledger history without touching it, even when the stock row was removed", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, a1.id, 5);
    await makeMovement(t.db, item.id, a1.id, -5);
    await t.db.delete(stock).where(eq(stock.locationId, a1.id));
    await stockIn(b1.id, 1);
    const result = await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    expect(result.compartment.id).toBe(a1.id);
    // A1's history is still on A1 and B1's cell is hidden, not deleted.
    const onA1 = await t.db
      .select()
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.locationId, a1.id),
          eq(stockMovements.itemId, item.id),
        ),
      );
    expect(onA1.map((m) => m.delta)).toEqual([5, -5]);
    expect(await hiddenNames(box.id)).toEqual(["B1"]);
  });

  it("merges an already merged compartment with its neighbours", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 3 });
    await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    const merged = await mergeCells(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 3,
    });
    expect(merged.name).toBe("A1-C2");
    expect(await compartmentNames(box.id)).toEqual(["A1-C2"]);
  });

  it("refuses rectangles outside the grid, single cells and bad numbers", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    await expect(
      mergeCompartments(t.db, box.id, {
        rowIdx: 1,
        colIdx: 1,
        rowSpan: 2,
        colSpan: 1,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      mergeCompartments(t.db, box.id, {
        rowIdx: 0,
        colIdx: 0,
        rowSpan: 1,
        colSpan: 1,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      mergeCompartments(t.db, box.id, {
        rowIdx: 0,
        colIdx: 0,
        rowSpan: 0,
        colSpan: 2,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      mergeCompartments(t.db, box.id, {
        rowIdx: -1,
        colIdx: 0,
        rowSpan: 2,
        colSpan: 2,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("refuses when a cell has no compartment", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    await deleteLocation(t.db, (await cell(box.id, "B2")).id);
    await expect(
      mergeCompartments(t.db, box.id, {
        rowIdx: 0,
        colIdx: 0,
        rowSpan: 2,
        colSpan: 2,
      }),
    ).rejects.toThrow(/no compartment at B2/);
  });

  it("refuses when a merged compartment reaches outside the rectangle", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 3 });
    await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 1,
      rowSpan: 1,
      colSpan: 2,
    });
    await expect(
      mergeCompartments(t.db, box.id, {
        rowIdx: 0,
        colIdx: 0,
        rowSpan: 1,
        colSpan: 2,
      }),
    ).rejects.toThrow(/B1-C1 reaches outside A1-B1/);
  });

  it("refuses something that is not a gridded box", async () => {
    const bin = await createLocation(t.db, { kind: "box", name: "Bin" });
    await expect(
      mergeCompartments(t.db, bin.id, {
        rowIdx: 0,
        colIdx: 0,
        rowSpan: 1,
        colSpan: 2,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      mergeCompartments(t.db, "00000000-0000-4000-8000-000000000000", {
        rowIdx: 0,
        colIdx: 0,
        rowSpan: 1,
        colSpan: 2,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("splitCompartment", () => {
  it("splits a compartment of the old kind (no hidden cells) into single cells, as it always did", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 3, cols: 3 });
    const a1 = await cell(box.id, "A1");
    const a1Code = (await getLocation(t.db, a1.id))?.code;
    const item = await stockIn(a1.id, 9);
    await mergeTheOldWay(box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 2,
    });
    const result = await splitCompartment(t.db, a1.id);
    const parts = result.compartments;
    expect(parts.map((p) => p.name)).toEqual(["A1", "B1", "A2", "B2"]);
    expect(parts[0]?.id).toBe(a1.id);
    expect(parts[0]?.code).toBe(a1Code);
    expect(parts.every((p) => p.rowSpan === 1 && p.colSpan === 1)).toBe(true);
    expect(new Set(parts.map((p) => p.code)).size).toBe(4);
    // Nothing was hidden, so the three other cells are new, with new codes.
    expect(result.restored).toEqual([]);
    expect(result.created.map((c) => c.name)).toEqual(["B1", "A2", "B2"]);
    expect(await compartmentNames(box.id)).toEqual([
      "A1",
      "B1",
      "C1",
      "A2",
      "B2",
      "C2",
      "A3",
      "B3",
      "C3",
    ]);
    const contents = await getContents(t.db, a1.id);
    expect(contents).toHaveLength(1);
    expect(contents[0]).toMatchObject({ itemId: item.id, qty: 9 });
    expect((await getBoxGrid(t.db, box.id)).uncovered).toEqual([]);
  });

  it("splits a 2 x 3 block in full", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 3 });
    const merged = await mergeCells(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 3,
    });
    const parts = await splitCells(t.db, merged.id);
    expect(parts).toHaveLength(6);
    expect(await compartmentNames(box.id)).toEqual([
      "A1",
      "B1",
      "C1",
      "A2",
      "B2",
      "C2",
    ]);
  });

  it("refuses a single cell and anything that is not a compartment", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    await expect(
      splitCompartment(t.db, (await cell(box.id, "A1")).id),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(splitCompartment(t.db, box.id)).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      splitCompartment(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("resizeBox", () => {
  it("grows by adding compartments for the new cells", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    const result = await resizeBox(t.db, box.id, { rows: 3, cols: 4 });
    expect(result.box.gridRows).toBe(3);
    expect(result.box.gridCols).toBe(4);
    expect(result.removed).toEqual([]);
    expect(result.added.map((a) => a.name)).toEqual([
      "C1",
      "D1",
      "C2",
      "D2",
      "A3",
      "B3",
      "C3",
      "D3",
    ]);
    expect(result.added.every((a) => a.code)).toBe(true);
    const grid = await getBoxGrid(t.db, box.id);
    expect(grid.compartments).toHaveLength(12);
    expect(grid.uncovered).toEqual([]);
  });

  it("grows around a merged compartment without touching it", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    const merged = await mergeCells(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 2,
    });
    await resizeBox(t.db, box.id, { rows: 2, cols: 3 });
    const grid = await getBoxGrid(t.db, box.id);
    expect(grid.compartments.map((c) => c.name)).toEqual(["A1-B2", "C1", "C2"]);
    expect(grid.compartments[0]?.id).toBe(merged.id);
  });

  it("shrinks when the removed cells are empty, deleting their compartments and codes", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 3, cols: 3 });
    await stockIn((await cell(box.id, "A1")).id, 2);
    const result = await resizeBox(t.db, box.id, { rows: 2, cols: 2 });
    expect(result.added).toEqual([]);
    expect(result.removed.map((r) => r.name)).toEqual([
      "C1",
      "C2",
      "A3",
      "B3",
      "C3",
    ]);
    expect(await compartmentNames(box.id)).toEqual(["A1", "B1", "A2", "B2"]);
    expect(await countRows(publicCodes)).toBe(5);
    expect((await getLocation(t.db, box.id))?.gridRows).toBe(2);
  });

  it("refuses to shrink over a stock row, even with quantity 0, naming the cell", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    await stockIn((await cell(box.id, "B2")).id, 0);
    const error = await resizeBox(t.db, box.id, { rows: 2, cols: 1 }).catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toContain("B2");
    // B1 is empty, so only B2 blocks:
    const named = error.details.compartments.map(
      (c: { name: string }) => c.name,
    );
    expect(named).toEqual(["B2"]);
    expect((await getLocation(t.db, box.id))?.gridCols).toBe(2);
    expect(await compartmentNames(box.id)).toHaveLength(4);
  });

  it("refuses to shrink over ledger history", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    const b1 = await cell(box.id, "B1");
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, b1.id, 4);
    await makeMovement(t.db, item.id, b1.id, -4);
    await t.db.delete(stock).where(eq(stock.locationId, b1.id));
    await expect(
      resizeBox(t.db, box.id, { rows: 2, cols: 1 }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await compartmentNames(box.id)).toHaveLength(4);
  });

  it("refuses to shrink through a merged compartment, but allows it when the merged one is fully removed or fully kept", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 4 });
    const merged = await mergeCells(t.db, box.id, {
      rowIdx: 0,
      colIdx: 1,
      rowSpan: 1,
      colSpan: 2,
    });
    await expect(resizeBox(t.db, box.id, { rows: 2, cols: 2 })).rejects.toThrow(
      /B1-C1 is merged across the new edge/,
    );
    expect((await getLocation(t.db, merged.id))?.colSpan).toBe(2);
    // Fully kept:
    await resizeBox(t.db, box.id, { rows: 2, cols: 3 });
    // Fully removed (rows shrink removes the row it sits in):
    const { box: box2 } = await createBox(t.db, {
      name: "B2",
      rows: 3,
      cols: 2,
    });
    await mergeCompartments(t.db, box2.id, {
      rowIdx: 2,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    const result = await resizeBox(t.db, box2.id, { rows: 2, cols: 2 });
    expect(result.removed.map((r) => r.name)).toEqual(["A3-B3"]);
  });

  it("changes rows and columns in opposite directions at once", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 3 });
    const result = await resizeBox(t.db, box.id, { rows: 3, cols: 2 });
    expect(result.removed.map((r) => r.name)).toEqual(["C1", "C2"]);
    expect(result.added.map((a) => a.name)).toEqual(["A3", "B3"]);
    expect(await compartmentNames(box.id)).toEqual([
      "A1",
      "B1",
      "A2",
      "B2",
      "A3",
      "B3",
    ]);
  });

  it("answers the size the box had just before, from under its lock", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 4, cols: 4 });
    const grown = await resizeBox(t.db, box.id, { rows: 5, cols: 5 });
    expect(grown.before).toEqual({ rows: 4, cols: 4 });
    // The same size: before is the size.
    const same = await resizeBox(t.db, box.id, { rows: 5, cols: 5 });
    expect(same.before).toEqual({ rows: 5, cols: 5 });
  });

  it("undoes a grow made on an out-of-date page to the size the box really had", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 4, cols: 4 });
    // Made smaller elsewhere; the page still shows 4 x 4.
    await resizeBox(t.db, box.id, { rows: 3, cols: 3 });
    const grown = await resizeBox(
      t.db,
      box.id,
      { rows: 5, cols: 5 },
      {
        expectRemoved: [],
      },
    );
    expect(grown.before).toEqual({ rows: 3, cols: 3 });
    const undone = await resizeBox(t.db, box.id, grown.before, {
      expectRemoved: grown.added.map((c) => c.id),
    });
    expect(undone.box).toMatchObject({ gridRows: 3, gridCols: 3 });
    expect(await compartmentNames(box.id)).toHaveLength(9);
  });

  it("does nothing at the same size and enforces the limits", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    const same = await resizeBox(t.db, box.id, { rows: 2, cols: 2 });
    expect(same.added).toEqual([]);
    expect(same.removed).toEqual([]);
    await expect(
      resizeBox(t.db, box.id, { rows: 13, cols: 2 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      resizeBox(t.db, box.id, { rows: 2, cols: 25 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      resizeBox(t.db, box.id, { rows: 0, cols: 2 }),
    ).rejects.toBeInstanceOf(ValidationError);
    const bin = await createLocation(t.db, { kind: "box", name: "Bin" });
    await expect(
      resizeBox(t.db, bin.id, { rows: 2, cols: 2 }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("updateLocation", () => {
  it("renames, edits notes and sort, and clears notes with null", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Garage" });
    const renamed = await updateLocation(t.db, room.id, {
      name: " Workshop ",
      notes: "cold",
      sort: 5,
    });
    expect(renamed).toMatchObject({ name: "Workshop", notes: "cold", sort: 5 });
    expect(renamed.code).toBe(room.code);
    const cleared = await updateLocation(t.db, room.id, { notes: null });
    expect(cleared.notes).toBeNull();
    expect(cleared.name).toBe("Workshop");
    expect(cleared.sort).toBe(5);
  });

  it("refuses a name a sibling already has, in any case, but allows changing case of itself", async () => {
    await createLocation(t.db, { kind: "room", name: "Garage" });
    const attic = await createLocation(t.db, { kind: "room", name: "Attic" });
    await expect(
      updateLocation(t.db, attic.id, { name: "GARAGE" }),
    ).rejects.toThrow(/already a place called "GARAGE"/);
    await expect(
      updateLocation(t.db, attic.id, { name: "ATTIC" }),
    ).resolves.toMatchObject({ name: "ATTIC" });
  });

  it("reports unknown places and bad values", async () => {
    await expect(
      updateLocation(t.db, "00000000-0000-4000-8000-000000000000", {
        name: "x",
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    const room = await createLocation(t.db, { kind: "room", name: "R" });
    await expect(
      updateLocation(t.db, room.id, { name: "" }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("renames a compartment", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const renamed = await updateLocation(t.db, a1.id, { name: "Screws" });
    expect(renamed.name).toBe("Screws");
    await expect(
      updateLocation(t.db, a1.id, { name: "b1" }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("moveLocation", () => {
  async function tree() {
    const office = await createLocation(t.db, { kind: "room", name: "Office" });
    const shelf = await createLocation(t.db, {
      parentId: office.id,
      kind: "shelf",
      name: "Shelf A",
    });
    const drawer = await createLocation(t.db, {
      parentId: shelf.id,
      kind: "drawer",
      name: "Drawer",
    });
    const garage = await createLocation(t.db, { kind: "room", name: "Garage" });
    return { office, shelf, drawer, garage };
  }

  it("moves a place and everything under it", async () => {
    const { shelf, drawer, garage } = await tree();
    const moved = await moveLocation(t.db, shelf.id, garage.id);
    expect(moved.parentId).toBe(garage.id);
    expect(formatPath(await getPath(t.db, drawer.id))).toBe(
      "Garage / Shelf A / Drawer",
    );
  });

  it("moves to the top level and back", async () => {
    const { shelf, office } = await tree();
    expect((await moveLocation(t.db, shelf.id, null)).parentId).toBeNull();
    expect((await moveLocation(t.db, shelf.id, office.id)).parentId).toBe(
      office.id,
    );
  });

  it("rejects moving under itself or its descendants", async () => {
    const { office, shelf, drawer } = await tree();
    await expect(moveLocation(t.db, office.id, office.id)).rejects.toThrow(
      /cannot go inside itself/,
    );
    await expect(
      moveLocation(t.db, office.id, drawer.id),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      moveLocation(t.db, shelf.id, drawer.id),
    ).rejects.toBeInstanceOf(ConflictError);
    expect((await getLocation(t.db, office.id))?.parentId).toBeNull();
  });

  it("does nothing when the parent is unchanged", async () => {
    const { shelf, office } = await tree();
    const same = await moveLocation(t.db, shelf.id, office.id);
    expect(same.id).toBe(shelf.id);
    expect(same.parentId).toBe(office.id);
  });

  it("keeps a compartment in its box", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    const other = await createBox(t.db, { name: "C", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    await expect(moveLocation(t.db, a1.id, other.box.id)).rejects.toThrow(
      /cannot leave its box/,
    );
    await expect(moveLocation(t.db, a1.id, null)).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(moveLocation(t.db, a1.id, box.id)).resolves.toMatchObject({
      parentId: box.id,
    });
  });

  it("refuses a destination that already has that name, and a compartment or gridded box as parent", async () => {
    const { shelf, office, garage } = await tree();
    await createLocation(t.db, {
      parentId: garage.id,
      kind: "shelf",
      name: "shelf a",
    });
    await expect(
      moveLocation(t.db, shelf.id, garage.id),
    ).rejects.toBeInstanceOf(ConflictError);
    expect((await getLocation(t.db, shelf.id))?.parentId).toBe(office.id);
    const { box, compartments } = await createBox(t.db, {
      name: "B",
      rows: 1,
      cols: 2,
    });
    await expect(
      moveLocation(t.db, shelf.id, compartments[0]?.id ?? ""),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(moveLocation(t.db, shelf.id, box.id)).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it("moves a box with its compartments", async () => {
    const { garage } = await tree();
    const { box } = await createBox(t.db, { name: "Box 01", rows: 1, cols: 2 });
    await moveLocation(t.db, box.id, garage.id);
    const b1 = await cell(box.id, "B1");
    expect(formatPath(await getPath(t.db, b1.id))).toBe("Garage / Box 01 / B1");
  });

  it("reports unknown places", async () => {
    const { shelf } = await tree();
    await expect(
      moveLocation(t.db, shelf.id, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      moveLocation(t.db, "00000000-0000-4000-8000-000000000000", null),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("archiveLocation and unarchiveLocation", () => {
  it("archives an empty place and brings it back", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Attic" });
    const archived = await archiveLocation(t.db, room.id);
    expect(archived.archivedAt).toBeInstanceOf(Date);
    const again = await archiveLocation(t.db, room.id);
    expect(again.archivedAt?.getTime()).toBe(archived.archivedAt?.getTime());
    const back = await unarchiveLocation(t.db, room.id);
    expect(back.archivedAt).toBeNull();
    expect((await unarchiveLocation(t.db, room.id)).archivedAt).toBeNull();
  });

  it("is refused while anything in the subtree holds stock, naming where", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const { box } = await createBox(t.db, {
      parentId: room.id,
      name: "Box 01",
      rows: 2,
      cols: 2,
    });
    await stockIn((await cell(box.id, "B2")).id, 5);
    const error = await archiveLocation(t.db, room.id).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toContain("Office / Box 01 / B2");
    // Office itself holds nothing: it is the place inside it that does.
    expect(error.message).toBe(
      'Cannot archive "Office": 1 place in it holds stock (Office / Box 01 / B2). Move the stock out first.',
    );
    expect((await getLocation(t.db, room.id))?.archivedAt).toBeNull();
    await expect(archiveLocation(t.db, box.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("lists the places in details in the order the message names them", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const zeta = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Zeta",
    });
    const alpha = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Alpha",
    });
    const mid = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Mid",
    });
    await stockIn(zeta.id, 1);
    await stockIn(alpha.id, 1);
    await stockIn(mid.id, 1);
    await stockIn(room.id, 1);
    const error = await archiveLocation(t.db, room.id).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toBe(
      'Cannot archive "Office": it holds stock, and 3 places in it hold stock (Office / Alpha; Office / Mid; Office / Zeta). Move the stock out first.',
    );
    expect(error.details).toEqual({
      locations: [room.id, alpha.id, mid.id, zeta.id],
    });
  });

  it("is allowed when the subtree only has empty (quantity 0) stock rows", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const shelf = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Shelf",
    });
    await stockIn(shelf.id, 0);
    await expect(archiveLocation(t.db, room.id)).resolves.toMatchObject({
      archivedAt: expect.any(Date),
    });
  });

  it("hides the place and what is under it from the tree and from children and search", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Shelf A",
    });
    await archiveLocation(t.db, room.id);
    expect(await getTree(t.db)).toEqual([]);
    expect(await listChildren(t.db, null)).toEqual([]);
    expect(await searchLocations(t.db, "shelf")).toEqual([]);
    const withArchived = await getTree(t.db, { includeArchived: true });
    expect(withArchived).toHaveLength(1);
    expect(withArchived[0]?.archived).toBe(true);
    expect(withArchived[0]?.children[0]?.name).toBe("Shelf A");
    expect(
      await listChildren(t.db, null, { includeArchived: true }),
    ).toHaveLength(1);
    expect(
      await searchLocations(t.db, "shelf", { includeArchived: true }),
    ).toHaveLength(1);
  });

  it("will not unarchive under an archived parent", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const shelf = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Shelf",
    });
    await archiveLocation(t.db, shelf.id);
    await archiveLocation(t.db, room.id);
    await expect(unarchiveLocation(t.db, shelf.id)).rejects.toThrow(
      /"Office" is archived/,
    );
    await unarchiveLocation(t.db, room.id);
    await expect(unarchiveLocation(t.db, shelf.id)).resolves.toMatchObject({
      archivedAt: null,
    });
  });

  it("refuses to archive a compartment", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    await expect(
      archiveLocation(t.db, (await cell(box.id, "A1")).id),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("getRemovalState", () => {
  /** Stock an item at a place and return it. */
  const hold = (locationId: string, qty: number) => stockIn(locationId, qty);

  it("says an empty shelf can be deleted or archived, and both work", async () => {
    const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf" });
    const state = await getRemovalState(t.db, shelf.id);
    expect(state).toMatchObject({
      canDelete: true,
      canArchive: true,
      next: "delete",
      own: null,
      inside: { total: 0, shown: [], ids: [] },
      stockOnHand: { here: false, inside: false },
      sentences: { why: null, refusal: null },
    });
    expect(state.sentences.delete).toMatch(/^Delete removes it/);
    expect(state.sentences.archive).toMatch(/^Archive hides it/);
    await expect(archiveLocation(t.db, shelf.id)).resolves.toBeDefined();
    await expect(deleteLocation(t.db, shelf.id)).resolves.toEqual({
      deleted: 1,
    });
  });

  it("a room with a stocked descendant: stock is inside, move it out, then archive", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const shelf = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Shelf A",
    });
    const item = await hold(shelf.id, 4);
    const state = await getRemovalState(t.db, room.id);
    expect(state).toMatchObject({
      canDelete: false,
      canArchive: false,
      own: null,
      stockOnHand: { here: false, inside: true },
      next: "move-stock",
    });
    expect(state.inside.total).toBe(1);
    expect(state.inside.shown[0]).toMatchObject({
      path: "Office / Shelf A",
      onHand: true,
      history: true,
    });
    // The place itself is not counted among the places inside it.
    expect(state.sentences.refusal).toBe(
      'Cannot delete "Office": 1 place in it holds stock and has stock history (Office / Shelf A). Move the stock out first, then archive it.',
    );
    expect(state.sentences.archive).toBe(
      "Something inside Office holds stock, so it cannot be archived. Move that stock out first.",
    );
    const error = await deleteLocation(t.db, room.id).catch((e) => e);
    expect(error.message).toBe(state.sentences.refusal);
    expect(error.details).toMatchObject({
      archive: false,
      next: "move-stock",
      stockOnHand: true,
      locations: [shelf.id],
    });
    await expect(archiveLocation(t.db, room.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    // Do what it says: move the stock out, archive; the history stays.
    const other = await createLocation(t.db, { kind: "shelf", name: "Other" });
    await moveStock(
      t.db,
      {
        itemId: item.id,
        fromLocationId: shelf.id,
        toLocationId: other.id,
        quantity: 4,
        removeEmptySource: true,
      },
      "user:test",
    );
    const after = await getRemovalState(t.db, room.id);
    expect(after).toMatchObject({ canArchive: true, next: "archive" });
    expect(after.sentences.refusal).not.toMatch(/holds stock/);
    await archiveLocation(t.db, room.id);
    const archived = await getRemovalState(t.db, room.id);
    expect(archived).toMatchObject({
      archived: true,
      canArchive: false,
      canDelete: false,
      next: "none",
    });
    await expect(deleteLocation(t.db, room.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("a box with stock in a compartment: not archivable, then archive after the stock leaves", async () => {
    const { box } = await createBox(t.db, { name: "Box 01", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const item = await hold(a1.id, 3);
    const state = await getRemovalState(t.db, box.id);
    expect(state).toMatchObject({
      canDelete: false,
      canArchive: false,
      next: "move-stock",
      stockOnHand: { here: false, inside: true },
    });
    expect(state.sentences.archive).toBe(
      "Something inside Box 01 holds stock, so it cannot be archived. Move that stock out first.",
    );
    expect(state.sentences.delete).toMatch(
      /^Box 01 cannot be deleted because 1 place in it holds stock/,
    );
    await makeMovement(t.db, item.id, a1.id, -3);
    expect(await getRemovalState(t.db, box.id)).toMatchObject({
      canArchive: true,
      next: "archive",
    });
    await expect(archiveLocation(t.db, box.id)).resolves.toBeDefined();
  });

  it("a box with history only: archive works, delete never", async () => {
    const { box } = await createBox(t.db, { name: "Box 02", rows: 1, cols: 2 });
    await usedAndEmptied((await cell(box.id, "A1")).id);
    const state = await getRemovalState(t.db, box.id);
    expect(state).toMatchObject({
      canDelete: false,
      canArchive: true,
      next: "archive",
      stockOnHand: { here: false, inside: false },
    });
    expect(state.sentences.refusal).toBe(
      'Cannot delete "Box 02": 1 place in it has stock history (Box 02 / A1). Archive it instead.',
    );
    await expect(deleteLocation(t.db, box.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(archiveLocation(t.db, box.id)).resolves.toBeDefined();
  });

  it("a compartment with stock: move it out; it stays in its box", async () => {
    const { box } = await createBox(t.db, { name: "Box 03", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const item = await hold(a1.id, 2);
    const state = await getRemovalState(t.db, a1.id);
    expect(state).toMatchObject({
      canDelete: false,
      canArchive: false,
      next: "move-stock",
      stockOnHand: { here: true, inside: false },
    });
    expect(state.sentences.why).toBe("it holds stock and has stock history");
    expect(state.sentences.advice).toBe(
      "Move the stock out first. A compartment that has been used stays part of its box and can be left empty.",
    );
    expect(state.sentences.archive).toMatch(/archived with its box/);
    await makeMovement(t.db, item.id, a1.id, -2);
    const after = await getRemovalState(t.db, a1.id);
    expect(after.next).toBe("stays");
    expect(after.sentences.advice).toMatch(/The whole box can be archived\.$/);
    await expect(archiveLocation(t.db, box.id)).resolves.toBeDefined();
  });

  it("a compartment with history only: it stays, the whole box can be archived", async () => {
    const { box } = await createBox(t.db, { name: "Box 04", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    await usedAndEmptied(a1.id);
    const state = await getRemovalState(t.db, a1.id);
    expect(state).toMatchObject({
      canDelete: false,
      canArchive: false,
      next: "stays",
    });
    expect(state.sentences.refusal).toBe(
      'Cannot delete "A1": it has stock history. A compartment that has been used stays part of its box and can be left empty. The whole box can be archived.',
    );
    await expect(archiveLocation(t.db, box.id)).resolves.toBeDefined();
  });

  it("a shelf with only an assigned item: take it off, then delete works", async () => {
    const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf" });
    const item = await hold(shelf.id, 0);
    const state = await getRemovalState(t.db, shelf.id);
    expect(state).toMatchObject({
      canDelete: false,
      canArchive: true,
      next: "unassign",
      assignedItems: 1,
      own: { assigned: true, onHand: false, history: false, check: false },
    });
    expect(state.sentences.why).toBe("it has an item assigned to it");
    expect(state.sentences.why).not.toMatch(/holds stock|history/);
    expect(state.sentences.advice).toBe(
      "Move the item assigned to it to another place first, then it can be deleted. Or archive it instead.",
    );
    await unassignLocation(t.db, item.id, shelf.id);
    expect(await getRemovalState(t.db, shelf.id)).toMatchObject({
      canDelete: true,
      next: "delete",
    });
    await expect(deleteLocation(t.db, shelf.id)).resolves.toEqual({
      deleted: 1,
    });
  });

  it("an assigned item on a place inside is named as inside, and the alternative archive works", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const shelf = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Shelf",
    });
    await hold(shelf.id, 0);
    const state = await getRemovalState(t.db, room.id);
    expect(state.next).toBe("unassign");
    expect(state.sentences.advice).toBe(
      "Move the item assigned to a place inside it to another place first, then it can be deleted. Or archive it instead.",
    );
    await expect(archiveLocation(t.db, room.id)).resolves.toBeDefined();
  });

  it("an assigned item together with history inside: taking it off is not enough, so archive", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const a = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "A",
    });
    const b = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "B",
    });
    await hold(a.id, 0);
    await usedAndEmptied(b.id);
    const state = await getRemovalState(t.db, room.id);
    expect(state.next).toBe("archive");
    expect(state.sentences.refusal).toBe(
      'Cannot delete "Office": 2 places in it have an item assigned to them or have stock history (Office / A; Office / B). Archive it instead.',
    );
  });

  it("names every reason found when the places inside differ", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const [a, b, c] = await Promise.all(
      ["A", "B", "C"].map((name) =>
        createLocation(t.db, { parentId: room.id, kind: "shelf", name }),
      ),
    );
    if (!a || !b || !c) throw new Error("no shelves");
    await hold(a.id, 2);
    await usedAndEmptied(b.id);
    await hold(c.id, 0);
    const state = await getRemovalState(t.db, room.id);
    expect(state.sentences.why).toBe(
      "3 places in it hold stock, have stock history or have an item assigned to them (Office / A; Office / B; Office / C)",
    );
    expect(state.next).toBe("move-stock");
  });

  it("a shelf with only an abandoned stock check: archive, never delete", async () => {
    const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf" });
    await t.db
      .insert(stockChecks)
      .values({ scopeLocationId: shelf.id, status: "abandoned" });
    const state = await getRemovalState(t.db, shelf.id);
    expect(state).toMatchObject({
      canDelete: false,
      canArchive: true,
      next: "archive",
      own: { assigned: false, onHand: false, history: false, check: true },
    });
    expect(state.sentences.refusal).toBe(
      'Cannot delete "Shelf": it has a stock check. Archive it instead.',
    );
    await expect(deleteLocation(t.db, shelf.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(archiveLocation(t.db, shelf.id)).resolves.toBeDefined();
  });

  it("puts the place's own reasons first, then the places inside it", async () => {
    const { box } = await createBox(t.db, { name: "Box 05", rows: 1, cols: 2 });
    await t.db
      .insert(stockChecks)
      .values({ scopeLocationId: box.id, status: "committed" });
    await usedAndEmptied((await cell(box.id, "A1")).id);
    const state = await getRemovalState(t.db, box.id);
    expect(state.own).toMatchObject({ check: true, history: false });
    expect(state.inside.total).toBe(1);
    expect(state.sentences.why).toBe(
      "it has a stock check, and 1 place in it has stock history (Box 05 / A1)",
    );
    expect(state.sentences.refusal).toBe(
      'Cannot delete "Box 05": it has a stock check, and 1 place in it has stock history (Box 05 / A1). Archive it instead.',
    );
  });

  it("lists the first five places inside by path and counts them all", async () => {
    const { box } = await createBox(t.db, { name: "Box 06", rows: 1, cols: 7 });
    for (const name of ["A1", "B1", "C1", "D1", "E1", "F1", "G1"]) {
      await usedAndEmptied((await cell(box.id, name)).id);
    }
    const state = await getRemovalState(t.db, box.id);
    expect(state.inside.total).toBe(7);
    expect(state.inside.shown.map((b) => b.path)).toEqual([
      "Box 06 / A1",
      "Box 06 / B1",
      "Box 06 / C1",
      "Box 06 / D1",
      "Box 06 / E1",
    ]);
    expect(state.inside.ids).toHaveLength(7);
    expect(state.sentences.why).toBe(
      "7 places in it have stock history (Box 06 / A1; Box 06 / B1; Box 06 / C1; Box 06 / D1; Box 06 / E1; ...)",
    );
  });

  it("says holds stock only for a quantity above 0", async () => {
    const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf" });
    await hold(shelf.id, 0);
    await hold(shelf.id, 3);
    const state = await getRemovalState(t.db, shelf.id);
    expect(state.own).toMatchObject({ onHand: true, assigned: true });
    expect(state.sentences.why).toBe("it holds stock and has stock history");
    expect(state.assignedItems).toBe(1);
  });

  it("is not found for an unknown place", async () => {
    await expect(
      getRemovalState(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("an archived place with only an assigned item can still be deleted after taking it off", async () => {
    const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf" });
    const item = await hold(shelf.id, 0);
    await archiveLocation(t.db, shelf.id);
    const state = await getRemovalState(t.db, shelf.id);
    expect(state).toMatchObject({
      archived: true,
      canArchive: false,
      next: "unassign",
    });
    expect(state.sentences.advice).not.toMatch(/archive it instead/i);
    await unassignLocation(t.db, item.id, shelf.id);
    await expect(deleteLocation(t.db, shelf.id)).resolves.toEqual({
      deleted: 1,
    });
  });
});

describe("deleteLocation", () => {
  it("deletes a whole empty subtree with its codes", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    await createBox(t.db, { parentId: room.id, name: "Box", rows: 2, cols: 2 });
    await createLocation(t.db, { kind: "room", name: "Other" });
    const result = await deleteLocation(t.db, room.id);
    expect(result.deleted).toBe(1 + 1 + 4);
    expect(await countRows(locations)).toBe(1);
    expect(await countRows(publicCodes)).toBe(1);
  });

  it("is refused when anything in the subtree has a stock row, even quantity 0, and says to archive", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const shelf = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Shelf",
    });
    await stockIn(shelf.id, 0);
    const error = await deleteLocation(t.db, room.id).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toMatch(/archive it instead/i);
    expect(error.message).toContain("has an item assigned to it");
    expect(error.message).not.toMatch(/holds? stock/);
    expect(error.details.archive).toBe(true);
    expect(await countRows(locations)).toBe(2);
    // The advice works.
    await expect(archiveLocation(t.db, room.id)).resolves.toMatchObject({
      archivedAt: expect.any(Date),
    });
  });

  it("does not send the owner round in a circle when stock is on hand", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const shelf = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Shelf",
    });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, shelf.id, 4);
    const error = await deleteLocation(t.db, room.id).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toMatch(/move the stock out first, then archive it/i);
    expect(error.message).not.toMatch(/archive it instead/i);
    expect(error.details.archive).toBe(false);
    // The advice holds: archiving is refused now...
    await expect(archiveLocation(t.db, room.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    // ...and works once the stock is gone, though the history still blocks a delete.
    await makeMovement(t.db, item.id, shelf.id, -4);
    const again = await deleteLocation(t.db, room.id).catch((e) => e);
    expect(again.details.archive).toBe(true);
    expect(again.message).toMatch(/archive it instead/i);
    await archiveLocation(t.db, room.id);
  });

  it("is refused when there is only ledger history", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, room.id, 3);
    await makeMovement(t.db, item.id, room.id, -3);
    await t.db.delete(stock).where(eq(stock.locationId, room.id));
    const error = await deleteLocation(t.db, room.id).catch((e) => e);
    expect(error.message).toMatch(/archive it instead/i);
    expect(error.message).toContain("it has stock history");
    expect(error.details.archive).toBe(true);
    expect(await countRows(locations)).toBe(1);
    await expect(archiveLocation(t.db, room.id)).resolves.toMatchObject({
      archivedAt: expect.any(Date),
    });
  });

  it("names the thing itself when it is the only occupied place, in correct English", async () => {
    const { box } = await createBox(t.db, { name: "Box 03", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, a1.id, 4);
    const error = await deleteLocation(t.db, a1.id).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toMatch(/^Cannot delete "A1": it holds stock and/);
    expect(error.message).toContain("it holds stock and has stock history");
    expect(error.message).not.toMatch(/a place in it/);
    // A compartment is never archived by itself, so do not say so.
    expect(error.message).not.toMatch(/archive it/i);
    expect(error.message).toMatch(/Move the stock out first/);
    expect(error.message).toMatch(
      /stays part of its box and can be left empty/,
    );
    expect(error.details.archive).toBe(false);
    await expect(archiveLocation(t.db, box.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    // Do what it says: move the stock out, and the box can be archived.
    await makeMovement(t.db, item.id, a1.id, -4);
    await expect(archiveLocation(t.db, box.id)).resolves.toMatchObject({
      archivedAt: expect.any(Date),
    });
  });

  it("says how many places hold stock, with the right verb", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const { box } = await createBox(t.db, {
      parentId: room.id,
      name: "Box 03",
      rows: 1,
      cols: 3,
    });
    await stockIn((await cell(box.id, "A1")).id, 2);
    const one = await deleteLocation(t.db, box.id).catch((e) => e);
    expect(one.message).toMatch(
      /^Cannot delete "Box 03": 1 place in it holds stock and has stock history \(Office \/ Box 03 \/ A1\)\./,
    );
    expect(one.message).toMatch(/Move the stock out first, then archive it\.$/);
    expect(one.details.archive).toBe(false);

    await stockIn((await cell(box.id, "B1")).id, 2);
    const two = await deleteLocation(t.db, box.id).catch((e) => e);
    expect(two.message).toMatch(
      /^Cannot delete "Box 03": 2 places in it hold stock and have stock history \(/,
    );
    expect(two.message).toContain(
      "(Office / Box 03 / A1; Office / Box 03 / B1)",
    );
    expect(two.message).not.toMatch(/a place in it hold/);
    expect(two.details.archive).toBe(false);
    // Archiving is refused too, as the message implies.
    await expect(archiveLocation(t.db, box.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("tells a box with stock to move it out, then archive it, and that works", async () => {
    const { box } = await createBox(t.db, { name: "Box 04", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, a1.id, 3);
    const error = await deleteLocation(t.db, box.id).catch((e) => e);
    expect(error.message).toMatch(
      /Move the stock out first, then archive it\.$/,
    );
    expect(error.details.archive).toBe(false);
    await expect(archiveLocation(t.db, box.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    await makeMovement(t.db, item.id, a1.id, -3);
    await expect(archiveLocation(t.db, box.id)).resolves.toMatchObject({
      archivedAt: expect.any(Date),
    });
  });

  it("tells a used compartment with no stock that it stays in its box and the box can be archived", async () => {
    const { box } = await createBox(t.db, { name: "Box 05", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    await usedAndEmptied(a1.id);
    const error = await deleteLocation(t.db, a1.id).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toBe(
      'Cannot delete "A1": it has stock history. A compartment that has been used stays part of its box and can be left empty. The whole box can be archived.',
    );
    expect(error.details.archive).toBe(false);
    await expect(archiveLocation(t.db, box.id)).resolves.toMatchObject({
      archivedAt: expect.any(Date),
    });
  });

  it("tells a compartment with only an assigned item to take it off, and one with only a check that it stays", async () => {
    const { box } = await createBox(t.db, { name: "Box 06", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    await stockIn(a1.id, 0);
    const assigned = await deleteLocation(t.db, a1.id).catch((e) => e);
    // Taking the item off would make it deletable, so it is not told it stays.
    expect(assigned.message).toBe(
      'Cannot delete "A1": it has an item assigned to it. Move the item assigned to it to another place first, then it can be deleted.',
    );
    expect(assigned.details.archive).toBe(false);
    expect(assigned.details.next).toBe("unassign");

    const b1 = await cell(box.id, "B1");
    await t.db
      .insert(stockChecks)
      .values({ scopeLocationId: b1.id, status: "committed" });
    const checked = await deleteLocation(t.db, b1.id).catch((e) => e);
    expect(checked.message).toMatch(
      /^Cannot delete "B1": it has a stock check\. A compartment that has been used stays part of its box and can be left empty\. The whole box can be archived\.$/,
    );
    await expect(archiveLocation(t.db, box.id)).resolves.toMatchObject({
      archivedAt: expect.any(Date),
    });
  });

  it("says to empty the box first when a used compartment's box holds stock elsewhere", async () => {
    const { box } = await createBox(t.db, { name: "Box 07", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    await usedAndEmptied(a1.id);
    const b1 = await cell(box.id, "B1");
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, b1.id, 2);
    const error = await deleteLocation(t.db, a1.id).catch((e) => e);
    expect(error.message).toBe(
      'Cannot delete "A1": it has stock history. A compartment that has been used stays part of its box and can be left empty. To archive the whole box, empty it first.',
    );
    expect(error.details.archive).toBe(false);
    await expect(archiveLocation(t.db, box.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    await makeMovement(t.db, item.id, b1.id, -2);
    await expect(archiveLocation(t.db, box.id)).resolves.toMatchObject({
      archivedAt: expect.any(Date),
    });
  });

  it("deletes a single compartment, leaving an uncovered cell", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    await deleteLocation(t.db, (await cell(box.id, "B1")).id);
    expect((await getBoxGrid(t.db, box.id)).uncovered).toEqual([
      { rowIdx: 0, colIdx: 1 },
    ]);
  });

  it("reports unknown places", async () => {
    await expect(
      deleteLocation(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("paths and lookups", () => {
  async function office() {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const shelf = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Shelf A",
    });
    const { box } = await createBox(t.db, {
      parentId: shelf.id,
      name: "Box 01",
      rows: 2,
      cols: 2,
    });
    return { room, shelf, box, b2: await cell(box.id, "B2") };
  }

  it("formats a path for display", async () => {
    const { b2 } = await office();
    const path = await getPath(t.db, b2.id);
    expect(path.map((p) => p.name)).toEqual([
      "Office",
      "Shelf A",
      "Box 01",
      "B2",
    ]);
    expect(path.map((p) => p.kind)).toEqual([
      "room",
      "shelf",
      "box",
      "compartment",
    ]);
    expect(path.every((p) => p.code)).toBe(true);
    expect(formatPath(path)).toBe("Office / Shelf A / Box 01 / B2");
    expect(formatPath).toBe(formatPathFromLib);
  });

  it("getPath of a top-level place is just that place, and of a missing one is not found", async () => {
    const { room } = await office();
    expect((await getPath(t.db, room.id)).map((p) => p.name)).toEqual([
      "Office",
    ]);
    await expect(
      getPath(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(getPath(t.db, "not-a-uuid")).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("finds a location by id or by code with its ancestors", async () => {
    const { b2, box } = await office();
    const byId = await getLocation(t.db, b2.id);
    expect(byId?.name).toBe("B2");
    expect(byId?.pathText).toBe("Office / Shelf A / Box 01 / B2");
    expect(byId?.ancestors.map((a) => a.name)).toEqual([
      "Office",
      "Shelf A",
      "Box 01",
    ]);
    expect(byId?.path.at(-1)?.id).toBe(b2.id);
    const code = byId?.code ?? "";
    const forgiving = `${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase();
    expect((await getLocation(t.db, forgiving))?.id).toBe(b2.id);
    expect((await getLocation(t.db, code))?.id).toBe(b2.id);
    expect((await getLocation(t.db, box.id))?.gridRows).toBe(2);
  });

  it("returns null for an unknown id, code or nonsense", async () => {
    await office();
    expect(
      await getLocation(t.db, "00000000-0000-4000-8000-000000000000"),
    ).toBeNull();
    expect(await getLocation(t.db, "ZZZZZZ")).toBeNull();
    expect(await getLocation(t.db, "hello world")).toBeNull();
    expect(await getLocation(t.db, "")).toBeNull();
  });

  it("lists children in sort, then name order, without the archived", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Garage" });
    await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "banana",
      sort: 1,
    });
    await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Cherry",
      sort: 0,
    });
    await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "apple",
      sort: 1,
    });
    const gone = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Gone",
    });
    await archiveLocation(t.db, gone.id);
    const kids = await listChildren(t.db, room.id);
    expect(kids.map((k) => k.name)).toEqual(["Cherry", "apple", "banana"]);
    expect(kids.every((k) => k.code)).toBe(true);
    expect((await listChildren(t.db, null)).map((k) => k.name)).toEqual([
      "Garage",
    ]);
  });

  it("lists a box's compartments in grid order", async () => {
    const { box } = await office();
    expect((await listChildren(t.db, box.id)).map((c) => c.name)).toEqual([
      "A1",
      "B1",
      "A2",
      "B2",
    ]);
  });
});

describe("findPlaceForNewItem", () => {
  async function office() {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const { box } = await createBox(t.db, {
      parentId: room.id,
      name: "Box 01",
      rows: 2,
      cols: 2,
    });
    return { room, box, c2: await cell(box.id, "B2") };
  }

  it("finds a place by its code, in any case, or by its id, with its path", async () => {
    const { c2 } = await office();
    const code = (await getLocation(t.db, c2.id))?.code ?? "";
    expect(code).not.toBe("");
    for (const input of [code, code.toLowerCase(), ` ${code} `, c2.id]) {
      expect(await findPlaceForNewItem(t.db, input)).toEqual({
        id: c2.id,
        code,
        path: "Office / Box 01 / B2",
      });
    }
  });

  it("is null for nothing, a blank, an unknown code or an unknown id", async () => {
    await office();
    for (const input of [
      undefined,
      null,
      "",
      "   ",
      "ZZZZZZ",
      "not a code",
      "00000000-0000-4000-8000-000000000000",
    ]) {
      expect(await findPlaceForNewItem(t.db, input)).toBeNull();
    }
  });

  it("is null for an archived place and for one inside an archived place", async () => {
    const { room, box, c2 } = await office();
    expect(await findPlaceForNewItem(t.db, c2.id)).not.toBeNull();
    await archiveLocation(t.db, room.id);
    expect(await findPlaceForNewItem(t.db, room.id)).toBeNull();
    expect(await findPlaceForNewItem(t.db, box.id)).toBeNull();
    expect(await findPlaceForNewItem(t.db, c2.id)).toBeNull();
    await unarchiveLocation(t.db, room.id);
    expect(await findPlaceForNewItem(t.db, c2.id)).not.toBeNull();
  });
});

describe("getTree", () => {
  it("aggregates items, quantity and low or out counts per subtree from hand-built data", async () => {
    const office = await createLocation(t.db, { kind: "room", name: "Office" });
    const shelf = await createLocation(t.db, {
      parentId: office.id,
      kind: "shelf",
      name: "Shelf A",
    });
    const { box } = await createBox(t.db, {
      parentId: shelf.id,
      name: "Box 01",
      rows: 2,
      cols: 2,
    });
    const garage = await createLocation(t.db, { kind: "room", name: "Garage" });
    const cabinet = await createLocation(t.db, {
      parentId: garage.id,
      kind: "cabinet",
      name: "Cabinet",
    });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const b2 = await cell(box.id, "B2");

    const bolts = await makeItem(t.db, { name: "Bolts", minQty: 10 });
    const nuts = await makeItem(t.db, { name: "Nuts", minQty: 5 });
    const washers = await makeItem(t.db, { name: "Washers" });
    const drill = await makeItem(t.db, { name: "Drill", kind: "tool" });
    await makeMovement(t.db, bolts.id, a1.id, 4); // low in A1
    await makeMovement(t.db, washers.id, a1.id, 7);
    await t.db
      .insert(stock)
      .values({ itemId: nuts.id, locationId: b1.id, qty: 0 }); // out
    await makeMovement(t.db, washers.id, b2.id, 3);
    await makeMovement(t.db, bolts.id, shelf.id, 20); // plenty on the shelf itself
    await makeMovement(t.db, drill.id, cabinet.id, 1);

    const roots = await getTree(t.db);
    expect(roots.map((r) => r.name)).toEqual(["Garage", "Office"]);
    const search = (
      nodes: typeof roots,
      name: string,
    ): (typeof roots)[number] | undefined => {
      for (const n of nodes) {
        if (n.name === name) return n;
        const inner = search(n.children, name);
        if (inner) return inner;
      }
      return undefined;
    };
    const find = (nodes: typeof roots, name: string) => {
      const found = search(nodes, name);
      if (!found) throw new Error(`missing ${name}`);
      return found;
    };
    const summary = (name: string) => {
      const n = find(roots, name);
      return [n.itemCount, n.totalQty, n.lowOrOutCount, n.outCount];
    };
    // Bolts are 4 in A1 but 24 in all (20 on the shelf), above the minimum of
    // 10: the item is not low, so A1 counts none.
    expect(summary("A1")).toEqual([2, 11, 0, 0]);
    expect(summary("B1")).toEqual([1, 0, 1, 1]);
    expect(summary("B2")).toEqual([1, 3, 0, 0]);
    expect(summary("A2")).toEqual([0, 0, 0, 0]);
    expect(summary("Box 01")).toEqual([3, 14, 1, 1]);
    // On the shelf, bolts are 4 + 20 = 24, above the minimum of 10.
    expect(summary("Shelf A")).toEqual([3, 34, 1, 1]);
    expect(summary("Office")).toEqual([3, 34, 1, 1]);
    expect(summary("Cabinet")).toEqual([1, 1, 0, 0]);
    expect(summary("Garage")).toEqual([1, 1, 0, 0]);

    const boxNode = find(roots, "Box 01");
    expect(boxNode.gridRows).toBe(2);
    expect(boxNode.children.map((c) => c.name)).toEqual([
      "A1",
      "B1",
      "A2",
      "B2",
    ]);
    expect(boxNode.code).toBe(box.code);
    expect(boxNode.parentId).toBe(shelf.id);
  });

  it("returns each place's notes, null when it has none", async () => {
    const room = await createLocation(t.db, {
      kind: "room",
      name: "Office",
      notes: "Where the work happens",
    });
    const { box } = await createBox(t.db, {
      parentId: room.id,
      name: "Box 01",
      rows: 1,
      cols: 2,
      notes: "Screws & Nuts\nSorted by size",
    });
    const roots = await getTree(t.db);
    const office = roots.find((n) => n.id === room.id);
    expect(office?.notes).toBe("Where the work happens");
    const boxNode = office?.children.find((n) => n.id === box.id);
    expect(boxNode?.notes).toBe("Screws & Nuts\nSorted by size");
    // The compartments carry the field too, empty here.
    expect(boxNode?.children.map((c) => c.notes)).toEqual([null, null]);
  });

  it("uses one query, not one per node", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    await createBox(t.db, { parentId: room.id, name: "Box", rows: 3, cols: 3 });
    const execute = vi.spyOn(t.db, "execute");
    const select = vi.spyOn(t.db, "select");
    try {
      await getTree(t.db);
      expect(execute).toHaveBeenCalledTimes(1);
      expect(select).not.toHaveBeenCalled();
    } finally {
      execute.mockRestore();
      select.mockRestore();
    }
  });

  it("counts an item once however many places in the subtree hold it", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const a = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "A",
    });
    const b = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "B",
    });
    const item = await makeItem(t.db, { minQty: 5 });
    await makeMovement(t.db, item.id, a.id, 3);
    await makeMovement(t.db, item.id, b.id, 4);
    const [root] = await getTree(t.db);
    expect([root?.itemCount, root?.totalQty, root?.lowOrOutCount]).toEqual([
      1, 7, 0,
    ]);
  });

  it("judges an item on its total in all places, not on the part held in a subtree", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const { box: one } = await createBox(t.db, {
      parentId: room.id,
      name: "Box 01",
      rows: 1,
      cols: 2,
    });
    const { box: two } = await createBox(t.db, {
      parentId: room.id,
      name: "Box 02",
      rows: 1,
      cols: 1,
    });
    // Heat-set inserts: 132 in one box, 10 in the other, minimum 20.
    const inserts = await makeItem(t.db, { name: "Insert", minQty: 20 });
    await makeMovement(t.db, inserts.id, (await cell(one.id, "B1")).id, 132);
    await makeMovement(t.db, inserts.id, (await cell(two.id, "A1")).id, 10);
    // Washers: 3 here, 2 in all, minimum 5: low everywhere it is held.
    const washers = await makeItem(t.db, { name: "Washers", minQty: 5 });
    await makeMovement(t.db, washers.id, (await cell(two.id, "A1")).id, 3);
    await makeMovement(t.db, washers.id, (await cell(one.id, "A1")).id, 2);
    const [root] = await getTree(t.db);
    const box = (name: string) => {
      const node = root?.children.find((c) => c.name === name);
      return [node?.itemCount, node?.lowOrOutCount, node?.outCount];
    };
    expect(box("Box 01")).toEqual([2, 1, 0]);
    expect(box("Box 02")).toEqual([2, 1, 0]);
    expect([root?.itemCount, root?.lowOrOutCount]).toEqual([2, 1]);
  });

  it("is empty for an empty database", async () => {
    expect(await getTree(t.db)).toEqual([]);
  });
});

describe("getBoxGrid", () => {
  it("returns the grid with a merged compartment once, in row-major order, with items and states", async () => {
    const { box } = await createBox(t.db, { name: "Box 01", rows: 2, cols: 3 });
    const a1 = await cell(box.id, "A1");
    const b2 = await cell(box.id, "B2");
    const c1 = await cell(box.id, "C1");
    const screws = await makeItem(t.db, {
      name: "Screws",
      spec: "M3×8",
      minQty: 20,
    });
    const nuts = await makeItem(t.db, { name: "Nuts", spec: "M3", minQty: 5 });
    const washers = await makeItem(t.db, { name: "Washers" });
    await makeMovement(t.db, screws.id, a1.id, 12);
    await makeMovement(t.db, nuts.id, a1.id, 50);
    await makeMovement(t.db, washers.id, b2.id, 1);
    await t.db
      .insert(stock)
      .values({ itemId: nuts.id, locationId: c1.id, qty: 0 });
    await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 1,
    });
    // A1 held stock, so it survived as "A1-A2".
    const grid = await getBoxGrid(t.db, box.id);
    expect(grid).toMatchObject({
      id: box.id,
      name: "Box 01",
      rows: 2,
      cols: 3,
      code: box.code,
    });
    expect(grid.compartments.map((c) => c.name)).toEqual([
      "A1-A2",
      "B1",
      "C1",
      "B2",
      "C2",
    ]);
    expect(grid.uncovered).toEqual([]);
    const merged = grid.compartments[0];
    expect(merged).toMatchObject({
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 1,
    });
    expect(merged?.code).toBeTruthy();
    expect(
      merged?.items.map((i) => [i.name, i.spec, i.qty, i.minQty, i.state]),
    ).toEqual([
      ["Nuts", "M3", 50, 5, "ok"],
      ["Screws", "M3×8", 12, 20, "low"],
    ]);
    const c1Cell = grid.compartments.find((c) => c.name === "C1");
    // Nuts are 0 here but 50 in A1-A2: this row shows 0 and no OUT state.
    expect(c1Cell?.items).toEqual([
      expect.objectContaining({
        name: "Nuts",
        qty: 0,
        totalQty: 50,
        state: "ok",
      }),
    ]);
    expect(grid.compartments.find((c) => c.name === "B2")?.items).toEqual([
      expect.objectContaining({
        name: "Washers",
        qty: 1,
        minQty: null,
        state: "ok",
      }),
    ]);
    expect(grid.compartments.find((c) => c.name === "B1")?.items).toEqual([]);
  });

  it("gives an item in several places the state of its total, with this place's quantity", async () => {
    const { box } = await createBox(t.db, { name: "Box 01", rows: 1, cols: 2 });
    const b2 = await cell(box.id, "A1");
    const other = await createLocation(t.db, { kind: "room", name: "Shed" });
    const inserts = await makeItem(t.db, { name: "Insert", minQty: 20 });
    await makeMovement(t.db, inserts.id, other.id, 132);
    await makeMovement(t.db, inserts.id, b2.id, 10);
    const low = await makeItem(t.db, { name: "Low", minQty: 20 });
    await makeMovement(t.db, low.id, b2.id, 4);
    await makeMovement(t.db, low.id, other.id, 6);
    const grid = await getBoxGrid(t.db, box.id);
    const items = grid.compartments.find((c) => c.name === "A1")?.items;
    expect(items?.map((i) => [i.name, i.qty, i.totalQty, i.state])).toEqual([
      ["Insert", 10, 142, "ok"],
      ["Low", 4, 10, "low"],
    ]);
  });

  it("includes items stocked on the box itself and reports uncovered cells", async () => {
    const { box } = await createBox(t.db, { name: "Box", rows: 1, cols: 2 });
    await deleteLocation(t.db, (await cell(box.id, "B1")).id);
    await stockIn(box.id, 4, undefined, "Loose");
    const grid = await getBoxGrid(t.db, box.id);
    expect(grid.uncovered).toEqual([{ rowIdx: 0, colIdx: 1 }]);
    expect(grid.items.map((i) => i.name)).toEqual(["Loose"]);
  });

  it("refuses places that are not gridded boxes", async () => {
    const bin = await createLocation(t.db, { kind: "box", name: "Bin" });
    await expect(getBoxGrid(t.db, bin.id)).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      getBoxGrid(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("archived items", () => {
  it("leave the box map, the contents list and the place counts, as the archive dialog promises", async () => {
    const { box } = await createBox(t.db, { name: "Box 01", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const kept = await makeItem(t.db, { name: "Kept washer" });
    const gone = await makeItem(t.db, { name: "Spring washer" });
    await makeMovement(t.db, kept.id, a1.id, 5);
    await makeMovement(t.db, gone.id, a1.id, 40);
    await archiveItem(t.db, gone.id);

    const grid = await getBoxGrid(t.db, box.id);
    expect(
      grid.compartments.flatMap((c) => c.items).map((i) => i.name),
    ).toEqual(["Kept washer"]);
    expect((await getContents(t.db, a1.id)).map((r) => r.name)).toEqual([
      "Kept washer",
    ]);
    expect(
      (await getContents(t.db, box.id, { recursive: true })).map((r) => r.name),
    ).toEqual(["Kept washer"]);
    // Asked for, they are there.
    expect(
      (await getContents(t.db, a1.id, { includeArchived: true })).map(
        (r) => r.name,
      ),
    ).toEqual(["Kept washer", "Spring washer"]);
    const node = (await getTree(t.db)).find((n) => n.id === box.id);
    expect(node?.itemCount).toBe(1);
  });
});

describe("getContents", () => {
  it("lists items in one place, or everything beneath it with the exact path", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const { box } = await createBox(t.db, {
      parentId: room.id,
      name: "Box 01",
      rows: 1,
      cols: 2,
    });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const bolts = await stockIn(room.id, 3, undefined, "Bolts");
    const nuts = await stockIn(a1.id, 8, 10, "nuts");
    const washers = await stockIn(b1.id, 0, undefined, "Washers");
    await stockIn(
      await createLocation(t.db, { kind: "room", name: "Elsewhere" }).then(
        (l) => l.id,
      ),
      1,
      undefined,
      "Other",
    );

    const direct = await getContents(t.db, room.id);
    expect(direct.map((r) => r.itemId)).toEqual([bolts.id]);
    expect(direct[0]).toMatchObject({
      qty: 3,
      state: "ok",
      pathText: "Office",
      unit: "pcs",
    });

    const all = await getContents(t.db, room.id, { recursive: true });
    expect(all.map((r) => r.name)).toEqual(["Bolts", "nuts", "Washers"]);
    expect(all.map((r) => r.pathText)).toEqual([
      "Office",
      "Office / Box 01 / A1",
      "Office / Box 01 / B1",
    ]);
    expect(all[1]).toMatchObject({
      itemId: nuts.id,
      qty: 8,
      minQty: 10,
      state: "low",
    });
    expect(all[2]).toMatchObject({ itemId: washers.id, qty: 0, state: "out" });
    expect(all[1]?.path.map((p) => p.name)).toEqual(["Office", "Box 01", "A1"]);
    expect(all[1]?.locationId).toBe(a1.id);
  });

  it("gives every row of an item the state of its total, and an empty place no OUT", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const a = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "A",
    });
    const b = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "B",
    });
    const item = await makeItem(t.db, { name: "Insert", minQty: 20 });
    await makeMovement(t.db, item.id, a.id, 132);
    await makeMovement(t.db, item.id, b.id, 10);
    const empty = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "C",
    });
    await t.db
      .insert(stock)
      .values({ itemId: item.id, locationId: empty.id, qty: 0 });
    const rows = await getContents(t.db, room.id, { recursive: true });
    expect(rows.map((r) => [r.pathText, r.qty, r.totalQty, r.state])).toEqual([
      ["Office / A", 132, 142, "ok"],
      ["Office / B", 10, 142, "ok"],
      ["Office / C", 0, 142, "ok"],
    ]);
    // Once the total falls to the minimum every row says so.
    await makeMovement(t.db, item.id, a.id, -122);
    const low = await getContents(t.db, room.id, { recursive: true });
    expect(low.map((r) => [r.qty, r.totalQty, r.state])).toEqual([
      [10, 20, "low"],
      [10, 20, "low"],
      [0, 20, "low"],
    ]);
  });

  it("returns an item once per place it is stocked", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const a = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "A",
    });
    const b = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "B",
    });
    const item = await makeItem(t.db, { name: "Tape" });
    await makeMovement(t.db, item.id, a.id, 1);
    await makeMovement(t.db, item.id, b.id, 2);
    const rows = await getContents(t.db, room.id, { recursive: true });
    expect(rows.map((r) => [r.pathText, r.qty])).toEqual([
      ["Office / A", 1],
      ["Office / B", 2],
    ]);
  });

  it("is empty for an empty place and not found for an unknown one", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    expect(await getContents(t.db, room.id)).toEqual([]);
    await expect(
      getContents(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("searchLocations", () => {
  async function seed() {
    const garage = await createLocation(t.db, { kind: "room", name: "Garage" });
    const office = await createLocation(t.db, { kind: "room", name: "Office" });
    const gShelf = await createLocation(t.db, {
      parentId: garage.id,
      kind: "shelf",
      name: "Shelf A",
    });
    const oShelf = await createLocation(t.db, {
      parentId: office.id,
      kind: "shelf",
      name: "Shelf A",
    });
    const { box } = await createBox(t.db, {
      parentId: oShelf.id,
      name: "Box 01",
      rows: 1,
      cols: 2,
    });
    return { garage, office, gShelf, oShelf, box };
  }

  it("matches names case-insensitively, ranking exact before prefix before contains", async () => {
    const { garage } = await seed();
    await createLocation(t.db, { kind: "room", name: "Garage annex" });
    await createLocation(t.db, { kind: "room", name: "The old garage" });
    const hits = await searchLocations(t.db, "GARAGE");
    expect(hits.map((h) => h.name)).toEqual([
      "Garage",
      "Garage annex",
      "The old garage",
      // children of Garage match through their path
      "Shelf A",
    ]);
    expect(hits[0]?.id).toBe(garage.id);
  });

  it("finds a place through its ancestors' names, with paths", async () => {
    const { oShelf } = await seed();
    const hits = await searchLocations(t.db, "office shelf");
    expect(hits.map((h) => h.pathText)).toContain("Office / Shelf A");
    expect(
      hits.find((h) => h.id === oShelf.id)?.path.map((p) => p.name),
    ).toEqual(["Office", "Shelf A"]);
    expect(hits.every((h) => !h.pathText.startsWith("Garage"))).toBe(true);
  });

  it("finds a compartment by its cell name, and by short code", async () => {
    const { box } = await seed();
    const b1 = await cell(box.id, "B1");
    const byName = await searchLocations(t.db, "box 01 b1");
    expect(byName.map((h) => h.id)).toEqual([b1.id]);
    const code = (await getLocation(t.db, b1.id))?.code ?? "";
    const byCode = await searchLocations(t.db, code.toLowerCase());
    expect(byCode[0]).toMatchObject({ id: b1.id, code, kind: "compartment" });
  });

  it("treats % and _ literally and returns nothing for an empty query", async () => {
    await seed();
    await createLocation(t.db, { kind: "other", name: "100%_done" });
    expect((await searchLocations(t.db, "%")).map((h) => h.name)).toEqual([
      "100%_done",
    ]);
    expect((await searchLocations(t.db, "_")).map((h) => h.name)).toEqual([
      "100%_done",
    ]);
    expect(await searchLocations(t.db, "   ")).toEqual([]);
    expect(await searchLocations(t.db, "zzz nothing")).toEqual([]);
  });

  it("honours the limit", async () => {
    await seed();
    expect(await searchLocations(t.db, "shelf", { limit: 1 })).toHaveLength(1);
  });
});

describe("sanity", () => {
  it("leaves the stock_drift view empty after all of this (checked per test)", async () => {
    const result = await t.db.execute(
      sql`select count(*)::int as n from stock_drift`,
    );
    expect(Number(rowsOf<{ n: number }>(result)[0]?.n)).toBe(0);
  });
});

// --- Repairs ---------------------------------------------------------------------------

/** A cell that was used and is now empty: the ledger remembers it, no stock row remains. */
async function usedAndEmptied(locationId: string) {
  const item = await makeItem(t.db);
  await makeMovement(t.db, item.id, locationId, 5);
  await makeMovement(t.db, item.id, locationId, -5);
  await t.db.delete(stock).where(eq(stock.locationId, locationId));
  return item;
}

describe("mergeCompartments with stock history", () => {
  it("merges a used-and-emptied cell; the top-left cell survives and the history stays where it was", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const item = await usedAndEmptied(b1.id);
    const merged = await mergeCells(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    expect(merged.id).toBe(a1.id);
    expect(merged.name).toBe("A1-B1");
    expect(await compartmentNames(box.id)).toEqual(["A1-B1", "C1"]);
    const history = await t.db
      .select()
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.locationId, b1.id),
          eq(stockMovements.itemId, item.id),
        ),
      );
    expect(history.map((m) => m.delta)).toEqual([5, -5]);
  });

  it("merges two cells that both have history: the merge removes nothing, so nothing is refused", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    await usedAndEmptied((await cell(box.id, "A1")).id);
    await usedAndEmptied((await cell(box.id, "B1")).id);
    const movements = await t.db.select().from(stockMovements);
    const result = await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    expect(result.hidden.map((h) => h.name)).toEqual(["B1"]);
    expect(await compartmentNames(box.id)).toEqual(["A1-B1", "C1"]);
    // No movement was written: there was no stock to move.
    expect(await t.db.select().from(stockMovements)).toHaveLength(
      movements.length,
    );
  });

  it("merges a cell that holds stock with one that only has history", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const item = await stockIn(a1.id, 3);
    await usedAndEmptied((await cell(box.id, "B1")).id);
    const merged = await mergeCells(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    const rows = await t.db
      .select()
      .from(stock)
      .where(eq(stock.itemId, item.id));
    expect(rows).toEqual([
      expect.objectContaining({ locationId: merged.id, qty: 3 }),
    ]);
  });
});

describe("stock checks block removal with a message that names them", () => {
  async function checkOn(locationId: string, scope = locationId) {
    const [check] = await t.db
      .insert(stockChecks)
      .values({ scopeLocationId: scope, status: "committed" })
      .returning();
    if (!check) throw new Error("no check");
    return check;
  }

  it("a finished stock check does not stop a merge, and an open one does", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    const b1 = await cell(box.id, "B1");
    await checkOn(b1.id);
    const merged = await mergeCells(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    expect(merged.name).toBe("A1-B1");
    // The finished check keeps pointing at B1, which is hidden and still there.
    expect(await hiddenNames(box.id)).toEqual(["B1"]);

    await t.db.insert(stockChecks).values({ scopeLocationId: box.id });
    const error = await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 3,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toBe(
      "A stock check of B is open and covers B. Finish or abandon it, then merge.",
    );
  });

  it("a stock-check line counts too, for a shrink and for a delete", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    const b1 = await cell(box.id, "B1");
    const a1 = await cell(box.id, "A1");
    const check = await checkOn(a1.id, box.id);
    const item = await makeItem(t.db);
    await t.db.insert(stockCheckLines).values({
      checkId: check.id,
      itemId: item.id,
      locationId: b1.id,
      expectedQty: 0,
    });
    const shrink = await resizeBox(t.db, box.id, { rows: 1, cols: 1 }).catch(
      (e) => e,
    );
    expect(shrink).toBeInstanceOf(ConflictError);
    expect(shrink.message).toContain("B1 has a stock check");
    expect(shrink.message).not.toMatch(/Related records/);
    expect(await compartmentNames(box.id)).toEqual(["A1", "B1"]);

    const removal = await deleteLocation(t.db, box.id).catch((e) => e);
    expect(removal).toBeInstanceOf(ConflictError);
    expect(removal.message).toContain("stock check");
    expect(removal.message).toMatch(/archive it instead/i);
    expect(removal.details.archive).toBe(true);
    expect(await countRows(locations)).toBe(3);
  });
});

describe("name clashes name the right place", () => {
  it("moveLocation names the place that was moved", async () => {
    const office = await createLocation(t.db, { kind: "room", name: "Office" });
    const garage = await createLocation(t.db, { kind: "room", name: "Garage" });
    await createLocation(t.db, {
      kind: "shelf",
      name: "SHELF",
      parentId: garage.id,
    });
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf",
      parentId: office.id,
    });
    const error = await moveLocation(t.db, shelf.id, garage.id).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toContain('"Shelf"');
    expect(error.message).not.toContain('"that"');
    expect((await getLocation(t.db, shelf.id))?.parentId).toBe(office.id);
  });

  it("splitCompartment names the compartment that already has a cell's name", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    const merged = await mergeTheOldWay(box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    const a2 = await cell(box.id, "A2");
    await updateLocation(t.db, a2.id, { name: "b1" });
    const error = await splitCompartment(t.db, merged.id).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toContain('"B1"');
    expect(error.message).toContain('"b1"');
    expect(error.message).not.toContain('"that"');
    expect((await getLocation(t.db, merged.id))?.colSpan).toBe(2);
  });

  it("resizeBox names the compartment that already has a new cell's name", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    await updateLocation(t.db, (await cell(box.id, "B1")).id, { name: "C1" });
    const error = await resizeBox(t.db, box.id, { rows: 1, cols: 3 }).catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toContain('"C1"');
    expect(error.message).not.toContain('"that"');
    expect((await getLocation(t.db, box.id))?.gridCols).toBe(2);
    expect(await compartmentNames(box.id)).toEqual(["A1", "C1"]);
  });
});

describe("archived items and archived places in reads", () => {
  it("getTree leaves archived items out of the badges", async () => {
    const garage = await createLocation(t.db, { kind: "room", name: "Garage" });
    const live = await makeItem(t.db, { name: "Live", minQty: 5 });
    await makeMovement(t.db, live.id, garage.id, 20);
    const old = await makeItem(t.db, {
      name: "Old",
      minQty: 1,
      archivedAt: new Date(),
    });
    await makeMovement(t.db, old.id, garage.id, 1);
    const [node] = await getTree(t.db);
    expect(node).toMatchObject({
      itemCount: 1,
      totalQty: 20,
      lowOrOutCount: 0,
      outCount: 0,
    });
  });

  it("getContents recursive skips archived places beneath, unless asked", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Room" });
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf",
      parentId: room.id,
    });
    const hidden = await createLocation(t.db, {
      kind: "shelf",
      name: "Hidden",
      parentId: room.id,
    });
    const deeper = await createLocation(t.db, {
      kind: "box",
      name: "Deeper",
      parentId: hidden.id,
    });
    await archiveLocation(t.db, hidden.id);
    await stockIn(shelf.id, 2, undefined, "Visible");
    await stockIn(deeper.id, 3, undefined, "Stranded");

    const names = async (options: Parameters<typeof getContents>[2]) =>
      (await getContents(t.db, room.id, options)).map((r) => r.name);
    expect(await names({ recursive: true })).toEqual(["Visible"]);
    expect(await names({ recursive: true, includeArchived: true })).toEqual([
      "Stranded",
      "Visible",
    ]);
    // Reading an archived place itself still works.
    expect(
      (await getContents(t.db, hidden.id, { recursive: true })).map(
        (r) => r.name,
      ),
    ).toEqual(["Stranded"]);
  });
});

// --- Merging that hides cells, undoing it, and splitting ---------------------------------

type Rect = {
  rowIdx: number;
  colIdx: number;
  rowSpan: number;
  colSpan: number;
};
const rect = (
  rowIdx: number,
  colIdx: number,
  rowSpan: number,
  colSpan: number,
): Rect => ({
  rowIdx,
  colIdx,
  rowSpan,
  colSpan,
});

/** Every stock row as [item, place, quantity], in a fixed order, for comparing before with after. */
async function stockRows() {
  const rows = await t.db.select().from(stock);
  return rows.map((r) => `${r.itemId}|${r.locationId}|${r.qty}`).sort();
}

/** Every ledger row, oldest first. */
async function ledger() {
  return t.db.select().from(stockMovements).orderBy(stockMovements.id);
}

/**
 * The rules of 6.5 that concern organiser boxes, checked over every place in the
 * database: a hidden compartment holds no stock row and is covered by an active
 * compartment of its box; only a hidden compartment is archived; active
 * compartments lie inside their box and overlap none; only an organiser box has
 * compartments. (stock_drift is checked after every test by setupTestDb.)
 */
async function expectBoxesDrawable() {
  const all = await t.db.select().from(locations);
  const stockRowsNow = await t.db.select().from(stock);
  const byId = new Map(all.map((l) => [l.id, l]));
  for (const l of all.filter((x) => x.kind === "compartment")) {
    const box = l.parentId ? byId.get(l.parentId) : undefined;
    expect(box?.kind, `${l.name} is in a box`).toBe("box");
    expect(box?.gridRows, `${l.name} is in a box with a grid`).not.toBeNull();
  }
  for (const box of all.filter(
    (x) => x.kind === "box" && x.gridRows !== null,
  )) {
    const mine = all.filter(
      (x) => x.parentId === box.id && x.kind === "compartment",
    );
    const active = mine.filter((x) => x.archivedAt === null);
    const hidden = mine.filter((x) => x.archivedAt !== null);
    const spanOf = (x: (typeof all)[number]): Rect => ({
      rowIdx: x.rowIdx ?? 0,
      colIdx: x.colIdx ?? 0,
      rowSpan: x.rowSpan,
      colSpan: x.colSpan,
    });
    for (const a of active) {
      const inside =
        spanOf(a).rowIdx + a.rowSpan <= (box.gridRows ?? 0) &&
        spanOf(a).colIdx + a.colSpan <= (box.gridCols ?? 0);
      expect(inside, `${a.name} lies inside ${box.name}`).toBe(true);
    }
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i];
        const b = active[j];
        if (!a || !b) continue;
        const overlap =
          spanOf(a).rowIdx < spanOf(b).rowIdx + b.rowSpan &&
          spanOf(b).rowIdx < spanOf(a).rowIdx + a.rowSpan &&
          spanOf(a).colIdx < spanOf(b).colIdx + b.colSpan &&
          spanOf(b).colIdx < spanOf(a).colIdx + a.colSpan;
        expect(overlap, `${a.name} and ${b.name} overlap`).toBe(false);
      }
    }
    for (const h of hidden) {
      const covered = active.some(
        (a) =>
          spanOf(a).rowIdx <= (h.rowIdx ?? 0) &&
          (h.rowIdx ?? 0) < spanOf(a).rowIdx + a.rowSpan &&
          spanOf(a).colIdx <= (h.colIdx ?? 0) &&
          (h.colIdx ?? 0) < spanOf(a).colIdx + a.colSpan,
      );
      expect(covered, `hidden ${h.name} is covered by a compartment`).toBe(
        true,
      );
      expect(
        stockRowsNow.filter((r) => r.locationId === h.id),
        `hidden ${h.name} holds no stock row`,
      ).toEqual([]);
    }
  }
  for (const l of all.filter(
    (x) => x.archivedAt !== null && x.kind === "compartment",
  )) {
    expect(l.parentId).not.toBeNull();
  }
}

describe("a merge hides cells instead of deleting them", () => {
  it("keeps the hidden rows with their codes, names and ledger, and stamps them with the movements' time", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    const b1 = await cell(box.id, "B1");
    const a2 = await cell(box.id, "A2");
    const b1Code = (await getLocation(t.db, b1.id))?.code;
    const item = await stockIn(b1.id, 6);
    const before = await ledger();
    const result = await mergeCompartments(
      t.db,
      box.id,
      rect(0, 0, 2, 2),
      "user:test",
    );
    expect(result.hidden.map((h) => [h.name, h.code])).toEqual([
      ["B1", b1Code],
      ["A2", (await getLocation(t.db, a2.id))?.code],
      ["B2", (await getLocation(t.db, (await cell(box.id, "B2")).id))?.code],
    ]);
    // The hidden rows are archived, with the database's own time, and the same
    // time as the movement the merge wrote: that is what a split finds them by.
    const hiddenRows = await t.db
      .select({
        id: locations.id,
        name: locations.name,
        stamp: sql<string>`${locations.archivedAt}::text`,
      })
      .from(locations)
      .where(
        and(eq(locations.parentId, box.id), isNotNull(locations.archivedAt)),
      );
    expect(hiddenRows).toHaveLength(3);
    const moves = await t.db
      .select({
        stamp: sql<string>`${stockMovements.createdAt}::text`,
        note: stockMovements.note,
      })
      .from(stockMovements)
      .where(sql`${stockMovements.id} > ${before.at(-1)?.id ?? 0}`);
    expect(moves).toHaveLength(2);
    expect(
      new Set([...hiddenRows.map((r) => r.stamp), ...moves.map((m) => m.stamp)])
        .size,
    ).toBe(1);
    expect(moves.every((m) => m.note === "Merged into A1-B2")).toBe(true);
    // Earlier ledger rows are where they were, and the part is in the merged cell.
    const after = await ledger();
    for (const m of before) expect(after.find((x) => x.id === m.id)).toEqual(m);
    expect(await stockRows()).toEqual([
      `${item.id}|${result.compartment.id}|6`,
    ]);
    await expectBoxesDrawable();
  });

  it("answers with the placements an exact undo needs: a part in two cells, a 0 home, two parts in two cells", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const a2 = await cell(box.id, "A2");
    const both = await stockIn(a1.id, 5, undefined, "Both");
    await makeMovement(t.db, both.id, b1.id, 3);
    const home = await stockIn(a2.id, 0, undefined, "Home");
    const lone = await stockIn(b1.id, 2, undefined, "Lone");
    const result = await mergeCompartments(t.db, box.id, rect(0, 0, 2, 2));
    const placements = result.undo.split.placements;
    expect(result.undo.split.compartmentId).toBe(a1.id);
    const forItem = (id: string) =>
      placements.filter((p) => p.itemId === id).map((p) => [p.cellId, p.qty]);
    expect(forItem(both.id)).toEqual([
      [a1.id, 5],
      [b1.id, 3],
    ]);
    expect(forItem(home.id)).toEqual([[a2.id, 0]]);
    expect(forItem(lone.id)).toEqual([[b1.id, 2]]);
  });

  it("an undo right after is exact: every part, quantity and 0 home goes back, and no movement is lost", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 3 });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const a2 = await cell(box.id, "A2");
    const both = await stockIn(a1.id, 5, undefined, "Both");
    await makeMovement(t.db, both.id, b1.id, 3);
    await stockIn(a2.id, 0, undefined, "Home");
    await stockIn(b1.id, 2, undefined, "Lone");
    const rowsBefore = await stockRows();
    const names = await compartmentNames(box.id);
    const movementsBefore = await ledger();
    const merged = await mergeCompartments(
      t.db,
      box.id,
      rect(0, 0, 2, 2),
      "user:test",
    );
    const undone = await splitCompartment(t.db, merged.compartment.id, {
      placements: merged.undo.split.placements,
      actor: "user:test",
    });
    expect(await stockRows()).toEqual(rowsBefore);
    expect(await compartmentNames(box.id)).toEqual(names);
    expect(await hiddenNames(box.id)).toEqual([]);
    // Every movement from before is still in the ledger, unchanged.
    const after = await ledger();
    for (const m of movementsBefore)
      expect(after.find((x) => x.id === m.id)).toEqual(m);
    expect(undone.restored.map((r) => r.name)).toEqual(["B1", "A2", "B2"]);
    expect(undone.created).toEqual([]);
    expect(undone.undo.merge).toEqual(rect(0, 0, 2, 2));
    await expectBoxesDrawable();
  });

  it("refuses an undo after a part changed, with details that name it, and changes nothing", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const item = await stockIn(a1.id, 5, undefined, "Insert");
    await makeMovement(t.db, item.id, b1.id, 3);
    const merged = await mergeCompartments(t.db, box.id, rect(0, 0, 1, 2));
    await makeMovement(t.db, item.id, merged.compartment.id, -1);
    const rows = await stockRows();
    const error = await splitCompartment(t.db, merged.compartment.id, {
      placements: merged.undo.split.placements,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.details).toMatchObject({
      reason: "placements",
      itemId: item.id,
      itemName: "Insert",
    });
    // It never half-happens: the cells are still hidden and the stock is where it was.
    expect(await hiddenNames(box.id)).toEqual(["B1"]);
    expect(await stockRows()).toEqual(rows);
    // A part that is not in it any more, and one that was added, are refused too.
    const extra = await stockIn(
      merged.compartment.id,
      2,
      undefined,
      "Added later",
    );
    const second = await splitCompartment(t.db, merged.compartment.id, {
      placements: merged.undo.split.placements,
    }).catch((e) => e);
    expect(second).toBeInstanceOf(ValidationError);
    expect(extra).toBeDefined();
  });

  it("refuses placements in a cell the split does not bring back, twice in one cell, or with a bad quantity", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    const a1 = await cell(box.id, "A1");
    const c1 = await cell(box.id, "C1");
    const item = await stockIn(a1.id, 4);
    const merged = await mergeCompartments(t.db, box.id, rect(0, 0, 1, 2));
    const id = merged.compartment.id;
    for (const placements of [
      [{ itemId: item.id, cellId: c1.id, qty: 4 }],
      [
        { itemId: item.id, cellId: id, qty: 2 },
        { itemId: item.id, cellId: id, qty: 2 },
      ],
      [{ itemId: item.id, cellId: id, qty: -1 }],
      [{ itemId: item.id, cellId: id, qty: 3 }],
      [],
    ]) {
      await expect(
        splitCompartment(t.db, id, { placements }),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await hiddenNames(box.id)).toEqual(["B1"]);
  });

  it("splits with the placements the sheet gives: each part where the owner chose", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const first = await stockIn(a1.id, 20, undefined, "First");
    const second = await stockIn(b1.id, 132, undefined, "Second");
    const merged = await mergeCompartments(t.db, box.id, rect(0, 0, 1, 2));
    const result = await splitCompartment(t.db, merged.compartment.id, {
      placements: [
        { itemId: first.id, cellId: b1.id, qty: 20 },
        { itemId: second.id, cellId: a1.id, qty: 100 },
        { itemId: second.id, cellId: b1.id, qty: 32 },
      ],
    });
    expect(await stockRows()).toEqual(
      [
        `${first.id}|${b1.id}|20`,
        `${second.id}|${a1.id}|100`,
        `${second.id}|${b1.id}|32`,
      ].sort(),
    );
    expect(result.moved.map((m) => [m.itemId, m.cellId, m.qty])).toEqual([
      [first.id, b1.id, 20],
      [second.id, b1.id, 32],
    ]);
    await expectBoxesDrawable();
  });

  it("without placements, a part goes whole to the cell that gave most of it, and a part that was only in the top-left stays", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const c1 = await cell(box.id, "C1");
    const mostlyB = await stockIn(a1.id, 2, undefined, "MostlyB");
    await makeMovement(t.db, mostlyB.id, b1.id, 9);
    const alone = await stockIn(a1.id, 4, undefined, "Alone");
    const fromC = await stockIn(c1.id, 7, undefined, "FromC");
    const merged = await mergeCompartments(t.db, box.id, rect(0, 0, 1, 3));
    await splitCompartment(t.db, merged.compartment.id);
    expect(await stockRows()).toEqual(
      [
        `${mostlyB.id}|${b1.id}|11`,
        `${alone.id}|${a1.id}|4`,
        `${fromC.id}|${c1.id}|7`,
      ].sort(),
    );
    await expectBoxesDrawable();
  });

  it("offers a part that came from two cells and has not changed to go back as before; a changed one only the cell that gave most", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const kept = await stockIn(a1.id, 5, undefined, "Kept");
    await makeMovement(t.db, kept.id, b1.id, 3);
    const used = await stockIn(a1.id, 4, undefined, "Used");
    await makeMovement(t.db, used.id, b1.id, 6);
    const merged = await mergeCompartments(t.db, box.id, rect(0, 0, 1, 2));
    await makeMovement(t.db, used.id, merged.compartment.id, -1);
    const plan = await getSplitPlan(t.db, merged.compartment.id);
    expect(plan.cells.map((c) => c.name)).toEqual(["A1", "B1"]);
    expect(plan.newCells).toEqual([]);
    const forKept = plan.parts.find((p) => p.itemId === kept.id);
    const forUsed = plan.parts.find((p) => p.itemId === used.id);
    expect(forKept?.asBefore).toEqual([
      { cellId: a1.id, qty: 5 },
      { cellId: b1.id, qty: 3 },
    ]);
    // Five, then three: the larger share is A1, so that is the single suggestion.
    expect(forKept?.cellId).toBe(a1.id);
    expect(forUsed?.asBefore).toBeNull();
    expect(forUsed?.cellId).toBe(b1.id);
    // Splitting with the "as before" shares puts the part back in both cells.
    await splitCompartment(t.db, merged.compartment.id, {
      placements: [
        { itemId: kept.id, cellId: a1.id, qty: 5 },
        { itemId: kept.id, cellId: b1.id, qty: 3 },
        { itemId: used.id, cellId: b1.id, qty: 9 },
      ],
    });
    expect(await stockRows()).toEqual(
      [
        `${kept.id}|${a1.id}|5`,
        `${kept.id}|${b1.id}|3`,
        `${used.id}|${b1.id}|9`,
      ].sort(),
    );
  });

  it("does not treat a hand move made before the merge as one of the merge's moves", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const item = await stockIn(a1.id, 6);
    await moveStock(
      t.db,
      {
        itemId: item.id,
        fromLocationId: a1.id,
        toLocationId: b1.id,
        quantity: 6,
      },
      "user:test",
    );
    const merged = await mergeCompartments(t.db, box.id, rect(0, 0, 1, 2));
    const plan = await getSplitPlan(t.db, merged.compartment.id);
    // Only the merge's own move counts: the part came from B1 alone.
    expect(plan.parts).toEqual([
      expect.objectContaining({
        itemId: item.id,
        cellId: b1.id,
        asBefore: null,
      }),
    ]);
  });

  it("unhides before it moves: a part can go into a cell the split brings back", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const item = await stockIn(a1.id, 3);
    const merged = await mergeCompartments(t.db, box.id, rect(0, 0, 1, 2));
    await splitCompartment(t.db, merged.compartment.id, {
      placements: [{ itemId: item.id, cellId: b1.id, qty: 3 }],
    });
    expect(await stockRows()).toEqual([`${item.id}|${b1.id}|3`]);
    expect((await getLocation(t.db, b1.id))?.archivedAt).toBeNull();
  });

  it("splits a merge over a merged compartment back to it, at its own span, and its own cells stay hidden", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 4, cols: 6 });
    // E3-F4 merged first; then D3, D4 and E3-F4 merged into D3-F4.
    const inner = await mergeCells(t.db, box.id, rect(2, 4, 2, 2));
    const outer = await mergeCompartments(t.db, box.id, rect(2, 3, 2, 3));
    expect(outer.compartment.name).toBe("D3-F4");
    expect(outer.hidden.map((h) => h.name)).toEqual(["E3-F4", "D4"]);
    expect(await hiddenNames(box.id)).toEqual([
      "E3-F4",
      "F3",
      "D4",
      "E4",
      "F4",
    ]);
    const split = await splitCompartment(t.db, outer.compartment.id);
    expect(split.compartments.map((c) => c.name)).toEqual([
      "D3",
      "E3-F4",
      "D4",
    ]);
    expect(split.restored.map((r) => r.name)).toEqual(["E3-F4", "D4"]);
    expect(split.created).toEqual([]);
    expect(split.compartments.find((c) => c.name === "E3-F4")?.id).toBe(
      inner.id,
    );
    // E3-F4's own cells are still hidden, and splitting it gives them back.
    expect(await hiddenNames(box.id)).toEqual(["F3", "E4", "F4"]);
    const again = await splitCompartment(t.db, inner.id);
    expect(again.restored.map((r) => r.name)).toEqual(["F3", "E4", "F4"]);
    expect(await hiddenNames(box.id)).toEqual([]);
    await expectBoxesDrawable();
  });

  it("splits a merge over a compartment merged before this change: its split makes new cells with new codes", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 4, cols: 6 });
    const old = await mergeTheOldWay(box.id, rect(2, 4, 2, 2));
    const outer = await mergeCompartments(t.db, box.id, rect(2, 3, 2, 3));
    const split = await splitCompartment(t.db, outer.compartment.id);
    expect(split.restored.map((r) => r.name)).toEqual(["E3-F4", "D4"]);
    const again = await splitCompartment(t.db, old.id);
    expect(again.restored).toEqual([]);
    expect(again.created.map((c) => c.name)).toEqual(["F3", "E4", "F4"]);
    expect(again.created.every((c) => c.code)).toBe(true);
    await expectBoxesDrawable();
  });

  it("a compartment the owner named keeps its name through a merge and a split", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    const a1 = await cell(box.id, "A1");
    await updateLocation(t.db, a1.id, { name: "Screws" });
    const merged = await mergeCells(t.db, box.id, rect(0, 0, 1, 2));
    expect(merged.name).toBe("Screws");
    const split = await splitCompartment(t.db, merged.id);
    expect(split.compartments.map((c) => c.name)).toEqual(["Screws", "B1"]);
  });

  it("refuses a merge or a split while an open stock check covers the box, naming it", async () => {
    const { box } = await createBox(t.db, { name: "Box 01", rows: 1, cols: 3 });
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    await moveLocation(t.db, box.id, shelf.id);
    const [check] = await t.db
      .insert(stockChecks)
      .values({ scopeLocationId: shelf.id })
      .returning();
    const merge = await mergeCompartments(t.db, box.id, rect(0, 0, 1, 2)).catch(
      (e) => e,
    );
    expect(merge).toBeInstanceOf(ConflictError);
    expect(merge.message).toBe(
      "A stock check of Shelf A is open and covers Box 01. Finish or abandon it, then merge.",
    );
    expect(merge.details).toMatchObject({
      checkId: check?.id,
      reason: "open-check",
    });
    await t.db
      .update(stockChecks)
      .set({ status: "abandoned" })
      .where(eq(stockChecks.id, check?.id ?? ""));
    const merged = await mergeCells(t.db, box.id, rect(0, 0, 1, 2));
    await t.db.insert(stockChecks).values({ scopeLocationId: box.id });
    const split = await splitCompartment(t.db, merged.id).catch((e) => e);
    expect(split.message).toBe(
      "A stock check of Box 01 is open and covers Box 01. Finish or abandon it, then split.",
    );
    expect(await hiddenNames(box.id)).toEqual(["B1"]);
  });

  it("a check with a line on one of the box's compartments covers it too", async () => {
    const { box } = await createBox(t.db, { name: "Box 01", rows: 1, cols: 3 });
    const other = await createLocation(t.db, {
      kind: "shelf",
      name: "Elsewhere",
    });
    const [check] = await t.db
      .insert(stockChecks)
      .values({ scopeLocationId: other.id })
      .returning();
    const item = await makeItem(t.db);
    await t.db.insert(stockCheckLines).values({
      checkId: check?.id ?? "",
      itemId: item.id,
      locationId: (await cell(box.id, "B1")).id,
      expectedQty: 0,
    });
    await expect(
      mergeCompartments(t.db, box.id, rect(0, 0, 1, 2)),
    ).rejects.toThrow(/A stock check of Elsewhere is open and covers Box 01/);
  });

  it("refuses to change the compartments of an archived box or of a box in an archived place", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const { box } = await createBox(t.db, {
      name: "Box 01",
      rows: 2,
      cols: 2,
      parentId: shelf.id,
    });
    const merged = await mergeCells(t.db, box.id, rect(0, 0, 1, 2));
    await archiveLocation(t.db, box.id);
    const archivedBox = await mergeCompartments(
      t.db,
      box.id,
      rect(1, 0, 1, 2),
    ).catch((e) => e);
    expect(archivedBox).toBeInstanceOf(ConflictError);
    expect(archivedBox.message).toBe(
      "Box 01 is archived. Unarchive it before changing its compartments.",
    );
    await expect(splitCompartment(t.db, merged.id)).rejects.toThrow(
      /Box 01 is archived/,
    );
    await expect(resizeBox(t.db, box.id, { rows: 3, cols: 2 })).rejects.toThrow(
      /is archived/,
    );
    await expect(
      createCompartment(t.db, box.id, { rowIdx: 0, colIdx: 0 }),
    ).rejects.toThrow(/is archived/);
    await unarchiveLocation(t.db, box.id);
    await archiveLocation(t.db, shelf.id);
    const inArchived = await mergeCompartments(
      t.db,
      box.id,
      rect(1, 0, 1, 2),
    ).catch((e) => e);
    expect(inArchived.message).toBe(
      "Shelf A is archived. Unarchive it before changing its compartments.",
    );
  });

  it("merge, split, add compartment and resize are refused on a drawer, also one with a grid", async () => {
    const drawer = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
    });
    const gridDrawer = await makeLocation(t.db, {
      kind: "drawer",
      name: "Drawer 3",
      gridRows: 4,
      gridCols: 6,
    });
    for (const place of [drawer, gridDrawer]) {
      await expect(
        mergeCompartments(t.db, place.id, rect(0, 0, 1, 2)),
      ).rejects.toBeInstanceOf(ValidationError);
      await expect(
        createCompartment(t.db, place.id, { rowIdx: 0, colIdx: 0 }),
      ).rejects.toBeInstanceOf(ValidationError);
      await expect(
        resizeBox(t.db, place.id, { rows: 3, cols: 3 }),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    await expect(splitCompartment(t.db, gridDrawer.id)).rejects.toBeInstanceOf(
      ValidationError,
    );
    // A compartment cannot be made inside a bin grid either.
    await expect(
      createLocation(t.db, {
        kind: "compartment",
        name: "A1",
        parentId: gridDrawer.id,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("refuses to delete a compartment that covers hidden cells, and a hidden one", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    const merged = await mergeCells(t.db, box.id, rect(0, 0, 2, 2));
    const covering = await deleteLocation(t.db, merged.id).catch((e) => e);
    expect(covering).toBeInstanceOf(ConflictError);
    expect(covering.message).toBe(
      "A1-B2 covers the hidden cells B1, A2 and B2. Split it first.",
    );
    const hidden = await deleteLocation(
      t.db,
      (await cell(box.id, "B2")).id,
    ).catch((e) => e);
    expect(hidden.message).toBe("B2 is part of A1-B2. Split A1-B2 first.");
    expect(await hiddenNames(box.id)).toEqual(["B1", "A2", "B2"]);
  });

  it("deleting a box sees its hidden rows: a used one blocks it", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    const b1 = await cell(box.id, "B1");
    await usedAndEmptied(b1.id);
    await mergeCompartments(t.db, box.id, rect(0, 0, 1, 2));
    const error = await deleteLocation(t.db, box.id).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toContain("stock history");
  });

  it("refuses to unarchive a hidden compartment, naming the one that covers it", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    await mergeCompartments(t.db, box.id, rect(0, 0, 2, 2));
    const b2 = await cell(box.id, "B2");
    await expect(unarchiveLocation(t.db, b2.id)).rejects.toThrow(
      "B2 is part of A1-B2. Split A1-B2 to bring it back.",
    );
    expect((await getLocation(t.db, b2.id))?.archivedAt).not.toBeNull();
  });

  it("nothing but a merge archives a compartment: archiveLocation still refuses one", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    await expect(
      archiveLocation(t.db, (await cell(box.id, "A1")).id),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("words a name clash with a hidden cell in a rename, a merge and a split", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 4 });
    // D2 is called "Screws" and is hidden under C1-D2... after a merge of C1-D2.
    await updateLocation(t.db, (await cell(box.id, "D2")).id, {
      name: "Screws",
    });
    await mergeCompartments(t.db, box.id, rect(0, 2, 2, 2));
    const rename = await updateLocation(t.db, (await cell(box.id, "A1")).id, {
      name: "screws",
    }).catch((e) => e);
    expect(rename).toBeInstanceOf(ConflictError);
    expect(rename.message).toBe(
      "screws is already the name of D2, hidden in C1-D2. Choose another name.",
    );
    // A merge whose new name is a hidden cell's name.
    const clash = await createBox(t.db, { name: "Other", rows: 2, cols: 2 });
    await updateLocation(t.db, (await cell(clash.box.id, "B2")).id, {
      name: "A1-B1",
    });
    const merge = await mergeCompartments(
      t.db,
      clash.box.id,
      rect(0, 0, 1, 2),
    ).catch((e) => e);
    expect(merge).toBeInstanceOf(ConflictError);
    expect(await hiddenNames(clash.box.id)).toEqual([]);
  });

  it("refuses to merge a rectangle that is one compartment already, and changes nothing", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    await mergeCompartments(t.db, box.id, rect(0, 0, 2, 2));
    const before = await t.db
      .select()
      .from(locations)
      .where(eq(locations.parentId, box.id));
    const error = await mergeCompartments(t.db, box.id, rect(0, 0, 2, 2)).catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toBe(
      "A1-B2 is one compartment already. Choose two or more compartments to merge",
    );
    expect(
      await t.db.select().from(locations).where(eq(locations.parentId, box.id)),
    ).toEqual(before);
  });

  it("getLocation of a hidden compartment says which compartment covers it", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    const merged = await mergeCells(t.db, box.id, rect(0, 0, 2, 2));
    const hidden = await getLocation(t.db, (await cell(box.id, "B2")).id);
    expect(hidden?.mergedInto).toEqual({
      id: merged.id,
      code: merged.code,
      name: "A1-B2",
    });
    expect((await getLocation(t.db, merged.id))?.mergedInto).toBeUndefined();
    expect((await getLocation(t.db, box.id))?.mergedInto).toBeUndefined();
  });

  it("getBoxGrid leaves hidden cells out", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    await mergeCompartments(t.db, box.id, rect(0, 0, 1, 2));
    const grid = await getBoxGrid(t.db, box.id);
    expect(grid.compartments.map((c) => c.name)).toEqual(["A1-B1", "A2", "B2"]);
    expect(grid.uncovered).toEqual([]);
  });

  it("getBoxGrid says what a merged compartment was merged from, by its latest merge", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 4, cols: 6 });
    await mergeCompartments(t.db, box.id, rect(2, 4, 2, 2));
    await mergeCompartments(t.db, box.id, rect(2, 3, 2, 3));
    await mergeCompartments(t.db, box.id, rect(0, 0, 1, 2));
    const old = await createBox(t.db, { name: "Old", rows: 2, cols: 2 });
    await mergeTheOldWay(old.box.id, rect(0, 0, 2, 2));
    const grid = await getBoxGrid(t.db, box.id);
    const of = (name: string) =>
      grid.compartments.find((c) => c.name === name)?.mergedFrom;
    expect(of("A1-B1")).toEqual(["A1", "B1"]);
    expect(of("D3-F4")).toEqual(["D3", "D4", "E3-F4"]);
    expect(of("A2")).toBeNull();
    // Merged before cells were hidden: nothing to bring back.
    expect(
      (await getBoxGrid(t.db, old.box.id)).compartments[0]?.mergedFrom,
    ).toBeNull();
  });

  it("resize counts a merged compartment with its hidden cells as one", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 3 });
    // A merged compartment past the new edge goes, with its hidden cells, when none was used.
    await mergeCompartments(t.db, box.id, rect(0, 1, 2, 2));
    const shrunk = await resizeBox(t.db, box.id, { rows: 2, cols: 1 });
    expect(shrunk.removed.map((r) => r.name)).toEqual(["B1-C2"]);
    expect(await hiddenNames(box.id)).toEqual([]);
    expect(await compartmentNames(box.id)).toEqual(["A1", "A2"]);
    // One that straddles the edge is refused: split it first.
    const { box: other } = await createBox(t.db, {
      name: "O",
      rows: 2,
      cols: 3,
    });
    await mergeCompartments(t.db, other.id, rect(0, 1, 2, 2));
    await expect(
      resizeBox(t.db, other.id, { rows: 2, cols: 2 }),
    ).rejects.toThrow(/Split it first/);
    // One whose hidden cell was used blocks the removal, and nothing changes.
    const { box: used } = await createBox(t.db, {
      name: "U",
      rows: 1,
      cols: 3,
    });
    await usedAndEmptied((await cell(used.id, "C1")).id);
    await mergeCompartments(t.db, used.id, rect(0, 1, 1, 2));
    const refused = await resizeBox(t.db, used.id, { rows: 1, cols: 1 }).catch(
      (e) => e,
    );
    expect(refused).toBeInstanceOf(ConflictError);
    expect(refused.message).toContain("C1 has stock history");
    expect(await hiddenNames(used.id)).toEqual(["C1"]);
  });

  it("stays drawable and in step with the ledger through a long run of merges, splits and undos", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 4, cols: 5 });
    const names = ["A1", "B1", "C2", "D3", "E4", "A4", "B3"];
    for (const [i, n] of names.entries()) {
      const c = await cell(box.id, n);
      const item = await stockIn(c.id, 1 + i, undefined, `Part ${i}`);
      if (i % 2 === 0)
        await makeMovement(t.db, item.id, (await cell(box.id, "C1")).id, 2);
    }
    // A fixed pseudo-random walk (no flakiness): merge a rectangle, maybe undo it,
    // split something. Every step either works or is refused whole.
    let seed = 12345;
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    for (let step = 0; step < 60; step++) {
      const r = random(4);
      const c = random(5);
      const rows = 1 + random(Math.min(2, 4 - r));
      const cols = 1 + random(Math.min(3, 5 - c));
      const chosen = rect(r, c, rows, cols);
      const before = await stockRows();
      const mode = random(3);
      try {
        if (mode < 2) {
          const merged = await mergeCompartments(t.db, box.id, chosen);
          if (random(2) === 0) {
            await splitCompartment(t.db, merged.compartment.id, {
              placements: merged.undo.split.placements,
            });
            expect(await stockRows()).toEqual(before);
          }
        } else {
          const grid = await getBoxGrid(t.db, box.id);
          const big = grid.compartments.filter(
            (x) => x.rowSpan > 1 || x.colSpan > 1,
          );
          const pick = big[random(Math.max(1, big.length))];
          if (pick) await splitCompartment(t.db, pick.id);
        }
      } catch (error) {
        expect(error).toBeInstanceOf(ValidationError);
        expect(await stockRows()).toEqual(before);
      }
      await expectBoxesDrawable();
    }
  });
});

describe("two requests at once leave a box its map can draw", () => {
  it("two merges of overlapping rectangles: one wins, the other is refused whole", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 3 });
    const item = await stockIn((await cell(box.id, "B1")).id, 5);
    const results = await Promise.allSettled([
      mergeCompartments(t.db, box.id, rect(0, 0, 1, 2)),
      mergeCompartments(t.db, box.id, rect(0, 1, 2, 2)),
    ]);
    expect(
      results.filter((r) => r.status === "fulfilled").length,
    ).toBeGreaterThanOrEqual(1);
    for (const r of results) {
      if (r.status === "rejected")
        expect(r.reason).toBeInstanceOf(ConflictError);
    }
    await expectBoxesDrawable();
    const rows = await stockRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain(`${item.id}|`);
    expect(rows[0]).toMatch(/\|5$/);
  });

  it("a merge and a split of the same compartment: whichever is second sees the first's result", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    const merged = await mergeCells(t.db, box.id, rect(0, 0, 1, 2));
    const results = await Promise.allSettled([
      splitCompartment(t.db, merged.id),
      mergeCompartments(t.db, box.id, rect(0, 0, 1, 3)),
    ]);
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
    await expectBoxesDrawable();
  });

  it("a merge and a resize at once: the box ends with every cell covered", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 3 });
    await Promise.allSettled([
      mergeCompartments(t.db, box.id, rect(0, 1, 2, 2)),
      resizeBox(t.db, box.id, { rows: 2, cols: 2 }),
    ]);
    await expectBoxesDrawable();
    const grid = await getBoxGrid(t.db, box.id);
    expect(grid.uncovered).toEqual([]);
  });

  it("stock put into a cell while it is merged lands in the merged compartment or is refused with the hidden-cell sentence", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    const b1 = await cell(box.id, "B1");
    const item = await makeItem(t.db);
    const results = await Promise.allSettled([
      mergeCompartments(t.db, box.id, rect(0, 0, 1, 2)),
      moveStockIntoNew(item.id, b1.id),
    ]);
    expect(results[0]?.status).toBe("fulfilled");
    const put = results[1];
    if (put?.status === "rejected") {
      expect(String(put.reason.message)).toBe(
        "B1 is part of A1-B1 now. Put it in A1-B1, or split A1-B1 first.",
      );
    }
    await expectBoxesDrawable();
  });

  async function moveStockIntoNew(itemId: string, locationId: string) {
    const { adjustStock } = await import("./stock");
    return adjustStock(
      t.db,
      { itemId, locationId, delta: 4, reason: "receive" },
      "user:test",
    );
  }

  it("a merge waits for a stock check that is being started, then refuses it", async (ctx) => {
    if (t.kind !== "postgres") return ctx.skip();
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => {};
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    // startCheck: the shared tree lock, then the check row, not yet committed.
    const starting = t.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock_shared(hashtext('bindex.locations.tree'))`,
      );
      await tx.insert(stockChecks).values({ scopeLocationId: box.id });
      locked();
      await held;
    });
    await isLocked;
    let settled = false;
    const merging = mergeCompartments(t.db, box.id, rect(0, 0, 1, 2)).then(
      (r) => {
        settled = true;
        return r;
      },
      (e) => {
        settled = true;
        throw e;
      },
    );
    merging.catch(() => {});
    try {
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(settled).toBe(false);
    } finally {
      // A failed assertion must not leave the held transaction open.
      release();
      await starting;
    }
    const error = await merging.catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toMatch(
      /is open and covers B\. Finish or abandon it, then merge\./,
    );
    expect(await hiddenNames(box.id)).toEqual([]);
  });

  it("a merge waits for a take-out that is in progress and moves what is left, instead of reading a stale quantity and aborting", async (ctx) => {
    if (t.kind !== "postgres") return ctx.skip();
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const item = await stockIn(b1.id, 10);
    const { adjustStock } = await import("./stock");
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => {};
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    // A take-out of 3 that has written its row and not yet committed.
    const takeOut = t.db.transaction(async (tx) => {
      await adjustStock(
        tx,
        { itemId: item.id, locationId: b1.id, delta: -3, reason: "consume" },
        "user:test",
      );
      locked();
      await held;
    });
    await isLocked;
    let settled = false;
    const merging = mergeCompartments(t.db, box.id, rect(0, 0, 1, 2)).then(
      (r) => {
        settled = true;
        return r;
      },
    );
    merging.catch(() => {});
    try {
      await new Promise((resolve) => setTimeout(resolve, 400));
      // The merge is waiting for the stock row, not reading around it.
      expect(settled).toBe(false);
    } finally {
      release();
      await takeOut;
    }
    const merged = await merging;
    expect(merged.undo.split.placements).toEqual([
      { itemId: item.id, cellId: b1.id, qty: 7 },
    ]);
    expect(await stockRows()).toEqual([`${item.id}|${a1.id}|7`]);
    await expectBoxesDrawable();
  });

  it("a take-out that waits for the merge's rows cannot abort it, and the part is not lost", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const item = await stockIn(b1.id, 10);
    const { adjustStock } = await import("./stock");
    const results = await Promise.allSettled([
      mergeCompartments(t.db, box.id, rect(0, 0, 1, 2)),
      adjustStock(
        t.db,
        { itemId: item.id, locationId: b1.id, delta: -3, reason: "consume" },
        "user:test",
      ),
    ]);
    expect(results[0]?.status).toBe("fulfilled");
    // The take-out either ran first (7 move) or found the part moved away.
    const rows = await t.db
      .select()
      .from(stock)
      .where(eq(stock.itemId, item.id));
    expect(rows.length).toBe(1);
    expect(rows[0]?.locationId).toBe(a1.id);
    expect([7, 10]).toContain(rows[0]?.qty);
    await expectBoxesDrawable();
  });

  it("a merge refuses a box whose latest layer is not older than its own clock: the layers stay in the order of the merges", async () => {
    // A merge's `now()` is fixed when its transaction begins, before the tree
    // lock. One that began before another merge of the box committed would
    // stamp its layer older than that one's; here the earlier layer is made to
    // look as if it was committed after this merge began.
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    await mergeCells(t.db, box.id, rect(0, 0, 1, 2));
    await t.db.execute(
      sql`update locations set archived_at = now() + interval '1 hour'
           where parent_id = ${box.id} and archived_at is not null`,
    );
    const error = await mergeCompartments(t.db, box.id, rect(0, 0, 1, 3)).then(
      () => null,
      (e) => e,
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toBe(
      "Another change to B was saved at the same moment. Try again.",
    );
    // Whole refusal: nothing was hidden or moved.
    expect(await hiddenNames(box.id)).toEqual(["B1"]);
    expect(await compartmentNames(box.id)).toEqual(["A1-B1", "C1"]);
    // A box with no layer in the future is not affected.
    const { box: other } = await createBox(t.db, {
      name: "O",
      rows: 1,
      cols: 3,
    });
    await mergeCells(t.db, other.id, rect(0, 0, 1, 2));
    const outer = await mergeCompartments(t.db, other.id, rect(0, 0, 1, 3));
    expect(outer.hidden.map((h) => h.name)).toEqual(["C1"]);
  });

  it("two merges of one box that began in the other order: the outer one is refused or stamped later, and its Undo and split work", async (ctx) => {
    if (t.kind !== "postgres") return ctx.skip();
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The outer merge's transaction begins (and `now()` is fixed) first, and
    // then waits; the inner merge begins, commits, and the outer one goes on.
    const early = t.db.transaction(async (tx) => {
      await tx.execute(sql`select now()`);
      await gate;
      return mergeCompartments(tx, box.id, rect(0, 0, 1, 3));
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    await mergeCompartments(t.db, box.id, rect(0, 0, 1, 2));
    release();
    const outerError = await early.then(
      () => null,
      (e) => e,
    );
    expect(outerError).toBeInstanceOf(ConflictError);
    expect(outerError.message).toMatch(
      /saved at the same moment\. Try again\./,
    );
    // Trying again works, and its Undo and its split bring the cells back.
    const merged = await mergeCompartments(t.db, box.id, rect(0, 0, 1, 3));
    expect(merged.hidden.map((h) => h.name)).toEqual(["C1"]);
    const undone = await splitCompartment(t.db, merged.compartment.id, {
      placements: merged.undo.split.placements,
    });
    expect(undone.compartments.map((c) => c.name)).toEqual(["A1-B1", "C1"]);
    await expectBoxesDrawable();
  });

  it("a split waits for a take-out that is in progress, then refuses the Undo whose placements were made for the old quantity", async (ctx) => {
    if (t.kind !== "postgres") return ctx.skip();
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    const b1 = await cell(box.id, "B1");
    const item = await stockIn(b1.id, 10);
    const merged = await mergeCompartments(t.db, box.id, rect(0, 0, 1, 2));
    const { adjustStock } = await import("./stock");
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => {};
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    // A take-out of 3 from the merged compartment, written and not committed.
    const takeOut = t.db.transaction(async (tx) => {
      await adjustStock(
        tx,
        {
          itemId: item.id,
          locationId: merged.compartment.id,
          delta: -3,
          reason: "consume",
        },
        "user:test",
      );
      locked();
      await held;
    });
    await isLocked;
    let settled = false;
    const undoing = splitCompartment(t.db, merged.compartment.id, {
      placements: merged.undo.split.placements,
    }).then(
      (r) => {
        settled = true;
        return r;
      },
      (e) => {
        settled = true;
        throw e;
      },
    );
    undoing.catch(() => {});
    try {
      await new Promise((resolve) => setTimeout(resolve, 400));
      // The split is waiting for the stock row, not reading the old quantity.
      expect(settled).toBe(false);
    } finally {
      release();
      await takeOut;
    }
    const error = await undoing.catch((e) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.details).toMatchObject({ reason: "placements" });
    // Nothing moved: the 7 that are left are still in the merged compartment.
    expect(await stockRows()).toEqual([
      `${item.id}|${merged.compartment.id}|7`,
    ]);
    expect(await hiddenNames(box.id)).toEqual(["B1"]);
    await expectBoxesDrawable();
  });
});

describe("the small rules of a bin grid that the place services keep", () => {
  async function drawerWithGrid(name = "Drawer 2") {
    return makeLocation(t.db, {
      kind: "drawer",
      name,
      gridRows: 12,
      gridCols: 18,
    });
  }

  /** Puts a bin on the grid the way the bin services will: both positions set. */
  async function place(binId: string, rowIdx: number, colIdx: number) {
    await t.db
      .update(locations)
      .set({ rowIdx, colIdx })
      .where(eq(locations.id, binId));
  }

  it("archiveLocation clears a positioned bin's position, in the same step", async () => {
    const drawer = await drawerWithGrid();
    const bin = await createLocation(t.db, {
      kind: "box",
      name: "Bin 1",
      parentId: drawer.id,
    });
    await place(bin.id, 2, 4);
    const archived = await archiveLocation(t.db, bin.id);
    expect(archived.archivedAt).not.toBeNull();
    expect([archived.rowIdx, archived.colIdx]).toEqual([null, null]);
  });

  it("unarchiveLocation leaves it off the grid and gives a box of one cell the footprint of a unit", async () => {
    const drawer = await drawerWithGrid();
    const bin = await createLocation(t.db, {
      kind: "box",
      name: "Bin 1",
      parentId: drawer.id,
    });
    await place(bin.id, 2, 4);
    await archiveLocation(t.db, bin.id);
    await t.db
      .update(locations)
      .set({ rowSpan: 1, colSpan: 1 })
      .where(eq(locations.id, bin.id));
    const back = await unarchiveLocation(t.db, bin.id);
    expect([back.rowIdx, back.colIdx]).toEqual([null, null]);
    expect([back.rowSpan, back.colSpan]).toEqual([2, 2]);
  });

  it("moveLocation clears the position of a bin that moves to another parent", async () => {
    const drawer = await drawerWithGrid();
    const other = await drawerWithGrid("Drawer 3");
    const bin = await createLocation(t.db, {
      kind: "box",
      name: "Bin 1",
      parentId: drawer.id,
    });
    await place(bin.id, 2, 4);
    const moved = await moveLocation(t.db, bin.id, other.id);
    expect([moved.rowIdx, moved.colIdx]).toEqual([null, null]);
    // Between two bin grids it keeps its footprint.
    expect([moved.rowSpan, moved.colSpan]).toEqual([2, 2]);
    await t.db
      .update(locations)
      .set({ rowSpan: 3, colSpan: 4 })
      .where(eq(locations.id, bin.id));
    const again = await moveLocation(t.db, bin.id, drawer.id);
    expect([again.rowSpan, again.colSpan]).toEqual([3, 4]);
  });

  it("a box standing on one bin grid keeps its spans, even 1 x 1, when it moves to another (the arrival rule is for a box that comes from outside)", async () => {
    const drawer = await drawerWithGrid();
    const other = await drawerWithGrid("Drawer 3");
    const bin = await createLocation(t.db, {
      kind: "box",
      name: "Bin 1",
      parentId: drawer.id,
    });
    // Made in a bin grid it is 2 x 2; give it the footprint of one cell.
    await t.db
      .update(locations)
      .set({ rowSpan: 1, colSpan: 1 })
      .where(eq(locations.id, bin.id));
    const moved = await moveLocation(t.db, bin.id, other.id);
    expect([moved.rowSpan, moved.colSpan]).toEqual([1, 1]);
    // A 2 x 2 box keeps 2 x 2 on the way back.
    await t.db
      .update(locations)
      .set({ rowSpan: 2, colSpan: 2 })
      .where(eq(locations.id, bin.id));
    const back = await moveLocation(t.db, bin.id, drawer.id);
    expect([back.rowSpan, back.colSpan]).toEqual([2, 2]);
  });

  it("a box made in a bin grid, or brought to one from a shelf, takes one unit (2 x 2 cells)", async () => {
    const drawer = await drawerWithGrid();
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const made = await createLocation(t.db, {
      kind: "box",
      name: "Bin 1",
      parentId: drawer.id,
    });
    expect([made.rowSpan, made.colSpan]).toEqual([2, 2]);
    const organiser = await createBox(t.db, {
      name: "Box 05",
      rows: 2,
      cols: 2,
      parentId: drawer.id,
    });
    expect([organiser.box.rowSpan, organiser.box.colSpan]).toEqual([2, 2]);
    const fromShelf = await createLocation(t.db, {
      kind: "box",
      name: "Bin 2",
      parentId: shelf.id,
    });
    expect([fromShelf.rowSpan, fromShelf.colSpan]).toEqual([1, 1]);
    const arrived = await moveLocation(t.db, fromShelf.id, drawer.id);
    expect([arrived.rowSpan, arrived.colSpan]).toEqual([2, 2]);
    // Not a box, and not a bin grid: nothing changes.
    const tray = await createLocation(t.db, {
      kind: "other",
      name: "Tray",
      parentId: drawer.id,
    });
    expect([tray.rowSpan, tray.colSpan]).toEqual([1, 1]);
    const plain = await createLocation(t.db, {
      kind: "box",
      name: "Plain",
      parentId: shelf.id,
    });
    expect([plain.rowSpan, plain.colSpan]).toEqual([1, 1]);
  });

  it("a bin grid holds boxes, places and items but never a compartment; an organiser box still only compartments", async () => {
    const drawer = await drawerWithGrid();
    await expect(
      createLocation(t.db, { kind: "box", name: "Bin", parentId: drawer.id }),
    ).resolves.toBeDefined();
    await expect(
      createLocation(t.db, {
        kind: "other",
        name: "Tray",
        parentId: drawer.id,
      }),
    ).resolves.toBeDefined();
    await expect(
      createLocation(t.db, {
        kind: "compartment",
        name: "A1",
        parentId: drawer.id,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    const { box } = await createBox(t.db, { name: "Box 01", rows: 2, cols: 2 });
    await expect(
      createLocation(t.db, { kind: "box", name: "Inner", parentId: box.id }),
    ).rejects.toThrow(/its cells are compartments/);
    const loose = await createLocation(t.db, { kind: "box", name: "Loose" });
    await expect(moveLocation(t.db, loose.id, box.id)).rejects.toThrow(
      /its cells are compartments/,
    );
  });

  it("getTree gives every place its height and what a cell is: 2 on a bin grid, 1 in an organiser box, null without a grid", async () => {
    const drawer = await drawerWithGrid();
    const bin = await createLocation(t.db, {
      kind: "box",
      name: "Bin 1",
      parentId: drawer.id,
    });
    await t.db
      .update(locations)
      .set({ heightUnits: 6 })
      .where(eq(locations.id, bin.id));
    const { box } = await createBox(t.db, { name: "Box 01", rows: 2, cols: 2 });
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const tree = await getTree(t.db);
    const find = (
      nodes: typeof tree,
      id: string,
    ): (typeof tree)[number] | undefined => {
      for (const n of nodes) {
        if (n.id === id) return n;
        const deeper = find(n.children, id);
        if (deeper) return deeper;
      }
      return undefined;
    };
    expect(find(tree, drawer.id)).toMatchObject({
      cellsPerUnit: 2,
      heightUnits: null,
      gridRows: 12,
      gridCols: 18,
    });
    expect(find(tree, bin.id)).toMatchObject({
      cellsPerUnit: null,
      heightUnits: 6,
      rowSpan: 2,
    });
    expect(find(tree, box.id)).toMatchObject({
      cellsPerUnit: 1,
      heightUnits: null,
      gridRows: 2,
    });
    expect(find(tree, shelf.id)).toMatchObject({
      cellsPerUnit: null,
      heightUnits: null,
    });
  });
});

describe("getResizePlan and resizeBox with expectRemoved", () => {
  /** Every table a resize could touch, as counts, plus the grid. */
  async function snapshot(boxId: string) {
    const box = await getLocation(t.db, boxId);
    return {
      locations: await countRows(locations),
      codes: await countRows(publicCodes),
      stock: (await t.db.select().from(stock)).length,
      movements: (await t.db.select().from(stockMovements)).length,
      grid: [box?.gridRows, box?.gridCols],
      names: await compartmentNames(boxId),
      hidden: await hiddenNames(boxId),
    };
  }

  it("names what goes, in map order, and writes nothing", async () => {
    const { box } = await createBox(t.db, { name: "Box 06", rows: 3, cols: 3 });
    await stockIn((await cell(box.id, "A1")).id, 2);
    const before = await snapshot(box.id);
    const plan = await getResizePlan(t.db, box.id, { rows: 2, cols: 2 });
    expect(plan.rows).toBe(2);
    expect(plan.cols).toBe(2);
    expect(plan.adds).toBe(0);
    expect(plan.removes.map((r) => r.name)).toEqual([
      "C1",
      "C2",
      "A3",
      "B3",
      "C3",
    ]);
    expect(plan.removes.every((r) => r.code && r.hiddenCells === 0)).toBe(true);
    expect(await snapshot(box.id)).toEqual(before);
    // The plan is what the resize then does.
    const done = await resizeBox(t.db, box.id, { rows: 2, cols: 2 });
    expect(done.removed.map((r) => r.id)).toEqual(
      plan.removes.map((r) => r.id),
    );
  });

  it("counts the cells a merge hid inside a merged compartment", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 3, cols: 4 });
    await mergeCompartments(t.db, box.id, rect(1, 2, 2, 2));
    const plan = await getResizePlan(t.db, box.id, { rows: 3, cols: 2 });
    expect(plan.removes.map((r) => [r.name, r.hiddenCells])).toEqual([
      ["C1", 0],
      ["D1", 0],
      ["C2-D3", 3],
    ]);
    expect(await hiddenNames(box.id)).toEqual(["D2", "C3", "D3"]);
  });

  it("counts the cells a grow would add, and both at once", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 3 });
    expect(await getResizePlan(t.db, box.id, { rows: 3, cols: 4 })).toEqual({
      rows: 3,
      cols: 4,
      removes: [],
      adds: 6,
    });
    const both = await getResizePlan(t.db, box.id, { rows: 3, cols: 2 });
    expect(both.removes.map((r) => r.name)).toEqual(["C1", "C2"]);
    expect(both.adds).toBe(2);
    expect(await getResizePlan(t.db, box.id, { rows: 2, cols: 3 })).toEqual({
      rows: 2,
      cols: 3,
      removes: [],
      adds: 0,
    });
  });

  it("throws what resizeBox throws, in the same words, for every refusal", async () => {
    const same = async (
      boxId: string,
      size: { rows: number; cols: number },
    ) => {
      const planned = await getResizePlan(t.db, boxId, size).catch((e) => e);
      const resized = await resizeBox(t.db, boxId, size).catch((e) => e);
      expect(planned).toBeInstanceOf(ConflictError);
      expect(resized).toBeInstanceOf(ConflictError);
      expect(planned.message).toBe(resized.message);
      expect(planned.details).toEqual(resized.details);
      return planned as ConflictError;
    };
    // A stock row (even at 0).
    const { box: held } = await createBox(t.db, {
      name: "H",
      rows: 2,
      cols: 2,
    });
    await stockIn((await cell(held.id, "B2")).id, 0);
    expect((await same(held.id, { rows: 2, cols: 1 })).message).toContain("B2");
    // History only.
    const { box: used } = await createBox(t.db, {
      name: "U",
      rows: 2,
      cols: 2,
    });
    await usedAndEmptied((await cell(used.id, "B1")).id);
    expect((await same(used.id, { rows: 2, cols: 1 })).message).toContain(
      "B1 has stock history",
    );
    // A stock check line.
    const { box: checked } = await createBox(t.db, {
      name: "C",
      rows: 1,
      cols: 2,
    });
    const [check] = await t.db
      .insert(stockChecks)
      .values({
        scopeLocationId: (await cell(checked.id, "A1")).id,
        status: "committed",
      })
      .returning();
    const item = await makeItem(t.db);
    await t.db.insert(stockCheckLines).values({
      checkId: check?.id ?? "",
      itemId: item.id,
      locationId: (await cell(checked.id, "B1")).id,
      expectedQty: 0,
    });
    expect((await same(checked.id, { rows: 1, cols: 1 })).message).toContain(
      "B1 has a stock check",
    );
    // A merged compartment across the new edge.
    const { box: merged } = await createBox(t.db, {
      name: "M",
      rows: 2,
      cols: 4,
    });
    await mergeCompartments(t.db, merged.id, rect(0, 1, 1, 2));
    expect((await same(merged.id, { rows: 2, cols: 2 })).message).toMatch(
      /B1-C1 is merged across the new edge/,
    );
    // A taken name.
    const { box: named } = await createBox(t.db, {
      name: "N",
      rows: 1,
      cols: 2,
    });
    await updateLocation(t.db, (await cell(named.id, "B1")).id, { name: "C1" });
    expect((await same(named.id, { rows: 1, cols: 3 })).message).toContain(
      '"C1"',
    );
    // A used hidden cell inside a removed merged compartment.
    const { box: hidden } = await createBox(t.db, {
      name: "X",
      rows: 1,
      cols: 3,
    });
    await usedAndEmptied((await cell(hidden.id, "C1")).id);
    await mergeCompartments(t.db, hidden.id, rect(0, 1, 1, 2));
    expect((await same(hidden.id, { rows: 1, cols: 1 })).message).toContain(
      "C1 has stock history",
    );
  });

  it("checks the size and the box like resizeBox does", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    await expect(
      getResizePlan(t.db, box.id, { rows: 13, cols: 2 }),
    ).rejects.toBeInstanceOf(ValidationError);
    const bin = await createLocation(t.db, { kind: "box", name: "Bin" });
    await expect(
      getResizePlan(t.db, bin.id, { rows: 2, cols: 2 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await archiveLocation(t.db, box.id);
    await expect(
      getResizePlan(t.db, box.id, { rows: 1, cols: 1 }),
    ).rejects.toThrow(/is archived/);
    await expect(
      getResizePlan(t.db, "00000000-0000-4000-8000-000000000000", {
        rows: 1,
        cols: 1,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("resizes when expectRemoved is exactly what goes, in any order", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 3 });
    await mergeCompartments(t.db, box.id, rect(0, 2, 2, 1));
    const plan = await getResizePlan(t.db, box.id, { rows: 2, cols: 2 });
    const done = await resizeBox(
      t.db,
      box.id,
      { rows: 2, cols: 2 },
      { expectRemoved: plan.removes.map((r) => r.id).reverse() },
    );
    expect(done.removed.map((r) => r.name)).toEqual(["C1-C2"]);
    expect(await compartmentNames(box.id)).toEqual(["A1", "B1", "A2", "B2"]);
    expect(await hiddenNames(box.id)).toEqual([]);
  });

  it("with an empty expectRemoved, a grow goes through and a shrink is refused", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    const grown = await resizeBox(
      t.db,
      box.id,
      { rows: 2, cols: 3 },
      { expectRemoved: [] },
    );
    expect(grown.added.map((a) => a.name)).toEqual(["C1", "C2"]);
    const refused = await resizeBox(
      t.db,
      box.id,
      { rows: 2, cols: 2 },
      { expectRemoved: [] },
    ).catch((e) => e);
    expect(refused).toBeInstanceOf(ConflictError);
    expect(await compartmentNames(box.id)).toHaveLength(6);
  });

  it("refuses, changing nothing, when what goes is no longer what was shown", async () => {
    const message = (name: string) =>
      `${name} changed since this was shown. Close this and press Resize grid again.`;
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 3 });
    const plan = await getResizePlan(t.db, box.id, { rows: 2, cols: 2 });
    const shown = plan.removes.map((r) => r.id);
    const before = await snapshot(box.id);

    // One of them was deleted (through the API) after the plan.
    const gone = await cell(box.id, "C2");
    await t.db.delete(locations).where(eq(locations.id, gone.id));
    const afterDelete = await snapshot(box.id);
    const first = await resizeBox(
      t.db,
      box.id,
      { rows: 2, cols: 2 },
      { expectRemoved: shown },
    ).catch((e) => e);
    expect(first).toBeInstanceOf(ConflictError);
    expect(first.message).toBe(message("B"));
    expect(await snapshot(box.id)).toEqual(afterDelete);
    expect(afterDelete.locations).toBe(before.locations - 1);

    // One was added past the edge after the plan: a bigger grow-then-shrink.
    const { box: other } = await createBox(t.db, {
      name: "Other",
      rows: 2,
      cols: 3,
    });
    const otherPlan = await getResizePlan(t.db, other.id, { rows: 2, cols: 2 });
    await resizeBox(t.db, other.id, { rows: 3, cols: 3 });
    const extra = await getResizePlan(t.db, other.id, { rows: 2, cols: 2 });
    expect(extra.removes.length).toBeGreaterThan(otherPlan.removes.length);
    const mid = await snapshot(other.id);
    const second = await resizeBox(
      t.db,
      other.id,
      { rows: 2, cols: 2 },
      { expectRemoved: otherPlan.removes.map((r) => r.id) },
    ).catch((e) => e);
    expect(second).toBeInstanceOf(ConflictError);
    expect(second.message).toBe(message("Other"));
    expect(await snapshot(other.id)).toEqual(mid);
  });

  it("refuses an expectRemoved that names something else, and a plan for no change", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    const a1 = await cell(box.id, "A1");
    const wrong = await resizeBox(
      t.db,
      box.id,
      { rows: 1, cols: 2 },
      { expectRemoved: [a1.id] },
    ).catch((e) => e);
    expect(wrong).toBeInstanceOf(ConflictError);
    expect(await compartmentNames(box.id)).toEqual(["A1", "B1", "C1"]);
    const unchanged = await resizeBox(
      t.db,
      box.id,
      { rows: 1, cols: 3 },
      { expectRemoved: [a1.id] },
    ).catch((e) => e);
    expect(unchanged).toBeInstanceOf(ConflictError);
  });

  it("an Undo of a grow goes through when the box is as the grow left it, and is refused when it grew again", async () => {
    const { box } = await createBox(t.db, { name: "Box 06", rows: 2, cols: 2 });
    const grown = await resizeBox(
      t.db,
      box.id,
      { rows: 2, cols: 3 },
      { expectRemoved: [] },
    );
    const addedIds = grown.added.map((a) => a.id);
    expect(addedIds).toHaveLength(2);
    // As the grow left it: the shrink back removes exactly what the grow added.
    const back = await resizeBox(
      t.db,
      box.id,
      { rows: 2, cols: 2 },
      { expectRemoved: addedIds },
    );
    expect(back.removed.map((r) => r.id).sort()).toEqual([...addedIds].sort());
    expect(await compartmentNames(box.id)).toEqual(["A1", "B1", "A2", "B2"]);

    // Grown, then grown again somewhere else: the Undo would remove more.
    const again = await resizeBox(t.db, box.id, { rows: 2, cols: 3 });
    const firstGrow = again.added.map((a) => a.id);
    await resizeBox(t.db, box.id, { rows: 2, cols: 4 });
    const before = await snapshot(box.id);
    const refused = await resizeBox(
      t.db,
      box.id,
      { rows: 2, cols: 2 },
      { expectRemoved: firstGrow },
    ).catch((e) => e);
    expect(refused).toBeInstanceOf(ConflictError);
    expect(refused.details).toEqual({ reason: "resize-changed" });
    expect(await snapshot(box.id)).toEqual(before);
    expect(before.grid).toEqual([2, 4]);
  });

  it("resizeBox without the argument behaves as before", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 3 });
    const done = await resizeBox(t.db, box.id, { rows: 2, cols: 2 });
    expect(done.removed.map((r) => r.name)).toEqual(["C1", "C2"]);
    expect(await getResizePlan(t.db, box.id, { rows: 2, cols: 2 })).toEqual({
      rows: 2,
      cols: 2,
      removes: [],
      adds: 0,
    });
  });
});

describe("loose contents when a place is deleted or its removal is described", () => {
  let mediaDir: string;
  const saved: Record<string, string | undefined> = {};

  beforeAll(async () => {
    mediaDir = await makeMediaDir();
    for (const name of ["MEDIA_DIR", "DATABASE_URL"])
      saved[name] = process.env[name];
    process.env.MEDIA_DIR = mediaDir;
    process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex_unused";
    resetEnvCache();
  });

  afterAll(async () => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    resetEnvCache();
    await rm(mediaDir, { recursive: true, force: true });
  });

  let pictures = 0;
  const picture = () => {
    pictures += 1;
    return makePlainPhoto(300 + pictures, 200);
  };
  const fileExists = (key: string) =>
    stat(resolveMediaPath(mediaDir, key)).then(
      () => true,
      () => false,
    );
  const SENTENCE = "Its photos and lists of loose contents go with it.";

  /** Drawer 2 > Bin 4, both plain (no grid). */
  async function drawerWithBin() {
    const drawer = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
    });
    const bin = await createLocation(t.db, {
      parentId: drawer.id,
      kind: "box",
      name: "Bin 4",
    });
    return { drawer, bin };
  }

  it("deletes a free photo of a place in the subtree with its row at once, and its files after", async () => {
    const { drawer, bin } = await drawerWithBin();
    const own = await storePlacePhoto(t.db, {
      locationId: drawer.id,
      bytes: await picture(),
    });
    const inner = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    const rows = await t.db.select().from(photos);
    const keys = rows.flatMap((r) => [r.storageKey, r.thumbKey]);
    expect(keys).toHaveLength(4);
    await saveLooseLines(t.db, bin.id, { rev: 0, lines: ["Power bank"] });

    await deleteLocation(t.db, drawer.id);
    expect(await t.db.select().from(photos)).toEqual([]);
    expect(await t.db.select().from(looseContents)).toEqual([]);
    for (const key of keys) expect(await fileExists(key), key).toBe(false);
    expect([own.id, inner.id]).toHaveLength(2);
  });

  it("keeps a photo an item also has, only detaching it", async () => {
    const { bin } = await drawerWithBin();
    const item = await makeItem(t.db, { name: "Power bank" });
    const stored = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    await t.db
      .update(photos)
      .set({ itemId: item.id })
      .where(eq(photos.id, stored.id));
    await t.db
      .update(items)
      .set({ primaryPhotoId: stored.id })
      .where(eq(items.id, item.id));
    const [row] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, stored.id));

    await deleteLocation(t.db, bin.id);
    const [kept] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, stored.id));
    expect(kept?.itemId).toBe(item.id);
    expect(kept?.locationId).toBeNull();
    expect(await fileExists(row?.storageKey ?? "")).toBe(true);
  });

  it("leaves the files to the clean-up when it runs inside the caller's transaction", async () => {
    const { bin } = await drawerWithBin();
    const stored = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    const [row] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, stored.id));
    await transaction((tx) => deleteLocation(tx, bin.id), t.db);
    expect(await t.db.select().from(photos)).toEqual([]);
    expect(await fileExists(row?.storageKey ?? "")).toBe(true);
  });

  it("does not delete the photo of a place outside the subtree", async () => {
    const { drawer } = await drawerWithBin();
    const elsewhere = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf",
    });
    const stored = await storePlacePhoto(t.db, {
      locationId: elsewhere.id,
      bytes: await picture(),
    });
    await deleteLocation(t.db, drawer.id);
    expect(
      await t.db.select().from(photos).where(eq(photos.id, stored.id)),
    ).toHaveLength(1);
  });

  it("says which of a photo and a list the place or what is under it has, for the words of a delete", async () => {
    const { drawer, bin } = await drawerWithBin();
    const loose = async (id: string) => (await getRemovalState(t.db, id)).loose;
    expect(await loose(drawer.id)).toEqual({ photo: false, list: false });
    await saveLooseLines(t.db, bin.id, { rev: 0, lines: ["Power bank"] });
    expect(await loose(bin.id)).toEqual({ photo: false, list: true });
    expect(await loose(drawer.id)).toEqual({ photo: false, list: true });
    await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    expect(await loose(bin.id)).toEqual({ photo: true, list: true });
    await saveLooseLines(t.db, bin.id, { rev: 1, lines: [] });
    expect(await loose(drawer.id)).toEqual({ photo: true, list: false });
  });

  it("adds the sentence about photos and lists only when the subtree has one", async () => {
    const { drawer, bin } = await drawerWithBin();
    const plain =
      "Delete removes it and every place inside it. This cannot be undone.";
    expect((await getRemovalState(t.db, drawer.id)).sentences.delete).toBe(
      plain,
    );

    // An emptied list, or a suggestion with no photo, is not something that goes.
    await saveLooseLines(t.db, bin.id, { rev: 0, lines: ["x"] });
    await saveLooseLines(t.db, bin.id, { rev: 1, lines: [] });
    expect((await getRemovalState(t.db, drawer.id)).sentences.delete).toBe(
      plain,
    );

    await saveLooseLines(t.db, bin.id, { rev: 2, lines: ["Power bank"] });
    expect((await getRemovalState(t.db, bin.id)).sentences.delete).toBe(
      `${plain} ${SENTENCE}`,
    );
    expect((await getRemovalState(t.db, drawer.id)).sentences.delete).toBe(
      `${plain} ${SENTENCE}`,
    );

    await saveLooseLines(t.db, bin.id, { rev: 3, lines: [] });
    await storePlacePhoto(t.db, {
      locationId: drawer.id,
      bytes: await picture(),
    });
    expect((await getRemovalState(t.db, drawer.id)).sentences.delete).toBe(
      `${plain} ${SENTENCE}`,
    );
    expect((await getRemovalState(t.db, bin.id)).sentences.delete).toBe(plain);
    await removePlacePhoto(t.db, drawer.id);
    expect((await getRemovalState(t.db, drawer.id)).sentences.delete).toBe(
      plain,
    );
  });

  it("does not add the sentence to a refusal, and never blocks a delete or an archive", async () => {
    const { drawer, bin } = await drawerWithBin();
    const item = await makeItem(t.db);
    await storePlacePhoto(t.db, { locationId: bin.id, bytes: await picture() });
    await saveLooseLines(t.db, bin.id, { rev: 0, lines: ["Power bank"] });
    const withStock = await makeLocation(t.db, {
      kind: "box",
      name: "Counted",
      parentId: drawer.id,
    });
    await makeMovement(t.db, item.id, withStock.id, 2);
    const state = await getRemovalState(t.db, drawer.id);
    expect(state.canDelete).toBe(false);
    expect(state.sentences.delete).not.toContain("loose contents");
    // Archive works on a place that has a photo and a list.
    await expect(archiveLocation(t.db, bin.id)).resolves.toMatchObject({
      archivedAt: expect.any(Date),
    });
  });

  it("can delete a place that has a photo and a list when nothing is counted in it", async () => {
    const { bin } = await drawerWithBin();
    await storePlacePhoto(t.db, { locationId: bin.id, bytes: await picture() });
    await saveLooseLines(t.db, bin.id, { rev: 0, lines: ["Power bank"] });
    expect((await getRemovalState(t.db, bin.id)).canDelete).toBe(true);
    await expect(deleteLocation(t.db, bin.id)).resolves.toEqual({ deleted: 1 });
  });
});

describe("storage boxes and bags: what may hold what", () => {
  async function room() {
    return createLocation(t.db, { kind: "room", name: "Garage" });
  }
  async function storageBox(parentId?: string, name = "Box 07") {
    return createLocation(t.db, {
      kind: "storage_box",
      name,
      parentId: parentId ?? null,
    });
  }
  async function bagIn(parentId: string, name = "Bag 3") {
    return createLocation(t.db, { kind: "bag", name, parentId });
  }

  it("refuses a place, a bag and an organiser box inside a bag, with its sentence", async () => {
    const box = await storageBox();
    const bag = await bagIn(box.id);
    const sentence = `"Bag 3" is a bag; it holds things, not other places`;
    for (const kind of ["shelf", "bag", "storage_box", "other"] as const) {
      const error = await createLocation(t.db, {
        kind,
        name: "Inside",
        parentId: bag.id,
      }).catch((e) => e);
      expect(error, kind).toBeInstanceOf(ValidationError);
      expect(error.message).toBe(sentence);
    }
    const organiser = await createBox(t.db, {
      name: "Organiser",
      rows: 1,
      cols: 2,
      parentId: bag.id,
    }).catch((e) => e);
    expect(organiser).toBeInstanceOf(ValidationError);
    expect(organiser.message).toBe(sentence);
    expect(await listChildren(t.db, bag.id)).toEqual([]);
  });

  it("refuses moving a place into a bag and changes nothing", async () => {
    const garage = await room();
    const bag = await bagIn((await storageBox(garage.id)).id);
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
      parentId: garage.id,
    });
    await expect(moveLocation(t.db, shelf.id, bag.id)).rejects.toThrow(
      `"Bag 3" is a bag; it holds things, not other places`,
    );
    expect(await requireParent(shelf.id)).toBe(garage.id);
  });

  async function requireParent(id: string) {
    return (await getLocation(t.db, id))?.parentId;
  }

  it("refuses a storage box inside a storage box, by create and by move", async () => {
    const outer = await storageBox(undefined, "Box 07");
    const sentence = `"Box 07" is a storage box; another storage box does not go inside it`;
    const created = await createLocation(t.db, {
      kind: "storage_box",
      name: "Box 08",
      parentId: outer.id,
    }).catch((e) => e);
    expect(created).toBeInstanceOf(ValidationError);
    expect(created.message).toBe(sentence);
    const other = await storageBox(undefined, "Box 08");
    await expect(moveLocation(t.db, other.id, outer.id)).rejects.toThrow(
      sentence,
    );
    expect((await requireParent(other.id)) ?? null).toBeNull();
  });

  it("accepts a bag on a shelf, in a drawer and at the top level, a storage box in a cabinet and an organiser box in a storage box", async () => {
    const garage = await room();
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
      parentId: garage.id,
    });
    const drawer = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 1",
      parentId: garage.id,
    });
    const cabinet = await createLocation(t.db, {
      kind: "cabinet",
      name: "Cabinet",
      parentId: garage.id,
    });
    await expect(bagIn(shelf.id, "Bag 1")).resolves.toMatchObject({
      kind: "bag",
    });
    await expect(bagIn(drawer.id, "Bag 1")).resolves.toMatchObject({
      kind: "bag",
    });
    await expect(
      createLocation(t.db, { kind: "bag", name: "Bag 1" }),
    ).resolves.toMatchObject({ kind: "bag", parentId: null });
    await expect(storageBox(cabinet.id)).resolves.toMatchObject({
      kind: "storage_box",
    });
    await expect(storageBox()).resolves.toMatchObject({ parentId: null });
    const box = await storageBox(shelf.id, "Box 09");
    const organiser = await createBox(t.db, {
      name: "Organiser",
      rows: 2,
      cols: 2,
      parentId: box.id,
    });
    expect(organiser.compartments).toHaveLength(4);
    await expect(bagIn(box.id, "Bag 2")).resolves.toMatchObject({
      parentId: box.id,
    });
  });

  it("keeps today's rules: a bag may not go in an organiser box, a compartment or a bin grid's cell", async () => {
    const organiser = await createBox(t.db, {
      name: "Organiser",
      rows: 1,
      cols: 1,
    });
    await expect(bagIn(organiser.box.id, "Bag 1")).rejects.toBeInstanceOf(
      ValidationError,
    );
    const cell = organiser.compartments[0];
    await expect(bagIn(cell?.id as string, "Bag 1")).rejects.toThrow(
      /is a compartment/,
    );
  });

  it("accepts a stock row for an item in a bag", async () => {
    const bag = await bagIn((await storageBox()).id);
    await expect(stockIn(bag.id, 5)).resolves.toBeDefined();
    const [row] = await t.db
      .select()
      .from(stock)
      .where(eq(stock.locationId, bag.id));
    expect(row?.qty).toBe(5);
  });
});

describe("storage boxes: the order of what is in them", () => {
  async function storageBox(name = "Box 07", parentId: string | null = null) {
    return createLocation(t.db, { kind: "storage_box", name, parentId });
  }
  const sortOf = async (id: string) =>
    (await getLocation(t.db, id))?.sort as number;

  it("a place created in a storage box without a sort goes last; a given sort is kept", async () => {
    const box = await storageBox();
    const first = await createLocation(t.db, {
      kind: "bag",
      name: "Bag 1",
      parentId: box.id,
    });
    expect(first.sort).toBe(0);
    const second = await createLocation(t.db, {
      kind: "bag",
      name: "Bag 2",
      parentId: box.id,
    });
    expect(second.sort).toBe(1);
    const given = await createLocation(t.db, {
      kind: "bag",
      name: "Bag 3",
      parentId: box.id,
      sort: 7,
    });
    expect(given.sort).toBe(7);
    const after = await createLocation(t.db, {
      kind: "other",
      name: "Loose tray",
      parentId: box.id,
    });
    expect(after.sort).toBe(8);
    const organiser = await createBox(t.db, {
      name: "Organiser",
      rows: 1,
      cols: 1,
      parentId: box.id,
    });
    expect(organiser.box.sort).toBe(9);
    const sorted = await createBox(t.db, {
      name: "Sorted",
      rows: 1,
      cols: 1,
      parentId: box.id,
      sort: 2,
    });
    expect(sorted.box.sort).toBe(2);
  });

  it("counts an archived place when it looks for the last sort", async () => {
    const box = await storageBox();
    const a = await createLocation(t.db, {
      kind: "bag",
      name: "Bag 1",
      parentId: box.id,
      sort: 4,
    });
    await archiveLocation(t.db, a.id);
    const next = await createLocation(t.db, {
      kind: "bag",
      name: "Bag 2",
      parentId: box.id,
    });
    expect(next.sort).toBe(5);
  });

  it("a place in any other parent keeps sort 0 when none is given", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    await createLocation(t.db, {
      kind: "bag",
      name: "Bag 1",
      parentId: shelf.id,
      sort: 5,
    });
    const next = await createLocation(t.db, {
      kind: "bag",
      name: "Bag 2",
      parentId: shelf.id,
    });
    expect(next.sort).toBe(0);
  });

  it("places made or moved into a storage box at the same moment each take a sort of their own", async () => {
    const box = await storageBox();
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const strays = await Promise.all(
      [1, 2, 3].map((n) =>
        createLocation(t.db, {
          kind: "bag",
          name: `Stray ${n}`,
          parentId: shelf.id,
        }),
      ),
    );
    const results = await Promise.all([
      ...[1, 2, 3].map((n) =>
        createLocation(t.db, {
          kind: "bag",
          name: `Bag ${n}`,
          parentId: box.id,
        }),
      ),
      createBox(t.db, { name: "Tray 1", rows: 1, cols: 2, parentId: box.id }),
      createBox(t.db, { name: "Tray 2", rows: 1, cols: 2, parentId: box.id }),
      ...strays.map((stray) => moveLocation(t.db, stray.id, box.id)),
    ]);
    const sorts = results.map((result) =>
      "box" in result ? result.box.sort : result.sort,
    );
    expect(new Set(sorts).size).toBe(8);
    expect([...sorts].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("a place moved into a storage box goes last there", async () => {
    const box = await storageBox();
    await createLocation(t.db, {
      kind: "bag",
      name: "Bag 1",
      parentId: box.id,
      sort: 3,
    });
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const stray = await createLocation(t.db, {
      kind: "bag",
      name: "Bag 12",
      parentId: shelf.id,
      sort: 2,
    });
    const moved = await moveLocation(t.db, stray.id, box.id);
    expect(moved.sort).toBe(4);
    // Between two storage boxes: last again, not the old value.
    const other = await storageBox("Box 08");
    await createLocation(t.db, {
      kind: "bag",
      name: "Bag 1",
      parentId: other.id,
    });
    expect((await moveLocation(t.db, stray.id, other.id)).sort).toBe(1);
  });

  it("a bag with sort 7 moved to a shelf takes sort 0 and sits among the shelf's places by name", async () => {
    const box = await storageBox();
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    await createLocation(t.db, {
      kind: "other",
      name: "Zebra tray",
      parentId: shelf.id,
    });
    await createLocation(t.db, {
      kind: "other",
      name: "Alpha tray",
      parentId: shelf.id,
    });
    const bag = await createLocation(t.db, {
      kind: "bag",
      name: "Bag 5",
      parentId: box.id,
      sort: 7,
    });
    const moved = await moveLocation(t.db, bag.id, shelf.id);
    expect(moved.sort).toBe(0);
    expect((await listChildren(t.db, shelf.id)).map((p) => p.name)).toEqual([
      "Alpha tray",
      "Bag 5",
      "Zebra tray",
    ]);
    // To the top level, too.
    const again = await moveLocation(t.db, bag.id, box.id);
    expect(again.sort).toBe(0);
    await t.db
      .update(locations)
      .set({ sort: 9 })
      .where(eq(locations.id, bag.id));
    expect((await moveLocation(t.db, bag.id, null)).sort).toBe(0);
    expect(await sortOf(bag.id)).toBe(0);
  });

  it("a move to another parent that is not a storage box leaves sort alone", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const drawer = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer",
    });
    const bag = await createLocation(t.db, {
      kind: "bag",
      name: "Bag 5",
      parentId: shelf.id,
      sort: 6,
    });
    expect((await moveLocation(t.db, bag.id, drawer.id)).sort).toBe(6);
  });

  it("a move whose name is taken under the new parent is today's 409 and changes nothing", async () => {
    const box = await storageBox();
    await createLocation(t.db, {
      kind: "bag",
      name: "Bag 1",
      parentId: box.id,
    });
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const stray = await createLocation(t.db, {
      kind: "bag",
      name: "bag 1",
      parentId: shelf.id,
      sort: 3,
    });
    const error = await moveLocation(t.db, stray.id, box.id).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toMatch(
      /There is already a place called "bag 1" here/,
    );
    const after = await getLocation(t.db, stray.id);
    expect(after?.parentId).toBe(shelf.id);
    expect(after?.sort).toBe(3);
  });
});

describe("getRemovalState: bagCount and labelSent", () => {
  it("counts the live bags directly in a storage box, and 0 for any other place", async () => {
    const box = await createLocation(t.db, {
      kind: "storage_box",
      name: "Box 07",
    });
    const one = await createLocation(t.db, {
      kind: "bag",
      name: "Bag 1",
      parentId: box.id,
    });
    await createLocation(t.db, {
      kind: "bag",
      name: "Bag 2",
      parentId: box.id,
    });
    await createLocation(t.db, {
      kind: "other",
      name: "Tray",
      parentId: box.id,
    });
    const archived = await createLocation(t.db, {
      kind: "bag",
      name: "Bag 3",
      parentId: box.id,
    });
    await archiveLocation(t.db, archived.id);
    expect((await getRemovalState(t.db, box.id)).bagCount).toBe(2);
    expect((await getRemovalState(t.db, one.id)).bagCount).toBe(0);
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    await createLocation(t.db, {
      kind: "bag",
      name: "Bag 1",
      parentId: shelf.id,
    });
    expect((await getRemovalState(t.db, shelf.id)).bagCount).toBe(0);
  });

  it("labelSent is true for a sent or browser job on the place or on a place under it, never for failed, pending or cancelled", async () => {
    const box = await createLocation(t.db, {
      kind: "storage_box",
      name: "Box 07",
    });
    const bag = await createLocation(t.db, {
      kind: "bag",
      name: "Bag 1",
      parentId: box.id,
    });
    const job = (
      locationId: string,
      status: "sent" | "browser" | "failed" | "pending" | "cancelled",
    ) =>
      t.db
        .insert(labelPrintJobs)
        .values({ template: "place", locationId, status });
    expect((await getRemovalState(t.db, box.id)).labelSent).toBe(false);
    for (const status of ["failed", "pending", "cancelled"] as const) {
      await job(bag.id, status);
    }
    expect((await getRemovalState(t.db, box.id)).labelSent).toBe(false);
    expect((await getRemovalState(t.db, bag.id)).labelSent).toBe(false);
    await job(bag.id, "browser");
    expect((await getRemovalState(t.db, bag.id)).labelSent).toBe(true);
    expect((await getRemovalState(t.db, box.id)).labelSent).toBe(true);
    await t.db.delete(labelPrintJobs);
    await job(box.id, "sent");
    expect((await getRemovalState(t.db, box.id)).labelSent).toBe(true);
    expect((await getRemovalState(t.db, bag.id)).labelSent).toBe(false);
  });

  it("a printed label still blocks only a bin: a bag or a box with a sent label can be deleted", async () => {
    const box = await createLocation(t.db, {
      kind: "storage_box",
      name: "Box 07",
    });
    const bag = await createLocation(t.db, {
      kind: "bag",
      name: "Bag 1",
      parentId: box.id,
    });
    await t.db
      .insert(labelPrintJobs)
      .values({ template: "place", locationId: bag.id, status: "sent" });
    const state = await getRemovalState(t.db, box.id);
    expect(state.canDelete).toBe(true);
    await expect(deleteLocation(t.db, box.id)).resolves.toEqual({ deleted: 2 });
  });
});
