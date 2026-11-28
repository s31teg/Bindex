import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cellName, formatPath as formatPathFromLib } from "@/lib/grid";
import { resetData, rowsOf, setupTestDb } from "../../../test/helpers/db";
import { makeItem, makeMovement } from "../../../test/helpers/factories";
import {
  locations,
  publicCodes,
  stock,
  stockCheckLines,
  stockChecks,
} from "../db/schema";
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
import { moveStock, unassignLocation } from "./stock";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

/** The compartment of a box with this name. */
async function cell(boxId: string, name: string) {
  const [row] = await t.db
    .select()
    .from(locations)
    .where(and(eq(locations.parentId, boxId), eq(locations.name, name)));
  if (!row) throw new Error(`no compartment ${name}`);
  return row;
}

async function compartmentNames(boxId: string): Promise<string[]> {
  const rows = await t.db
    .select({ name: locations.name })
    .from(locations)
    .where(eq(locations.parentId, boxId))
    .orderBy(locations.rowIdx, locations.colIdx);
  return rows.map((r) => r.name);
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
  it("with no stocked cell keeps the top-left one, renamed to the range", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 4, cols: 4 });
    const a3 = await cell(box.id, "A3");
    const a3Code = (await getLocation(t.db, a3.id))?.code;
    const merged = await mergeCompartments(t.db, box.id, {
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
    for (const gone of ["B3", "C3", "A4", "B4", "C4"]) {
      expect(names).not.toContain(gone);
    }
    // The merged cells' codes are gone with them.
    expect(await countRows(publicCodes)).toBe(1 + 11);
    expect((await getBoxGrid(t.db, box.id)).uncovered).toEqual([]);
  });

  it("with one stocked cell keeps that one, with its stock and code", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 3, cols: 3 });
    const b2 = await cell(box.id, "B2");
    const b2Code = (await getLocation(t.db, b2.id))?.code;
    const item = await stockIn(b2.id, 7, undefined, "M3 nuts");
    const merged = await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 2,
    });
    expect(merged.id).toBe(b2.id);
    expect(merged.code).toBe(b2Code);
    expect(merged.name).toBe("A1-B2");
    expect([merged.rowIdx, merged.colIdx]).toEqual([0, 0]);
    const grid = await getBoxGrid(t.db, box.id);
    const mergedCell = grid.compartments.find((c) => c.id === b2.id);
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
  });

  it("with an empty stock row (quantity 0) on one cell, that cell still survives", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    const b1 = await cell(box.id, "B1");
    await stockIn(b1.id, 0);
    const merged = await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    expect(merged.id).toBe(b1.id);
    expect(merged.name).toBe("A1-B1");
  });

  it("refuses when two cells hold stock, naming them", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 2 });
    await stockIn((await cell(box.id, "A1")).id, 3);
    await stockIn((await cell(box.id, "B2")).id, 4);
    const before = await compartmentNames(box.id);
    const error = await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 2,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toContain("A1");
    expect(error.message).toContain("B2");
    expect(error.message).not.toContain("B1,");
    expect(
      error.details.compartments.map((c: { name: string }) => c.name),
    ).toEqual(["A1", "B2"]);
    expect(await compartmentNames(box.id)).toEqual(before);
  });

  it("counts ledger history as stock even when the stock row was removed", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    const a1 = await cell(box.id, "A1");
    const b1 = await cell(box.id, "B1");
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, a1.id, 5);
    await makeMovement(t.db, item.id, a1.id, -5);
    await t.db.delete(stock).where(eq(stock.locationId, a1.id));
    await stockIn(b1.id, 1);
    await expect(
      mergeCompartments(t.db, box.id, {
        rowIdx: 0,
        colIdx: 0,
        rowSpan: 1,
        colSpan: 2,
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("merges an already merged compartment with its neighbours", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 3 });
    await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    const merged = await mergeCompartments(t.db, box.id, {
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
  it("turns a merged compartment into single cells; the original keeps stock and code at the top-left", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 3, cols: 3 });
    const b2 = await cell(box.id, "B2");
    const item = await stockIn(b2.id, 9);
    const merged = await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 2,
    });
    const parts = await splitCompartment(t.db, merged.id);
    expect(parts.map((p) => p.name)).toEqual(["A1", "B1", "A2", "B2"]);
    expect(parts[0]?.id).toBe(b2.id);
    expect(parts[0]?.code).toBe(merged.code);
    expect(parts.every((p) => p.rowSpan === 1 && p.colSpan === 1)).toBe(true);
    expect(new Set(parts.map((p) => p.code)).size).toBe(4);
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
    const contents = await getContents(t.db, b2.id);
    expect(contents).toHaveLength(1);
    expect(contents[0]).toMatchObject({ itemId: item.id, qty: 9 });
    expect((await getBoxGrid(t.db, box.id)).uncovered).toEqual([]);
  });

  it("splits a 2 x 3 block in full", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 2, cols: 3 });
    const merged = await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 3,
    });
    const parts = await splitCompartment(t.db, merged.id);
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
    const merged = await mergeCompartments(t.db, box.id, {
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
    const merged = await mergeCompartments(t.db, box.id, {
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
  it("lets one used-and-emptied cell survive a merge with empty cells", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    const b1 = await cell(box.id, "B1");
    await usedAndEmptied(b1.id);
    const merged = await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    expect(merged.id).toBe(b1.id);
    expect(merged.name).toBe("A1-B1");
    expect(await compartmentNames(box.id)).toEqual(["A1-B1", "C1"]);
  });

  it("says plainly that cells with history cannot be removed, not that they hold stock", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    await usedAndEmptied((await cell(box.id, "A1")).id);
    await usedAndEmptied((await cell(box.id, "B1")).id);
    const error = await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toContain("A1 has stock history");
    expect(error.message).toContain("B1 has stock history");
    expect(error.message).toMatch(/cannot be removed/);
    expect(error.message).not.toMatch(/hold stock/);
    expect(error.message).not.toMatch(/Move or clear/);
    expect(
      error.details.compartments.map(
        (c: { name: string; stock: boolean; history: boolean }) => [
          c.name,
          c.stock,
          c.history,
        ],
      ),
    ).toEqual([
      ["A1", false, true],
      ["B1", false, true],
    ]);
    expect(await compartmentNames(box.id)).toEqual(["A1", "B1", "C1"]);
  });

  it("tells a cell that holds stock from one that only has history", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 2 });
    await stockIn((await cell(box.id, "A1")).id, 3);
    await usedAndEmptied((await cell(box.id, "B1")).id);
    const error = await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    }).catch((e) => e);
    expect(error.message).toContain("A1 holds stock");
    expect(error.message).toContain("B1 has stock history");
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

  it("a merge keeps the one cell with a stock check and names two that have one", async () => {
    const { box } = await createBox(t.db, { name: "B", rows: 1, cols: 3 });
    const b1 = await cell(box.id, "B1");
    await checkOn(b1.id);
    const merged = await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    expect(merged.id).toBe(b1.id);

    const c1 = await cell(box.id, "C1");
    await checkOn(c1.id);
    const error = await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 3,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toContain("has a stock check");
    expect(error.message).not.toMatch(/Related records/);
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
    const merged = await mergeCompartments(t.db, box.id, {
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
