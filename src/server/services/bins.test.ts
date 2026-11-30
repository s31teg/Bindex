import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  type BinChange,
  HEIGHT_MESSAGE,
  rectToCells,
  type UnitRect,
} from "@/lib/bin-grid";
import type { Span } from "@/lib/grid";
import { resetData, rowsOf, setupTestDb } from "../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
} from "../../../test/helpers/factories";
import {
  labelPrintJobs,
  locations,
  stock,
  stockCheckLines,
  stockChecks,
  stockMovements,
} from "../db/schema";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import {
  addGrid,
  arrangeBins,
  binPlaceWords,
  getBinGrid,
  HALF_AT_BACK,
  HALF_AT_LEFT,
  newBinHeight,
  PLACE_TAKEN,
  removeGrid,
  resizeGrid,
  setHeight,
} from "./bins";
import {
  archiveLocation,
  createBox,
  createCompartment,
  createLocation,
  deleteLocation,
  getRemovalState,
  getTree,
  mergeCompartments,
  moveLocation,
  resizeBox,
  splitCompartment,
  unarchiveLocation,
} from "./locations";
import { saveLooseLines } from "./loose-contents";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

// --- Helpers -----------------------------------------------------------------------

/** A rectangle in cells from units: col, row, across, deep. */
const R = (col: number, row: number, across: number, deep: number): Span =>
  rectToCells({ col, row, across, deep } satisfies UnitRect);

/** A drawer with a grid of `across` x `deep` units. */
async function drawer(name = "Drawer 2", across = 9, deep = 6) {
  const place = await createLocation(t.db, { kind: "drawer", name });
  await addGrid(t.db, place.id, deep * 2, across * 2);
  return place;
}

async function add(
  gridId: string,
  rect: Span,
  extra: { name?: string; heightUnits?: number | null } = {},
) {
  const answer = await arrangeBins(t.db, gridId, [
    { op: "add", rect, ...extra },
  ]);
  const bin = answer.bins[0];
  if (!bin) throw new Error("no bin came back");
  return bin;
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a refusal");
}

async function refusal(
  promise: Promise<unknown>,
  type: typeof ConflictError | typeof ValidationError,
  message: string | RegExp,
) {
  const error = await rejection(promise);
  expect(error).toBeInstanceOf(type);
  expect((error as Error).message).toMatch(
    typeof message === "string"
      ? new RegExp(`^${message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)
      : message,
  );
}

/** Every child of a place, with what a map and a label read, in a stable order. */
async function children(parentId: string) {
  const rows = rowsOf<Record<string, unknown>>(
    await t.db.execute(sql`
      select l.id, l.name, l.kind, l.row_idx, l.col_idx, l.row_span, l.col_span,
             l.height_units, l.archived_at is not null as archived, l.parent_id,
             c.code
        from locations l left join public_codes c on c.location_id = l.id
       where l.parent_id = ${parentId}
       order by l.name, l.id
    `),
  );
  return rows;
}

async function ledger() {
  const rows = rowsOf<Record<string, unknown>>(
    await t.db.execute(sql`
      select item_id, location_id, delta, reason, id from stock_movements order by id
    `),
  );
  const held = rowsOf<Record<string, unknown>>(
    await t.db.execute(
      sql`select item_id, location_id, qty from stock order by item_id, location_id`,
    ),
  );
  return { rows, held };
}

/** Every bin on the grid is inside it and no two cover one cell, both counted from the database. */
async function expectGridDrawable(gridId: string) {
  const grid = await getBinGrid(t.db, gridId);
  const cells = new Map<string, string>();
  for (const bin of grid.bins) {
    expect(bin.rowIdx, bin.name).not.toBeNull();
    const r0 = bin.rowIdx as number;
    const c0 = bin.colIdx as number;
    expect(r0 + bin.rowSpan).toBeLessThanOrEqual(grid.rows);
    expect(c0 + bin.colSpan).toBeLessThanOrEqual(grid.cols);
    for (let r = r0; r < r0 + bin.rowSpan; r++) {
      for (let c = c0; c < c0 + bin.colSpan; c++) {
        const key = `${r},${c}`;
        expect(cells.get(key), `${key} is covered twice`).toBeUndefined();
        cells.set(key, bin.name);
      }
    }
  }
  expect(grid.free.length + cells.size).toBe(grid.rows * grid.cols);
  // Positions are both set or both null, for every child.
  const half = rowsOf<{ n: number }>(
    await t.db.execute(sql`
      select count(*)::int as n from locations
       where parent_id = ${gridId} and (row_idx is null) <> (col_idx is null)
    `),
  );
  expect(half[0]?.n).toBe(0);
}

/**
 * Applies `changes`, then the answer's undo, and checks that the children of the
 * grid, their stock and the ledger are as they were.
 */
async function expectUndoRestores(gridId: string, changes: BinChange[]) {
  const before = { kids: await children(gridId), books: await ledger() };
  const answer = await arrangeBins(t.db, gridId, changes);
  await expectGridDrawable(gridId);
  const undone = await arrangeBins(t.db, gridId, answer.undo);
  expect(await children(gridId)).toEqual(before.kids);
  expect(await ledger()).toEqual(before.books);
  await expectGridDrawable(gridId);
  return { answer, undone };
}

// --- Every service refuses what is not a bin grid ------------------------------------

describe("every bin service refuses an organiser box and a place without a grid", () => {
  const organiserSentence = (name: string) =>
    `${name} is an organiser box; change its compartments with Merge or split.`;

  it("refuses an organiser box with the design's sentence", async () => {
    const { box } = await createBox(t.db, { name: "Box 01", rows: 4, cols: 6 });
    const sentence = organiserSentence("Box 01");
    await refusal(getBinGrid(t.db, box.id), ValidationError, sentence);
    await refusal(addGrid(t.db, box.id, 4, 4), ValidationError, sentence);
    await refusal(removeGrid(t.db, box.id), ValidationError, sentence);
    await refusal(
      resizeGrid(t.db, box.id, { rows: 4, cols: 4 }),
      ValidationError,
      sentence,
    );
    await refusal(
      arrangeBins(t.db, box.id, [{ op: "add", rect: R(0, 0, 1, 1) }]),
      ValidationError,
      sentence,
    );
    await refusal(arrangeBins(t.db, box.id, []), ValidationError, sentence);
  });

  it("refuses a drawer without a grid, and says to add one", async () => {
    const place = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
    });
    const sentence = "Drawer 2 has no grid. Add a grid first.";
    await refusal(getBinGrid(t.db, place.id), ValidationError, sentence);
    await refusal(removeGrid(t.db, place.id), ValidationError, sentence);
    await refusal(
      resizeGrid(t.db, place.id, { rows: 4, cols: 4 }),
      ValidationError,
      sentence,
    );
    await refusal(
      arrangeBins(t.db, place.id, [{ op: "add", rect: R(0, 0, 1, 1) }]),
      ValidationError,
      sentence,
    );
  });

  it("leaves an organiser box exactly as it was after every refusal", async () => {
    const { box, compartments } = await createBox(t.db, {
      name: "Box 01",
      rows: 2,
      cols: 3,
    });
    const before = await children(box.id);
    await rejection(
      arrangeBins(t.db, box.id, [{ op: "add", rect: R(0, 0, 1, 1) }]),
    );
    await rejection(addGrid(t.db, box.id, 4, 4));
    expect(await children(box.id)).toEqual(before);
    expect(compartments).toHaveLength(6);
    const [row] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, box.id));
    expect([row?.gridRows, row?.gridCols]).toEqual([2, 3]);
  });

  it("keeps merge, split, resize and add compartment off a drawer, with or without a grid", async () => {
    const withGrid = await drawer();
    const plain = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 3",
    });
    for (const place of [withGrid, plain]) {
      await rejection(
        mergeCompartments(t.db, place.id, {
          rowIdx: 0,
          colIdx: 0,
          rowSpan: 1,
          colSpan: 2,
        }),
      );
      await rejection(splitCompartment(t.db, place.id));
      await rejection(resizeBox(t.db, place.id, { rows: 3, cols: 3 }));
      await rejection(
        createCompartment(t.db, place.id, { rowIdx: 0, colIdx: 0 }),
      );
    }
    const grid = await getBinGrid(t.db, withGrid.id);
    expect([grid.rows, grid.cols]).toEqual([12, 18]);
  });
});

// --- addGrid ---------------------------------------------------------------------------

describe("addGrid", () => {
  it("gives a drawer, a shelf and an other place a grid counted in cells", async () => {
    for (const kind of ["drawer", "shelf", "other"] as const) {
      const place = await createLocation(t.db, { kind, name: `Place ${kind}` });
      const answer = await addGrid(t.db, place.id, 12, 18);
      expect(answer.place).toMatchObject({
        rows: 12,
        cols: 18,
        across: 9,
        deep: 6,
        cellsPerUnit: 2,
      });
      expect(answer.undo).toEqual({ removeGrid: true });
      const grid = await getBinGrid(t.db, place.id);
      expect(grid).toMatchObject({
        gridKind: "bins",
        cellsPerUnit: 2,
        rows: 12,
        cols: 18,
        across: 9,
        deep: 6,
        bins: [],
        offGrid: [],
        compartments: [],
        uncovered: [],
        newBinHeight: null,
      });
      expect(grid.free).toHaveLength(12 * 18);
      expect(grid.freeUnits).toBe(54);
    }
  });

  it("takes a half unit: 9.5 across is 19 cells", async () => {
    const place = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 3",
    });
    await addGrid(t.db, place.id, 12, 19);
    expect((await getBinGrid(t.db, place.id)).across).toBe(9.5);
  });

  it("refuses places that cannot take one, an existing grid, and an archived place", async () => {
    const flat = "A grid goes on a drawer, a shelf or another flat place.";
    for (const kind of ["room", "cabinet"] as const) {
      const place = await createLocation(t.db, { kind, name: kind });
      await refusal(addGrid(t.db, place.id, 4, 4), ValidationError, flat);
    }
    // A box with no grid is a bin, not a place for a grid.
    const bin = await createLocation(t.db, { kind: "box", name: "Plain box" });
    await refusal(addGrid(t.db, bin.id, 4, 4), ValidationError, flat);

    const place = await drawer();
    await refusal(
      addGrid(t.db, place.id, 4, 4),
      ConflictError,
      "Drawer 2 already has a grid.",
    );

    const old = await createLocation(t.db, {
      kind: "drawer",
      name: "Old drawer",
    });
    await archiveLocation(t.db, old.id);
    await refusal(
      addGrid(t.db, old.id, 4, 4),
      ConflictError,
      "Old drawer is archived. Unarchive it first.",
    );
  });

  it("refuses a place inside an archived place, naming the archived one", async () => {
    const cabinet = await createLocation(t.db, {
      kind: "cabinet",
      name: "Tool cabinet",
    });
    const inner = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 9",
      parentId: cabinet.id,
    });
    await archiveLocation(t.db, cabinet.id);
    await refusal(
      addGrid(t.db, inner.id, 4, 4),
      ConflictError,
      "Tool cabinet is archived. Unarchive it first.",
    );
  });

  it("keeps the limits in cells: 2 to 24 rows and 2 to 48 columns", async () => {
    const place = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 4",
    });
    for (const [rows, cols] of [
      [1, 4],
      [4, 1],
      [25, 4],
      [4, 49],
      [0, 0],
      [2.5, 4],
    ] as const) {
      await rejection(addGrid(t.db, place.id, rows, cols)).then((error) => {
        expect(error).toBeInstanceOf(ValidationError);
      });
    }
    const [row] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, place.id));
    expect(row?.gridRows).toBeNull();
    await addGrid(t.db, place.id, 2, 2);
    expect((await getBinGrid(t.db, place.id)).freeUnits).toBe(1);
  });

  it("a box made in the drawer before the grid, and an organiser box there, come out 2 x 2 and off the grid", async () => {
    const place = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
    });
    const plainBox = await createLocation(t.db, {
      kind: "box",
      name: "Loose box",
      parentId: place.id,
    });
    const { box: organiser } = await createBox(t.db, {
      parentId: place.id,
      name: "Organiser",
      rows: 2,
      cols: 3,
    });
    const archived = await createLocation(t.db, {
      kind: "box",
      name: "Old box",
      parentId: place.id,
    });
    await archiveLocation(t.db, archived.id);
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf inside",
      parentId: place.id,
    });
    const kept = await makeLocation(t.db, {
      kind: "box",
      name: "Already 3 x 1",
      parentId: place.id,
      rowSpan: 2,
      colSpan: 6,
    });

    const answer = await addGrid(t.db, place.id, 12, 18);
    expect(answer.arrived.sort()).toEqual([plainBox.id, organiser.id].sort());

    const spans = async (id: string) => {
      const [row] = await t.db
        .select()
        .from(locations)
        .where(eq(locations.id, id));
      return [row?.rowSpan, row?.colSpan, row?.rowIdx, row?.colIdx];
    };
    expect(await spans(plainBox.id)).toEqual([2, 2, null, null]);
    expect(await spans(organiser.id)).toEqual([2, 2, null, null]);
    // An archived box takes it when it is unarchived; a shelf is not a box; a
    // box with a footprint already keeps it.
    expect(await spans(archived.id)).toEqual([1, 1, null, null]);
    expect(await spans(shelf.id)).toEqual([1, 1, null, null]);
    expect(await spans(kept.id)).toEqual([2, 6, null, null]);
    const grid = await getBinGrid(t.db, place.id);
    expect(grid.bins).toEqual([]);
    expect(grid.offGrid.map((b) => [b.name, b.size, b.place]).sort()).toEqual([
      ["Already 3 x 1", "3×1", null],
      ["Loose box", "1×1", null],
      ["Organiser", "1×1", null],
    ]);
    await unarchiveLocation(t.db, archived.id);
    expect(await spans(archived.id)).toEqual([2, 2, null, null]);
  });

  it("is undone by removing the grid", async () => {
    const place = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
    });
    const answer = await addGrid(t.db, place.id, 12, 18);
    expect(answer.undo).toEqual({ removeGrid: true });
    const removed = await removeGrid(t.db, place.id);
    expect(removed.place.rows).toBeNull();
    expect(removed.undo).toEqual({ addGrid: { rows: 12, cols: 18 } });
  });
});

// --- removeGrid ------------------------------------------------------------------------

describe("removeGrid", () => {
  it("takes the grid off and leaves the children's spans as they are", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 5));
    await arrangeBins(t.db, place.id, [{ op: "liftOut", binId: bin.id }]);
    const answer = await removeGrid(t.db, place.id);
    expect(answer.undo).toEqual({ addGrid: { rows: 12, cols: 18 } });
    const [row] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, bin.id));
    expect([row?.rowSpan, row?.colSpan, row?.rowIdx, row?.colIdx]).toEqual([
      10,
      2,
      null,
      null,
    ]);
    const [plain] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, place.id));
    expect([plain?.gridRows, plain?.gridCols]).toEqual([null, null]);
  });

  it("is refused while any bin has a position", async () => {
    const place = await drawer();
    await add(place.id, R(0, 0, 1, 1));
    await add(place.id, R(1, 0, 1, 1));
    await refusal(
      removeGrid(t.db, place.id),
      ConflictError,
      "Lift the bins off the grid first: 2 bins sit on it.",
    );
    expect((await getBinGrid(t.db, place.id)).bins).toHaveLength(2);
  });

  it("says 1 bin sits on it", async () => {
    const place = await drawer();
    await add(place.id, R(0, 0, 1, 1));
    await refusal(
      removeGrid(t.db, place.id),
      ConflictError,
      "Lift the bins off the grid first: 1 bin sits on it.",
    );
  });
});

// --- resizeGrid -------------------------------------------------------------------------

describe("resizeGrid", () => {
  it("grows and shrinks at the right and the front without moving a bin", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 5));
    const grown = await resizeGrid(t.db, place.id, { rows: 14, cols: 20 });
    expect(grown.place).toMatchObject({
      rows: 14,
      cols: 20,
      across: 10,
      deep: 7,
    });
    expect(grown.undo).toEqual({
      resizeGrid: { rows: 12, cols: 18, at: { cols: "right", rows: "front" } },
    });
    const grid = await getBinGrid(t.db, place.id);
    expect(grid.bins[0]).toMatchObject({ id: bin.id, rowIdx: 0, colIdx: 0 });
    await resizeGrid(t.db, place.id, { rows: 12, cols: 18 });
    await expectGridDrawable(place.id);
  });

  it("answers nothing to undo when the size is the same", async () => {
    const place = await drawer();
    const answer = await resizeGrid(t.db, place.id, { rows: 12, cols: 18 });
    expect(answer.undo).toBeNull();
  });

  it("shifts every bin when a whole unit is added at the left or the back, keeping names and codes", async () => {
    const place = await drawer();
    const a = await add(place.id, R(0, 0, 1, 5));
    const b = await add(place.id, R(1, 0, 0.5, 1));
    const c = await add(place.id, R(1, 1, 2, 2));
    const before = await children(place.id);
    await resizeGrid(
      t.db,
      place.id,
      { rows: 14, cols: 20 },
      { cols: "left", rows: "back" },
    );
    const grid = await getBinGrid(t.db, place.id);
    const at = (id: string) => {
      const bin = grid.bins.find((x) => x.id === id);
      return [bin?.rowIdx, bin?.colIdx, bin?.rowSpan, bin?.colSpan];
    };
    // Every bin moved two cells down and two across; spans, names and codes did not change.
    expect(at(a.id)).toEqual([2, 2, 10, 2]);
    expect(at(b.id)).toEqual([2, 4, 2, 1]);
    expect(at(c.id)).toEqual([4, 4, 4, 4]);
    const after = await children(place.id);
    expect(after.map((r) => [r.id, r.name, r.code])).toEqual(
      before.map((r) => [r.id, r.name, r.code]),
    );
    expect(grid.bins.find((x) => x.id === a.id)?.place).toBe("B2-B6");
    await expectGridDrawable(place.id);
  });

  it("shifts back down when a whole unit is removed at the left, then undoes exactly", async () => {
    const place = await drawer();
    await add(place.id, R(1, 1, 1, 1));
    await add(place.id, R(2.5, 1, 0.5, 1));
    const before = await children(place.id);
    const shrunk = await resizeGrid(
      t.db,
      place.id,
      { rows: 10, cols: 16 },
      { cols: "left", rows: "back" },
    );
    const grid = await getBinGrid(t.db, place.id);
    expect(grid.bins.map((b) => [b.rowIdx, b.colIdx])).toEqual([
      [0, 0],
      [0, 3],
    ]);
    expect(shrunk.undo).toEqual({
      resizeGrid: { rows: 12, cols: 18, at: { cols: "left", rows: "back" } },
    });
    await resizeGrid(
      t.db,
      place.id,
      { rows: 12, cols: 18 },
      { cols: "left", rows: "back" },
    );
    expect(await children(place.id)).toEqual(before);
  });

  it("shifts by one unit and by half a unit with a full row of 0.5 x 1 bins, growing and shrinking", async () => {
    // Eighteen 0.5 x 1 bins in one row: a one-step UPDATE of +2 fails the unique index.
    const place = await drawer("Wide", 9, 6);
    const changes: BinChange[] = Array.from({ length: 18 }, (_, i) => ({
      op: "add" as const,
      rect: R(i / 2, 0, 0.5, 1),
    }));
    await arrangeBins(t.db, place.id, changes);
    // One unit, growing at the left (2 cells).
    await resizeGrid(t.db, place.id, { rows: 12, cols: 20 }, { cols: "left" });
    let grid = await getBinGrid(t.db, place.id);
    expect(grid.bins.map((b) => b.colIdx)).toEqual(
      Array.from({ length: 18 }, (_, i) => i + 2),
    );
    // One unit, shrinking at the left (the free unit just made).
    await resizeGrid(t.db, place.id, { rows: 12, cols: 18 }, { cols: "left" });
    grid = await getBinGrid(t.db, place.id);
    expect(grid.bins.map((b) => b.colIdx)).toEqual(
      Array.from({ length: 18 }, (_, i) => i),
    );
    // Half a unit at the right: nothing moves, growing and shrinking.
    await resizeGrid(t.db, place.id, { rows: 12, cols: 19 });
    expect((await getBinGrid(t.db, place.id)).across).toBe(9.5);
    await resizeGrid(t.db, place.id, { rows: 12, cols: 18 });
    grid = await getBinGrid(t.db, place.id);
    expect(grid.bins.map((b) => b.colIdx)).toEqual(
      Array.from({ length: 18 }, (_, i) => i),
    );
    // The same down the rows: a full column of 1 x 0.5 bins, at the back and the front.
    const tall = await drawer("Tall", 9, 6);
    await arrangeBins(
      t.db,
      tall.id,
      Array.from({ length: 12 }, (_, i) => ({
        op: "add" as const,
        rect: R(0, i / 2, 1, 0.5),
      })),
    );
    await resizeGrid(t.db, tall.id, { rows: 14, cols: 18 }, { rows: "back" });
    expect((await getBinGrid(t.db, tall.id)).bins.map((b) => b.rowIdx)).toEqual(
      Array.from({ length: 12 }, (_, i) => i + 2),
    );
    await resizeGrid(t.db, tall.id, { rows: 12, cols: 18 }, { rows: "back" });
    await resizeGrid(t.db, tall.id, { rows: 13, cols: 18 }, { rows: "front" });
    await resizeGrid(t.db, tall.id, { rows: 12, cols: 18 }, { rows: "front" });
    expect((await getBinGrid(t.db, tall.id)).bins.map((b) => b.rowIdx)).toEqual(
      Array.from({ length: 12 }, (_, i) => i),
    );
    await expectGridDrawable(tall.id);
  });

  it("refuses half a unit at the left or the back, with the sentence and nothing changed", async () => {
    const place = await drawer();
    await add(place.id, R(0, 0, 1, 1));
    const before = await children(place.id);
    for (const rows of [12, 13]) {
      for (const cols of [17, 19]) {
        const atLeft = rows === 12;
        const error = await rejection(
          resizeGrid(
            t.db,
            place.id,
            { rows, cols },
            { cols: "left", rows: atLeft ? "front" : "back" },
          ),
        );
        expect(error).toBeInstanceOf(ValidationError);
        expect((error as Error).message).toBe(HALF_AT_LEFT);
      }
    }
    await refusal(
      resizeGrid(t.db, place.id, { rows: 13, cols: 18 }, { rows: "back" }),
      ValidationError,
      HALF_AT_BACK,
    );
    await refusal(
      resizeGrid(t.db, place.id, { rows: 11, cols: 18 }, { rows: "back" }),
      ValidationError,
      HALF_AT_BACK,
    );
    expect(HALF_AT_LEFT).toBe(
      "A half unit can be added or removed only at the right or the front. Choose Right, or add a whole unit at the left.",
    );
    expect(HALF_AT_BACK).toBe(
      "A half unit can be added or removed only at the right or the front. Choose Front, or add a whole unit at the back.",
    );
    expect(await children(place.id)).toEqual(before);
    expect((await getBinGrid(t.db, place.id)).cols).toBe(18);
  });

  it("refuses to shrink while a bin sits in a line that would go, naming the bins and the lines", async () => {
    const place = await drawer();
    await add(place.id, R(8, 0, 1, 1), { name: "Bin 8" });
    await add(place.id, R(8, 3, 1, 1), { name: "Bin 12" });
    await add(place.id, R(0, 5, 1, 1), { name: "Row six" });
    await refusal(
      resizeGrid(t.db, place.id, { rows: 12, cols: 16 }),
      ConflictError,
      "Cannot shrink to 8 × 6: Bin 8 and Bin 12 sit in column I. Move or lift them out first.",
    );
    await refusal(
      resizeGrid(t.db, place.id, { rows: 10, cols: 18 }),
      ConflictError,
      "Cannot shrink to 9 × 5: Row six sits in row 6. Move or lift it out first.",
    );
    // A bin that straddles the new edge is in the way too.
    await refusal(
      resizeGrid(t.db, place.id, { rows: 12, cols: 17 }),
      ConflictError,
      "Cannot shrink to 8.5 × 6: Bin 8 and Bin 12 sit in column I. Move or lift them out first.",
    );
    // At the left it is column A that goes.
    await add(place.id, R(0, 2, 1, 1), { name: "Corner" });
    await refusal(
      resizeGrid(t.db, place.id, { rows: 12, cols: 16 }, { cols: "left" }),
      ConflictError,
      "Cannot shrink to 8 × 6: Corner and Row six sit in column A. Move or lift them out first.",
    );
    expect((await getBinGrid(t.db, place.id)).cols).toBe(18);
    await expectGridDrawable(place.id);
  });

  it("shrinks once the bins are lifted out", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(8, 0, 1, 1));
    await arrangeBins(t.db, place.id, [{ op: "liftOut", binId: bin.id }]);
    await resizeGrid(t.db, place.id, { rows: 12, cols: 16 });
    expect((await getBinGrid(t.db, place.id)).across).toBe(8);
  });

  it("keeps the limits", async () => {
    const place = await drawer();
    await rejection(resizeGrid(t.db, place.id, { rows: 1, cols: 18 })).then(
      (e) => expect(e).toBeInstanceOf(ValidationError),
    );
    await rejection(resizeGrid(t.db, place.id, { rows: 12, cols: 50 })).then(
      (e) => expect(e).toBeInstanceOf(ValidationError),
    );
    await rejection(
      resizeGrid(
        t.db,
        place.id,
        { rows: 12, cols: 18 },
        { cols: "up" as never },
      ),
    ).then((e) => expect(e).toBeInstanceOf(ValidationError));
  });

  it("refuses an archived place", async () => {
    const place = await drawer();
    await archiveLocation(t.db, place.id);
    await refusal(
      resizeGrid(t.db, place.id, { rows: 12, cols: 20 }),
      ConflictError,
      "Drawer 2 is archived. Unarchive it first.",
    );
  });
});

// --- arrangeBins: add ----------------------------------------------------------------------

describe("arrangeBins add", () => {
  it("adds a bin named Bin 1 with a code, at a rectangle in cells", async () => {
    const place = await drawer();
    const answer = await arrangeBins(t.db, place.id, [
      { op: "add", rect: R(0, 0, 1, 5), heightUnits: 6 },
    ]);
    expect(answer.notes).toEqual([]);
    const [bin] = answer.bins;
    expect(bin).toMatchObject({
      name: "Bin 1",
      parentId: place.id,
      archived: false,
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 10,
      colSpan: 2,
      col: 0,
      row: 0,
      across: 1,
      deep: 5,
      place: "A1-A5",
      size: "1×5",
      heightUnits: 6,
    });
    expect(bin?.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);
    expect(answer.undo).toEqual([{ op: "delete", binId: bin?.id }]);
    const grid = await getBinGrid(t.db, place.id);
    expect(grid.bins).toHaveLength(1);
    expect(grid.freeUnits).toBe(49);
    expect(grid.free).toHaveLength(12 * 18 - 20);
  });

  it("names the next number, counting archived bins and every child", async () => {
    const place = await drawer();
    const one = await add(place.id, R(0, 0, 1, 1));
    await add(place.id, R(1, 0, 1, 1), { name: "Bin 3" });
    expect(one.name).toBe("Bin 1");
    const next = await add(place.id, R(2, 0, 1, 1));
    expect(next.name).toBe("Bin 4");
    await arrangeBins(t.db, place.id, [{ op: "remove", binId: next.id }]);
    const after = await add(place.id, R(2, 0, 1, 1));
    // The archived Bin 4 counts: the next is Bin 5.
    expect(after.name).toBe("Bin 5");
    // A place called "Bin 9" counts too.
    await createLocation(t.db, {
      kind: "other",
      name: "Bin 9",
      parentId: place.id,
    });
    expect((await add(place.id, R(3, 0, 1, 1))).name).toBe("Bin 10");
  });

  it("tells a screen the number the next bin gets, counting an archived bin", async () => {
    const place = await drawer();
    expect((await getBinGrid(t.db, place.id)).nextBinNumber).toBe(1);
    const one = await add(place.id, R(0, 0, 1, 1));
    const two = await add(place.id, R(1, 0, 1, 1));
    expect((await getBinGrid(t.db, place.id)).nextBinNumber).toBe(3);
    // A removed bin is left out of the map but its number is not given again.
    await arrangeBins(t.db, place.id, [{ op: "remove", binId: two.id }]);
    const grid = await getBinGrid(t.db, place.id);
    expect(grid.bins.map((b) => b.id)).toEqual([one.id]);
    expect(grid.nextBinNumber).toBe(3);
    expect((await add(place.id, R(2, 0, 1, 1))).name).toBe("Bin 3");
  });

  it("numbers several adds in one call one after the other", async () => {
    const place = await drawer();
    const answer = await arrangeBins(
      t.db,
      place.id,
      Array.from({ length: 5 }, (_, i) => ({
        op: "add" as const,
        rect: R(i, 0, 1, 1),
        heightUnits: 3,
      })),
    );
    expect(answer.bins.map((b) => b.name)).toEqual([
      "Bin 1",
      "Bin 2",
      "Bin 3",
      "Bin 4",
      "Bin 5",
    ]);
    expect(answer.undo).toHaveLength(5);
  });

  it("takes a name, and refuses one that is taken", async () => {
    const place = await drawer();
    expect((await add(place.id, R(0, 0, 1, 1), { name: "Screws" })).name).toBe(
      "Screws",
    );
    const error = await rejection(
      arrangeBins(t.db, place.id, [
        { op: "add", rect: R(1, 0, 1, 1), name: "screws" },
      ]),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect(await children(place.id)).toHaveLength(1);
  });

  it("refuses a rectangle outside the grid, naming the edge", async () => {
    const place = await drawer();
    await refusal(
      arrangeBins(t.db, place.id, [{ op: "add", rect: R(0, 0, 1, 7) }]),
      ValidationError,
      "A1-A7 does not fit: the grid is 6 units front to back.",
    );
    await refusal(
      arrangeBins(t.db, place.id, [{ op: "add", rect: R(8.5, 0, 1, 1) }]),
      ValidationError,
      "I1-J1, right half of I and left half of J does not fit: the grid is 9 units across.",
    );
    await refusal(
      arrangeBins(t.db, place.id, [{ op: "add", rect: R(8, 5, 2, 2) }]),
      ValidationError,
      "I6-J7 does not fit: the grid is 9 units across and 6 units front to back.",
    );
    expect(await children(place.id)).toEqual([]);
  });

  it("says 1 unit, not 1 units, for a grid one unit across or deep", async () => {
    const narrow = await drawer("Narrow", 3, 1);
    await refusal(
      arrangeBins(t.db, narrow.id, [{ op: "add", rect: R(0, 0, 1, 2) }]),
      ValidationError,
      "A1-A2 does not fit: the grid is 1 unit front to back.",
    );
    const tiny = await drawer("Tiny", 1, 1);
    await refusal(
      arrangeBins(t.db, tiny.id, [{ op: "add", rect: R(0, 0, 2, 2) }]),
      ValidationError,
      "A1-B2 does not fit: the grid is 1 unit across and 1 unit front to back.",
    );
    const odd = await drawer("Odd", 1.5, 1);
    await refusal(
      arrangeBins(t.db, odd.id, [{ op: "add", rect: R(0, 0, 3, 1) }]),
      ValidationError,
      "A1-C1 does not fit: the grid is 1.5 units across.",
    );
  });

  it("refuses a rectangle that is not whole cells", async () => {
    const place = await drawer();
    for (const rect of [
      { rowIdx: -1, colIdx: 0, rowSpan: 2, colSpan: 2 },
      { rowIdx: 0, colIdx: 0, rowSpan: 0, colSpan: 2 },
      { rowIdx: 0, colIdx: 0.5, rowSpan: 2, colSpan: 2 },
      { rowIdx: 0, colIdx: 0, rowSpan: 2, colSpan: Number.NaN },
    ]) {
      const error = await rejection(
        arrangeBins(t.db, place.id, [{ op: "add", rect }]),
      );
      expect(error).toBeInstanceOf(ValidationError);
    }
  });

  it("refuses a bin over another, and writes none of the call", async () => {
    const place = await drawer();
    await add(place.id, R(0, 0, 2, 2), { name: "Bin 3" });
    await refusal(
      arrangeBins(t.db, place.id, [
        { op: "add", rect: R(4, 4, 1, 1) },
        { op: "add", rect: R(1, 1, 1, 1) },
      ]),
      ConflictError,
      "Bin 5 does not fit at B2: Bin 3 is in the way.",
    );
    expect(await children(place.id)).toHaveLength(1);
  });

  it("adds a 0.5 x 1 bin beside another in one unit, and refuses one half a unit into another", async () => {
    const place = await drawer();
    const left = await add(place.id, R(5, 2, 0.5, 1));
    const right = await add(place.id, R(5.5, 2, 0.5, 1));
    expect(left).toMatchObject({ place: "F3, left half", size: "0.5×1" });
    expect(right).toMatchObject({ place: "F3, right half", colIdx: 11 });
    await expectGridDrawable(place.id);
    // A whole bin half a unit into the right-hand one overlaps it.
    await rejection(
      arrangeBins(t.db, place.id, [{ op: "add", rect: R(5.5, 2, 1, 1) }]),
    ).then((e) => expect(e).toBeInstanceOf(ConflictError));
    // And one that fits the other half of a unit above.
    const above = await add(place.id, R(5, 1, 1, 1));
    expect(above.place).toBe("F2");
  });

  it("refuses an add in an archived grid and in a grid inside an archived place", async () => {
    const place = await drawer();
    await archiveLocation(t.db, place.id);
    await refusal(
      arrangeBins(t.db, place.id, [{ op: "add", rect: R(0, 0, 1, 1) }]),
      ConflictError,
      "Drawer 2 is archived. Unarchive it first.",
    );
  });

  it("undoes an add by deleting a bin that was never used or labelled, and refuses once it was", async () => {
    const place = await drawer();
    const { answer } = await expectUndoRestores(place.id, [
      { op: "add", rect: R(0, 0, 1, 5), heightUnits: 6 },
    ]);
    expect(answer.undo[0]?.op).toBe("delete");
    // The code of a deleted bin is gone with it.
    expect(await children(place.id)).toEqual([]);

    const used = await add(place.id, R(0, 0, 1, 1));
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, used.id, 3);
    await refusal(
      arrangeBins(t.db, place.id, [{ op: "delete", binId: used.id }]),
      ConflictError,
      "Bin 1 is in use now. Lift it out or remove it instead.",
    );

    const labelled = await add(place.id, R(1, 0, 1, 1));
    await t.db
      .insert(labelPrintJobs)
      .values({ template: "place", locationId: labelled.id, status: "sent" });
    await refusal(
      arrangeBins(t.db, place.id, [{ op: "delete", binId: labelled.id }]),
      ConflictError,
      "Bin 2 is in use now. Lift it out or remove it instead.",
    );
    // A cancelled print does not count.
    const cancelled = await add(place.id, R(2, 0, 1, 1));
    await t.db.insert(labelPrintJobs).values({
      template: "place",
      locationId: cancelled.id,
      status: "cancelled",
    });
    await arrangeBins(t.db, place.id, [{ op: "delete", binId: cancelled.id }]);
    const kept = await children(place.id);
    expect(kept.map((r) => r.name)).toEqual(["Bin 1", "Bin 2"]);
  });

  it("deleteLocation never deletes a bin whose label was printed, nor a drawer holding one; its code keeps opening it", async () => {
    const place = await drawer();
    const labelled = await add(place.id, R(0, 0, 1, 1));
    const code = rowsOf<{ code: string }>(
      await t.db.execute(
        sql`select code from public_codes where location_id = ${labelled.id}`,
      ),
    )[0]?.code;
    expect(code).toBeTruthy();
    const plain = await add(place.id, R(1, 0, 1, 1));
    // Before any label: the bin can be deleted, as before.
    expect((await getRemovalState(t.db, labelled.id)).next).toBe("delete");
    await t.db
      .insert(labelPrintJobs)
      .values({ template: "place", locationId: labelled.id, status: "sent" });

    const state = await getRemovalState(t.db, labelled.id);
    expect(state.canDelete).toBe(false);
    expect(state.next).toBe("archive");
    expect(state.canArchive).toBe(true);
    expect(state.sentences.refusal).toBe(
      'Cannot delete "Bin 1": it has a printed label. Archive it instead.',
    );
    await refusal(
      deleteLocation(t.db, labelled.id),
      ConflictError,
      'Cannot delete "Bin 1": it has a printed label. Archive it instead.',
    );
    // The drawer holding it is refused too, and nothing was removed.
    const drawerState = await getRemovalState(t.db, place.id);
    expect(drawerState.canDelete).toBe(false);
    expect(drawerState.sentences.why).toMatch(/printed label/);
    await rejection(deleteLocation(t.db, place.id)).then((e) =>
      expect(e).toBeInstanceOf(ConflictError),
    );
    expect(
      rowsOf<{ n: number }>(
        await t.db.execute(
          sql`select count(*)::int as n from locations where parent_id = ${place.id}`,
        ),
      )[0]?.n,
    ).toBe(2);
    // A bin without a label, and a cancelled print, do not block.
    expect((await getRemovalState(t.db, plain.id)).next).toBe("delete");
    await t.db.insert(labelPrintJobs).values({
      template: "place",
      locationId: plain.id,
      status: "cancelled",
    });
    expect((await getRemovalState(t.db, plain.id)).next).toBe("delete");
    // Archiving works, the code still opens the bin, and it is then "none".
    await archiveLocation(t.db, labelled.id);
    const after = await getRemovalState(t.db, labelled.id);
    expect(after.next).toBe("none");
    await rejection(deleteLocation(t.db, labelled.id)).then((e) =>
      expect(e).toBeInstanceOf(ConflictError),
    );
    expect(
      rowsOf<{ location_id: string }>(
        await t.db.execute(
          sql`select location_id from public_codes where code = ${code}`,
        ),
      )[0]?.location_id,
    ).toBe(labelled.id);
  });

  it("the printed-label guard looks at the bin's parent now: a labelled bin moved to a plain place, or left in a drawer whose grid was removed, is a plain box (a recorded limit)", async () => {
    const place = await drawer();
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const moved = await add(place.id, R(0, 0, 1, 1));
    const lifted = await add(place.id, R(1, 0, 1, 1));
    for (const bin of [moved, lifted]) {
      await t.db
        .insert(labelPrintJobs)
        .values({ template: "place", locationId: bin.id, status: "sent" });
      expect((await getRemovalState(t.db, bin.id)).next).toBe("archive");
    }
    // Moved to a plain place: no guard, and the bin is deleted like a box that never held stock.
    await arrangeBins(t.db, place.id, [
      { op: "moveTo", binId: moved.id, parentId: shelf.id },
    ]);
    expect((await getRemovalState(t.db, moved.id)).next).toBe("delete");
    await deleteLocation(t.db, moved.id);
    // Lifted off, the grid removed: the drawer has no grid, so its box is a plain box.
    await arrangeBins(t.db, place.id, [{ op: "liftOut", binId: lifted.id }]);
    await removeGrid(t.db, place.id);
    expect((await getRemovalState(t.db, lifted.id)).next).toBe("delete");
    await deleteLocation(t.db, lifted.id);
    expect(await children(place.id)).toEqual([]);
  });

  it("refuses to delete a bin that holds a place, has a check line, or was the scope of a check", async () => {
    const place = await drawer();
    const holding = await add(place.id, R(0, 0, 1, 1));
    await createLocation(t.db, {
      kind: "other",
      name: "Inner",
      parentId: holding.id,
    });
    await rejection(
      arrangeBins(t.db, place.id, [{ op: "delete", binId: holding.id }]),
    ).then((e) => expect(e).toBeInstanceOf(ConflictError));

    const scoped = await add(place.id, R(1, 0, 1, 1));
    await t.db
      .insert(stockChecks)
      .values({ scopeLocationId: scoped.id, status: "abandoned" });
    await rejection(
      arrangeBins(t.db, place.id, [{ op: "delete", binId: scoped.id }]),
    ).then((e) => expect(e).toBeInstanceOf(ConflictError));
  });
});

describe("arrangeBins delete and loose contents", () => {
  it("refuses to delete a bin that has a list of loose contents, and allows one whose list was emptied", async () => {
    const place = await drawer();
    const listed = await add(place.id, R(0, 0, 1, 1));
    await saveLooseLines(t.db, listed.id, { rev: 0, lines: ["Power bank"] });
    await refusal(
      arrangeBins(t.db, place.id, [{ op: "delete", binId: listed.id }]),
      ConflictError,
      "Bin 1 is in use now. Lift it out or remove it instead.",
    );

    // The row stays when the list is emptied: that is not "in use".
    await saveLooseLines(t.db, listed.id, { rev: 1, lines: [] });
    expect(
      await t.db.select().from(locations).where(eq(locations.id, listed.id)),
    ).toHaveLength(1);
    await arrangeBins(t.db, place.id, [{ op: "delete", binId: listed.id }]);
    expect(await children(place.id)).toEqual([]);
  });
});

// --- place, lift out, move, swap, size ---------------------------------------------------------

describe("arrangeBins place, lift out and swap", () => {
  it("moves a bin to free units; undo puts it back", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 2, 2), { heightUnits: 6 });
    const { answer } = await expectUndoRestores(place.id, [
      { op: "place", binId: bin.id, rect: R(3, 3, 2, 2) },
    ]);
    expect(answer.bins[0]).toMatchObject({ place: "D4-E5", name: "Bin 1" });
    expect(answer.undo).toEqual([
      { op: "place", binId: bin.id, rect: R(0, 0, 2, 2) },
    ]);
  });

  it("a moved bin keeps its stock, its code and its name, and writes no movement", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 5));
    const item = await makeItem(t.db, {
      name: "2.5 mm hex driver",
      kind: "tool",
    });
    await makeMovement(t.db, item.id, bin.id, 1);
    const before = await ledger();
    const code = (await children(place.id))[0]?.code;
    const answer = await arrangeBins(t.db, place.id, [
      { op: "place", binId: bin.id, rect: R(4, 0, 1, 5) },
    ]);
    expect(answer.bins[0]?.code).toBe(code);
    expect(await ledger()).toEqual(before);
    const grid = await getBinGrid(t.db, place.id);
    expect(grid.bins[0]?.items.map((i) => [i.name, i.qty])).toEqual([
      ["2.5 mm hex driver", 1],
    ]);
    // And the movement count did not grow.
    const moves = await t.db.select().from(stockMovements);
    expect(moves).toHaveLength(1);
  });

  it("refuses a move onto another bin, naming it, and changes nothing", async () => {
    const place = await drawer();
    const one = await add(place.id, R(0, 0, 1, 1));
    await add(place.id, R(1, 0, 1, 1));
    const before = await children(place.id);
    await refusal(
      arrangeBins(t.db, place.id, [
        { op: "place", binId: one.id, rect: R(1, 0, 1, 1) },
      ]),
      ConflictError,
      "Bin 1 does not fit at B1: Bin 2 is in the way.",
    );
    expect(await children(place.id)).toEqual(before);
  });

  it("swaps two bins of one size by placing both, and the undo swaps them back", async () => {
    const place = await drawer();
    const a = await add(place.id, R(5, 0, 1, 1), { heightUnits: 3 });
    const b = await add(place.id, R(6, 0, 1, 1), { heightUnits: 9 });
    const { answer } = await expectUndoRestores(place.id, [
      { op: "place", binId: a.id, rect: R(6, 0, 1, 1) },
      { op: "place", binId: b.id, rect: R(5, 0, 1, 1) },
    ]);
    expect(answer.bins.map((x) => [x.name, x.place, x.heightUnits])).toEqual([
      ["Bin 1", "G1", 3],
      ["Bin 2", "F1", 9],
    ]);
  });

  it("swaps two 0.5 x 1 bins", async () => {
    const place = await drawer();
    const a = await add(place.id, R(5, 2, 0.5, 1));
    const b = await add(place.id, R(5.5, 2, 0.5, 1));
    await expectUndoRestores(place.id, [
      { op: "place", binId: a.id, rect: R(5.5, 2, 0.5, 1) },
      { op: "place", binId: b.id, rect: R(5, 2, 0.5, 1) },
    ]);
    const answer = await arrangeBins(t.db, place.id, [
      { op: "place", binId: a.id, rect: R(5.5, 2, 0.5, 1) },
      { op: "place", binId: b.id, rect: R(5, 2, 0.5, 1) },
    ]);
    expect(answer.bins.map((x) => x.place)).toEqual([
      "F3, right half",
      "F3, left half",
    ]);
  });

  it("changes a bin's size with place, and the undo restores the old size", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    const { answer } = await expectUndoRestores(place.id, [
      { op: "place", binId: bin.id, rect: R(0, 0, 3, 2) },
    ]);
    expect(answer.bins[0]).toMatchObject({ size: "3×2", place: "A1-C2" });
  });

  it("a change of size over an empty bin removes it, and the undo brings both back", async () => {
    const place = await drawer();
    const five = await add(place.id, R(5, 0, 1, 1), { name: "Bin 5" });
    const six = await add(place.id, R(6, 0, 1, 1), { name: "Bin 6" });
    const { answer } = await expectUndoRestores(place.id, [
      { op: "remove", binId: six.id },
      { op: "place", binId: five.id, rect: R(5, 0, 2, 1) },
    ]);
    expect(answer.undo).toEqual([
      { op: "place", binId: five.id, rect: R(5, 0, 1, 1) },
      { op: "restore", binId: six.id, rect: R(6, 0, 1, 1), ifTaken: "refuse" },
    ]);
  });

  it("lifts a bin out, keeping it in the drawer with its stock; undo puts it back", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(2, 2, 1, 2), { heightUnits: 4 });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, bin.id, 5);
    const { answer } = await expectUndoRestores(place.id, [
      { op: "liftOut", binId: bin.id },
    ]);
    expect(answer.bins[0]).toMatchObject({
      rowIdx: null,
      colIdx: null,
      place: null,
      col: null,
      row: null,
      parentId: place.id,
      size: "1×2",
      heightUnits: 4,
    });
    const grid = await getBinGrid(t.db, place.id);
    expect(grid.offGrid).toEqual([]);
    expect(grid.bins).toHaveLength(1);
    await arrangeBins(t.db, place.id, [{ op: "liftOut", binId: bin.id }]);
    const lifted = await getBinGrid(t.db, place.id);
    expect(lifted.bins).toEqual([]);
    expect(lifted.offGrid.map((b) => [b.name, b.size])).toEqual([
      ["Bin 1", "1×2"],
    ]);
    expect(lifted.offGrid[0]?.items.map((i) => i.qty)).toEqual([5]);
    // Lifting out one that is off the grid changes nothing and has nothing to undo.
    const again = await arrangeBins(t.db, place.id, [
      { op: "liftOut", binId: bin.id },
    ]);
    expect(again.undo).toEqual([]);
  });

  it("puts a lifted bin back on free units, and its old units go to a new bin", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    await arrangeBins(t.db, place.id, [{ op: "liftOut", binId: bin.id }]);
    const taker = await add(place.id, R(0, 0, 1, 1));
    expect(taker.name).toBe("Bin 2");
    const placed = await arrangeBins(t.db, place.id, [
      { op: "place", binId: bin.id, rect: R(3, 3, 1, 1) },
    ]);
    expect(placed.bins[0]?.place).toBe("D4");
    expect(placed.undo).toEqual([{ op: "liftOut", binId: bin.id }]);
    await expectGridDrawable(place.id);
  });

  it("only a box child of a bin grid can have a position", async () => {
    const place = await drawer();
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Inner shelf",
      parentId: place.id,
    });
    await refusal(
      arrangeBins(t.db, place.id, [
        { op: "place", binId: shelf.id, rect: R(0, 0, 1, 1) },
      ]),
      ValidationError,
      "Inner shelf is not a bin of Drawer 2.",
    );
    await rejection(
      arrangeBins(t.db, place.id, [
        { op: "moveTo", binId: shelf.id, parentId: null },
      ]),
    ).then((error) => expect(error).toBeInstanceOf(ValidationError));
  });

  it("refuses to arrange a bin of another place, and a place that is not a bin", async () => {
    const one = await drawer("Drawer 1");
    const two = await drawer("Drawer 2");
    const bin = await add(one.id, R(0, 0, 1, 1));
    await rejection(
      arrangeBins(t.db, two.id, [{ op: "liftOut", binId: bin.id }]),
    ).then((e) => expect(e).toBeInstanceOf(ValidationError));
    await rejection(
      arrangeBins(t.db, two.id, [{ op: "liftOut", binId: two.id }]),
    ).then((e) => expect(e).toBeInstanceOf(ValidationError));
    await rejection(
      arrangeBins(t.db, two.id, [
        { op: "liftOut", binId: "6f1c1d1e-0000-4000-8000-000000000000" },
      ]),
    ).then((e) => expect(e).toBeInstanceOf(NotFoundError));
    await rejection(
      arrangeBins(t.db, two.id, [{ op: "liftOut", binId: "nope" }]),
    ).then((e) => expect(e).toBeInstanceOf(NotFoundError));
  });

  it("leaves nothing written when a later change in the call is refused", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    const before = await children(place.id);
    await rejection(
      arrangeBins(t.db, place.id, [
        { op: "place", binId: bin.id, rect: R(4, 4, 1, 1) },
        { op: "add", rect: R(0, 0, 10, 10) },
      ]),
    );
    expect(await children(place.id)).toEqual(before);
  });
});

describe("an undo gives back a bin's footprint, on the grid or off it", () => {
  it("placing an off-grid bin at another size is undone to its old size, off the grid", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    await arrangeBins(t.db, place.id, [{ op: "liftOut", binId: bin.id }]);
    const { answer } = await expectUndoRestores(place.id, [
      { op: "place", binId: bin.id, rect: R(2, 2, 3, 2) },
    ]);
    expect(answer.undo).toEqual([
      { op: "liftOut", binId: bin.id, spans: { rowSpan: 2, colSpan: 2 } },
    ]);
  });

  it("restoring a removed bin at another size is undone to the old size, removed", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    await arrangeBins(t.db, place.id, [{ op: "remove", binId: bin.id }]);
    const { answer } = await expectUndoRestores(place.id, [
      { op: "restore", binId: bin.id, rect: R(1, 1, 2, 3) },
    ]);
    expect(answer.undo).toEqual([
      { op: "remove", binId: bin.id, spans: { rowSpan: 2, colSpan: 2 } },
    ]);
    // Off the grid, at a footprint asked for.
    await expectUndoRestores(place.id, [
      { op: "restore", binId: bin.id, spans: { rowSpan: 6, colSpan: 4 } },
    ]);
  });

  it("lifting out with a footprint sets it, and removing with one does too", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    const lifted = await arrangeBins(t.db, place.id, [
      { op: "liftOut", binId: bin.id, spans: { rowSpan: 4, colSpan: 6 } },
    ]);
    expect(lifted.bins[0]).toMatchObject({ size: "3×2", place: null });
    await refusal(
      arrangeBins(t.db, place.id, [
        { op: "liftOut", binId: bin.id, spans: { rowSpan: 0, colSpan: 2 } },
      ]),
      ValidationError,
      "rowSpan must be a whole number of cells of at least 1",
    );
    await expectUndoRestores(place.id, [
      { op: "remove", binId: bin.id, spans: { rowSpan: 2, colSpan: 2 } },
    ]);
  });
});

// --- remove and restore --------------------------------------------------------------------------

describe("arrangeBins remove and restore", () => {
  it("archives a bin, clears its position, keeps its code; undo restores it exactly", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(2, 1, 2, 2), { heightUnits: 6 });
    const { answer } = await expectUndoRestores(place.id, [
      { op: "remove", binId: bin.id },
    ]);
    expect(answer.bins[0]).toMatchObject({
      archived: true,
      rowIdx: null,
      colIdx: null,
      code: bin.code,
    });
    expect(answer.undo).toEqual([
      { op: "restore", binId: bin.id, rect: R(2, 1, 2, 2), ifTaken: "refuse" },
    ]);
  });

  it("the old units of a removed bin take a new bin, and the old code still opens the removed one", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    await arrangeBins(t.db, place.id, [{ op: "remove", binId: bin.id }]);
    await add(place.id, R(0, 0, 1, 1));
    const [row] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, bin.id));
    expect(row?.archivedAt).not.toBeNull();
    const { getLocation } = await import("./locations");
    expect((await getLocation(t.db, bin.code as string))?.id).toBe(bin.id);
    // The grid does not list a removed bin, on or off the grid.
    const grid = await getBinGrid(t.db, place.id);
    expect(grid.bins.map((b) => b.name)).toEqual(["Bin 2"]);
    expect(grid.offGrid).toEqual([]);
  });

  it("is refused while the bin holds stock, naming the item", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 5));
    const item = await makeItem(t.db, { name: "2.5 mm hex driver" });
    await makeMovement(t.db, item.id, bin.id, 1);
    await refusal(
      arrangeBins(t.db, place.id, [{ op: "remove", binId: bin.id }]),
      ConflictError,
      "Bin 1 still holds 2.5 mm hex driver. Put it in another bin first.",
    );
    // A stock row at 0 ("lives here, empty") does not stop it, and survives.
    await makeMovement(t.db, item.id, bin.id, -1);
    await arrangeBins(t.db, place.id, [{ op: "remove", binId: bin.id }]);
    const rows = await t.db
      .select()
      .from(stock)
      .where(eq(stock.locationId, bin.id));
    expect(rows.map((r) => r.qty)).toEqual([0]);
  });

  it("is refused while an open stock check covers the bin", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    await t.db.insert(stockChecks).values({ scopeLocationId: place.id });
    await refusal(
      arrangeBins(t.db, place.id, [{ op: "remove", binId: bin.id }]),
      ConflictError,
      "A stock check of Drawer 2 is open. Finish or abandon it, then remove the bin.",
    );
  });

  it("is refused to put a bin back while an open stock check covers the drawer, so an undo made then is refused as the removal was", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    const removed = await arrangeBins(t.db, place.id, [
      { op: "remove", binId: bin.id },
    ]);
    await t.db.insert(stockChecks).values({ scopeLocationId: place.id });
    const before = await children(place.id);
    await refusal(
      arrangeBins(t.db, place.id, removed.undo),
      ConflictError,
      "A stock check of Drawer 2 is open. Finish or abandon it, then put the bin back.",
    );
    expect(await children(place.id)).toEqual(before);
    // Once the check is closed the bin goes back, and the answer's undo works.
    await t.db.update(stockChecks).set({ status: "abandoned" });
    const back = await arrangeBins(t.db, place.id, removed.undo);
    expect(back.undo[0]?.op).toBe("remove");
  });

  it("restores a bin to its old units, or off the grid when they are taken, with a note", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(3, 3, 2, 2));
    await arrangeBins(t.db, place.id, [{ op: "remove", binId: bin.id }]);
    await add(place.id, R(4, 4, 1, 1));
    const off = await arrangeBins(t.db, place.id, [
      { op: "restore", binId: bin.id, rect: R(3, 3, 2, 2) },
    ]);
    expect(off.notes).toEqual([
      "D4-E5 is taken now, so Bin 1 stays off the grid.",
    ]);
    expect(off.bins[0]).toMatchObject({
      archived: false,
      rowIdx: null,
      place: null,
    });
    expect(off.undo).toEqual([{ op: "remove", binId: bin.id }]);
    await expectGridDrawable(place.id);
  });

  it("an undo of a removal is refused, not inexact, when the old units are taken", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(3, 3, 2, 2));
    const removed = await arrangeBins(t.db, place.id, [
      { op: "remove", binId: bin.id },
    ]);
    await add(place.id, R(4, 4, 1, 1));
    const before = await children(place.id);
    await refusal(
      arrangeBins(t.db, place.id, removed.undo),
      ConflictError,
      "D4-E5 is taken now, so Bin 1 cannot go back there. Move Bin 2 first.",
    );
    expect(await children(place.id)).toEqual(before);
  });

  it("refuses to restore a bin that is not removed", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    await refusal(
      arrangeBins(t.db, place.id, [{ op: "restore", binId: bin.id }]),
      ConflictError,
      "Bin 1 is not removed.",
    );
  });

  it("refuses to arrange a removed bin until it is put back", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    await arrangeBins(t.db, place.id, [{ op: "remove", binId: bin.id }]);
    await refusal(
      arrangeBins(t.db, place.id, [
        { op: "place", binId: bin.id, rect: R(1, 1, 1, 1) },
      ]),
      ConflictError,
      "Bin 1 is removed. Put it back first.",
    );
  });

  it("restores a half bin's footprint exactly (no arrival rule)", async () => {
    const place = await drawer();
    const quarter = await add(place.id, R(0, 0, 0.5, 0.5));
    await expectUndoRestores(place.id, [{ op: "remove", binId: quarter.id }]);
    const [row] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, quarter.id));
    expect([row?.rowSpan, row?.colSpan]).toEqual([1, 1]);
  });
});

// --- moveTo ----------------------------------------------------------------------------------------

describe("arrangeBins moveTo", () => {
  it("moves a bin to a plain place, taking it off the grid, with its stock; undo puts it back", async () => {
    const place = await drawer();
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const bin = await add(place.id, R(1, 1, 2, 1), { heightUnits: 6 });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, bin.id, 4);
    const before = await ledger();
    const { answer } = await expectUndoRestores(place.id, [
      { op: "moveTo", binId: bin.id, parentId: shelf.id },
    ]);
    expect(answer.bins[0]).toMatchObject({
      parentId: shelf.id,
      rowIdx: null,
      heightUnits: 6,
    });
    expect(answer.undo).toEqual([
      { op: "moveTo", binId: bin.id, parentId: place.id, rect: R(1, 1, 2, 1) },
    ]);
    expect(await ledger()).toEqual(before);
  });

  it("moves a bin onto a free spot of another bin grid and back", async () => {
    const one = await drawer("Drawer 1");
    const two = await drawer("Drawer 2", 5, 5);
    const bin = await add(one.id, R(0, 0, 2, 2));
    const { answer } = await expectUndoRestores(one.id, [
      { op: "moveTo", binId: bin.id, parentId: two.id, rect: R(1, 1, 2, 2) },
    ]);
    expect(answer.bins[0]).toMatchObject({ parentId: two.id, place: "B2-C3" });
    // The undo is sent to the grid the bin came from.
    expect(answer.undo).toEqual([
      { op: "moveTo", binId: bin.id, parentId: one.id, rect: R(0, 0, 2, 2) },
    ]);
  });

  it("refuses a spot that is taken or off the other grid, and leaves both grids as they were", async () => {
    const one = await drawer("Drawer 1");
    const two = await drawer("Drawer 2", 3, 3);
    const bin = await add(one.id, R(0, 0, 2, 2));
    await add(two.id, R(0, 0, 1, 1));
    const beforeOne = await children(one.id);
    const beforeTwo = await children(two.id);
    await rejection(
      arrangeBins(t.db, one.id, [
        { op: "moveTo", binId: bin.id, parentId: two.id, rect: R(0, 0, 2, 2) },
      ]),
    ).then((e) => expect(e).toBeInstanceOf(ConflictError));
    await rejection(
      arrangeBins(t.db, one.id, [
        { op: "moveTo", binId: bin.id, parentId: two.id, rect: R(2, 2, 2, 2) },
      ]),
    ).then((e) => expect(e).toBeInstanceOf(ValidationError));
    expect(await children(one.id)).toEqual(beforeOne);
    expect(await children(two.id)).toEqual(beforeTwo);
  });

  it("lands off the grid on another bin grid when no spot is given, with the arrival rule for a 1 x 1 footprint", async () => {
    const one = await drawer("Drawer 1");
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const loose = await createLocation(t.db, {
      kind: "box",
      name: "Loose",
      parentId: shelf.id,
    });
    const answer = await arrangeBins(t.db, one.id, [
      { op: "moveTo", binId: loose.id, parentId: one.id },
    ]);
    expect(answer.bins[0]).toMatchObject({
      parentId: one.id,
      rowIdx: null,
      size: "1×1",
    });
    // The arrival rule made it 2 x 2 cells, so the undo names the footprint it had.
    expect(answer.undo).toEqual([
      {
        op: "moveTo",
        binId: loose.id,
        parentId: shelf.id,
        spans: { rowSpan: 1, colSpan: 1 },
      },
    ]);
  });

  it("brings a box from a shelf onto a spot of the grid", async () => {
    const one = await drawer("Drawer 1");
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const loose = await createLocation(t.db, {
      kind: "box",
      name: "Loose",
      parentId: shelf.id,
    });
    const answer = await arrangeBins(t.db, one.id, [
      { op: "moveTo", binId: loose.id, parentId: one.id, rect: R(2, 2, 1, 1) },
    ]);
    expect(answer.bins[0]).toMatchObject({ place: "C3", size: "1×1" });
    await expectGridDrawable(one.id);
  });

  it("is refused to an organiser box, a place with no grid for a spot, and while a check is open", async () => {
    const one = await drawer("Drawer 1");
    const bin = await add(one.id, R(0, 0, 1, 1));
    const { box } = await createBox(t.db, { name: "Box 01", rows: 2, cols: 2 });
    await rejection(
      arrangeBins(t.db, one.id, [
        { op: "moveTo", binId: bin.id, parentId: box.id },
      ]),
    ).then((e) => expect(e).toBeInstanceOf(ValidationError));
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    await refusal(
      arrangeBins(t.db, one.id, [
        {
          op: "moveTo",
          binId: bin.id,
          parentId: shelf.id,
          rect: R(0, 0, 1, 1),
        },
      ]),
      ValidationError,
      "Shelf A has no grid, so Bin 1 cannot be placed on it.",
    );
    await t.db.insert(stockChecks).values({ scopeLocationId: shelf.id });
    await refusal(
      arrangeBins(t.db, one.id, [
        { op: "moveTo", binId: bin.id, parentId: shelf.id },
      ]),
      ConflictError,
      "A stock check of Shelf A is open. Finish or abandon it, then move the bin.",
    );
  });

  it("is refused while a check has a line in the bin", async () => {
    const one = await drawer("Drawer 1");
    const two = await drawer("Drawer 2");
    const bin = await add(one.id, R(0, 0, 1, 1));
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, bin.id, 2);
    const [check] = await t.db
      .insert(stockChecks)
      .values({ scopeLocationId: bin.id })
      .returning();
    await t.db.insert(stockCheckLines).values({
      checkId: check?.id as string,
      itemId: item.id,
      locationId: bin.id,
      expectedQty: 2,
    });
    await rejection(
      arrangeBins(t.db, one.id, [
        { op: "moveTo", binId: bin.id, parentId: two.id },
      ]),
    ).then((e) => expect(e).toBeInstanceOf(ConflictError));
  });

  it("treats a move within the same grid as a placement", async () => {
    const one = await drawer("Drawer 1");
    const bin = await add(one.id, R(0, 0, 1, 1));
    const answer = await arrangeBins(t.db, one.id, [
      { op: "moveTo", binId: bin.id, parentId: one.id, rect: R(5, 5, 1, 1) },
    ]);
    expect(answer.bins[0]?.place).toBe("F6");
    expect(answer.undo).toEqual([
      { op: "place", binId: bin.id, rect: R(0, 0, 1, 1) },
    ]);
  });

  /** One bin exactly as the database has it: parent, position, footprint, code and stock rows. */
  async function binAsStored(id: string) {
    const [row] = rowsOf<Record<string, unknown>>(
      await t.db.execute(sql`
        select l.parent_id, l.row_idx, l.col_idx, l.row_span, l.col_span,
               l.height_units, l.archived_at is not null as archived, c.code
          from locations l left join public_codes c on c.location_id = l.id
         where l.id = ${id}
      `),
    );
    const held = rowsOf<Record<string, unknown>>(
      await t.db.execute(
        sql`select item_id, qty from stock where location_id = ${id} order by item_id`,
      ),
    );
    return { row, held, books: await ledger() };
  }

  /** Applies `changes` to the grid, then the undo it answers (to the grid it names), and finds the bin as it was. */
  async function undoneExactly(
    gridId: string,
    binId: string,
    changes: BinChange[],
  ) {
    const before = await binAsStored(binId);
    const answer = await arrangeBins(t.db, gridId, changes);
    const moved = await binAsStored(binId);
    const undone = await arrangeBins(t.db, gridId, answer.undo);
    expect(await binAsStored(binId)).toEqual(before);
    return { answer, before, moved, undone };
  }

  it("undoes a move the arrival rule resized: the bin comes back to its shelf at the footprint it had", async () => {
    const one = await drawer("Drawer 1");
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    // A bin of half a unit square (1 x 1 cells), kept on a plain shelf, with stock and a code.
    const loose = await createLocation(t.db, {
      kind: "box",
      name: "Loose",
      parentId: shelf.id,
    });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, loose.id, 3);
    const { before, moved, answer } = await undoneExactly(one.id, loose.id, [
      { op: "moveTo", binId: loose.id, parentId: one.id },
    ]);
    expect(before.row).toMatchObject({ row_span: 1, col_span: 1 });
    expect(moved.row).toMatchObject({ row_span: 2, col_span: 2 });
    expect(answer.undo).toEqual([
      {
        op: "moveTo",
        binId: loose.id,
        parentId: shelf.id,
        spans: { rowSpan: 1, colSpan: 1 },
      },
    ]);
    // Neither the move nor its undo wrote a stock movement.
    expect(before.books).toEqual(moved.books);
  });

  it("undoes a move onto a rect of another size, from a plain place and from another grid", async () => {
    const one = await drawer("Drawer 1");
    const two = await drawer("Drawer 2", 5, 5);
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const loose = await createLocation(t.db, {
      kind: "box",
      name: "Loose",
      parentId: shelf.id,
    });
    // From the shelf (1 x 1 cells) onto a 2 x 4 cell rect: back to the shelf at 1 x 1.
    const first = await undoneExactly(one.id, loose.id, [
      { op: "moveTo", binId: loose.id, parentId: one.id, rect: R(1, 1, 2, 1) },
    ]);
    expect(first.moved.row).toMatchObject({ row_span: 2, col_span: 4 });
    expect(first.answer.undo).toEqual([
      {
        op: "moveTo",
        binId: loose.id,
        parentId: shelf.id,
        spans: { rowSpan: 1, colSpan: 1 },
      },
    ]);
    // From one grid (2 x 2 cells at the back-left) onto a 3 x 1 rect of another: back at its rect.
    const bin = await add(one.id, R(0, 0, 1, 1));
    const second = await undoneExactly(one.id, bin.id, [
      {
        op: "moveTo",
        binId: bin.id,
        parentId: two.id,
        rect: R(2, 2, 0.5, 1.5),
      },
    ]);
    expect(second.moved.row).toMatchObject({ row_span: 3, col_span: 1 });
    expect(second.answer.undo).toEqual([
      { op: "moveTo", binId: bin.id, parentId: one.id, rect: R(0, 0, 1, 1) },
    ]);
  });

  it("takes a size for a move with no rect, and refuses a rect and a size together", async () => {
    const one = await drawer("Drawer 1");
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const loose = await createLocation(t.db, {
      kind: "box",
      name: "Loose",
      parentId: shelf.id,
    });
    const spans = { rowSpan: 3, colSpan: 4 };
    const { moved, answer } = await undoneExactly(one.id, loose.id, [
      { op: "moveTo", binId: loose.id, parentId: one.id, spans },
    ]);
    expect(moved.row).toMatchObject({
      row_idx: null,
      row_span: 3,
      col_span: 4,
    });
    expect(answer.undo).toEqual([
      {
        op: "moveTo",
        binId: loose.id,
        parentId: shelf.id,
        spans: { rowSpan: 1, colSpan: 1 },
      },
    ]);
    await refusal(
      arrangeBins(t.db, one.id, [
        {
          op: "moveTo",
          binId: loose.id,
          parentId: one.id,
          rect: R(0, 0, 1, 1),
          spans,
        },
      ]),
      ValidationError,
      "A move names a rect or a size, not both.",
    );
  });

  it("undoes a lifted-out bin placed by a move at another size: it is off the grid again at its old footprint", async () => {
    const one = await drawer("Drawer 1");
    const bin = await add(one.id, R(0, 0, 2, 2));
    await arrangeBins(t.db, one.id, [{ op: "liftOut", binId: bin.id }]);
    const { moved, answer } = await undoneExactly(one.id, bin.id, [
      { op: "moveTo", binId: bin.id, parentId: one.id, rect: R(3, 3, 1, 1) },
    ]);
    expect(moved.row).toMatchObject({ row_span: 2, col_span: 2 });
    expect(answer.undo).toEqual([
      {
        op: "liftOut",
        binId: bin.id,
        spans: { rowSpan: 4, colSpan: 4 },
      },
    ]);
  });

  it("moves a half-unit bin to the top level and back at its footprint", async () => {
    const one = await drawer("Drawer 1");
    const bin = await add(one.id, R(0, 0, 0.5, 0.5));
    const { moved } = await undoneExactly(one.id, bin.id, [
      { op: "moveTo", binId: bin.id, parentId: null },
    ]);
    expect(moved.row).toMatchObject({ row_span: 1, col_span: 1 });
  });

  it("moves a bin to the top level and back", async () => {
    const one = await drawer("Drawer 1");
    const bin = await add(one.id, R(0, 0, 1, 1));
    const { answer } = await expectUndoRestores(one.id, [
      { op: "moveTo", binId: bin.id, parentId: null },
    ]);
    expect(answer.bins[0]?.parentId).toBeNull();
  });
});

// --- heights -------------------------------------------------------------------------------------------

describe("heights", () => {
  it("adds a bin with a height, and without", async () => {
    const place = await drawer();
    expect(
      (await add(place.id, R(0, 0, 1, 1), { heightUnits: 6 })).heightUnits,
    ).toBe(6);
    expect((await add(place.id, R(1, 0, 1, 1))).heightUnits).toBeNull();
    expect(
      (await add(place.id, R(2, 0, 1, 1), { heightUnits: null })).heightUnits,
    ).toBeNull();
    expect(
      (await add(place.id, R(3, 0, 1, 1), { heightUnits: 30 })).heightUnits,
    ).toBe(30);
  });

  it("refuses 0, 31 and 6.5 with the sentence, on add and on setHeight", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    expect(HEIGHT_MESSAGE).toBe(
      "A height is a whole number of units of 7 mm, 1 to 30.",
    );
    for (const height of [0, 31, 6.5, -1, Number.NaN]) {
      await refusal(
        arrangeBins(t.db, place.id, [
          { op: "add", rect: R(4, 4, 1, 1), heightUnits: height },
        ]),
        ValidationError,
        HEIGHT_MESSAGE,
      );
      await refusal(
        arrangeBins(t.db, place.id, [
          { op: "setHeight", binId: bin.id, heightUnits: height },
        ]),
        ValidationError,
        HEIGHT_MESSAGE,
      );
      await refusal(
        setHeight(t.db, bin.id, height),
        ValidationError,
        HEIGHT_MESSAGE,
      );
    }
    expect(await children(place.id)).toHaveLength(1);
  });

  it("sets and clears a height, with its undo, and writes no movement and no position", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(2, 2, 1, 1), { heightUnits: 6 });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, bin.id, 2);
    const before = await ledger();
    const { answer } = await expectUndoRestores(place.id, [
      { op: "setHeight", binId: bin.id, heightUnits: 9 },
    ]);
    expect(answer.bins[0]).toMatchObject({ heightUnits: 9, place: "C3" });
    expect(answer.undo).toEqual([
      { op: "setHeight", binId: bin.id, heightUnits: 6 },
    ]);
    const cleared = await arrangeBins(t.db, place.id, [
      { op: "setHeight", binId: bin.id, heightUnits: null },
    ]);
    expect(cleared.bins[0]?.heightUnits).toBeNull();
    expect(cleared.undo).toEqual([
      { op: "setHeight", binId: bin.id, heightUnits: 6 },
    ]);
    expect(await ledger()).toEqual(before);
  });

  it("the standalone setHeight answers the previous height and works on a box on a shelf", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const box = await createLocation(t.db, {
      kind: "box",
      name: "Loose",
      parentId: shelf.id,
    });
    const set = await setHeight(t.db, box.id, 6);
    expect(set).toMatchObject({
      previous: null,
      bin: { heightUnits: 6 },
      undo: { op: "setHeight", binId: box.id, heightUnits: null },
    });
    const cleared = await setHeight(t.db, box.id, null);
    expect(cleared.previous).toBe(6);
    expect(cleared.bin.heightUnits).toBeNull();
  });

  it("refuses a height on a place that is not a box, and on an archived box", async () => {
    const place = await drawer();
    await refusal(
      setHeight(t.db, place.id, 6),
      ValidationError,
      "Only a bin has a height.",
    );
    const bin = await add(place.id, R(0, 0, 1, 1));
    await arrangeBins(t.db, place.id, [{ op: "remove", binId: bin.id }]);
    await refusal(
      setHeight(t.db, bin.id, 6),
      ConflictError,
      "Bin 1 is archived. Unarchive it first.",
    );
    await refusal(
      arrangeBins(t.db, place.id, [
        { op: "setHeight", binId: bin.id, heightUnits: 6 },
      ]),
      ConflictError,
      "Bin 1 is removed. Put it back first.",
    );
  });

  it("lift out, move, swap, change size and remove keep the height; a height never changes a swap", async () => {
    const place = await drawer();
    const a = await add(place.id, R(0, 0, 1, 1), { heightUnits: 3 });
    const b = await add(place.id, R(1, 0, 1, 1), { heightUnits: 12 });
    await arrangeBins(t.db, place.id, [
      { op: "place", binId: a.id, rect: R(1, 0, 1, 1) },
      { op: "place", binId: b.id, rect: R(0, 0, 1, 1) },
      { op: "place", binId: a.id, rect: R(1, 0, 2, 2) },
      { op: "liftOut", binId: b.id },
    ]);
    const grid = await getBinGrid(t.db, place.id);
    expect(grid.bins[0]).toMatchObject({ id: a.id, heightUnits: 3 });
    expect(grid.offGrid[0]).toMatchObject({ id: b.id, heightUnits: 12 });
  });

  it("newBinHeight is this grid's newest bin, else any grid's, else null", async () => {
    const one = await drawer("Drawer 1");
    const two = await drawer("Drawer 2");
    expect(await newBinHeight(t.db, one.id)).toBeNull();
    await add(one.id, R(0, 0, 1, 1), { heightUnits: 6 });
    // Drawer 2 has no bin yet: the newest bin anywhere.
    expect(await newBinHeight(t.db, two.id)).toBe(6);
    expect((await getBinGrid(t.db, two.id)).newBinHeight).toBe(6);
    await add(two.id, R(0, 0, 1, 1), { heightUnits: 3 });
    await add(one.id, R(1, 0, 1, 1), { heightUnits: 9 });
    expect(await newBinHeight(t.db, two.id)).toBe(3);
    expect(await newBinHeight(t.db, one.id)).toBe(9);
    // The newest bin without a height says "not recorded".
    await add(two.id, R(1, 0, 1, 1));
    expect(await newBinHeight(t.db, two.id)).toBeNull();
    // Changing one bin's height does not change the height for new bins.
    const grid = await getBinGrid(t.db, one.id);
    const first = grid.bins.find((b) => b.name === "Bin 1");
    await setHeight(t.db, first?.id as string, 20);
    expect(await newBinHeight(t.db, one.id)).toBe(9);
  });
});

// --- getBinGrid ------------------------------------------------------------------------------------------------

describe("getBinGrid", () => {
  it("reads bins row by row with what they hold, free cells, bins off the grid and items kept in the place", async () => {
    const place = await drawer();
    const b1 = await add(place.id, R(0, 0, 1, 5), { heightUnits: 6 });
    await add(place.id, R(1, 0, 1, 5));
    await add(place.id, R(3, 0, 2, 2));
    const off = await add(place.id, R(5, 0, 1, 1));
    await arrangeBins(t.db, place.id, [{ op: "liftOut", binId: off.id }]);
    const driver = await makeItem(t.db, {
      kind: "tool",
      name: "2.5 mm hex driver",
    });
    const kept = await makeItem(t.db, { kind: "tool", name: "Tweezers" });
    await makeMovement(t.db, driver.id, b1.id, 1);
    await makeMovement(t.db, kept.id, place.id, 1);
    // A part in a place inside the bin shows in the bin.
    const inner = await createLocation(t.db, {
      kind: "other",
      name: "Tray",
      parentId: b1.id,
    });
    await makeMovement(t.db, driver.id, inner.id, 2);
    const archivedItem = await makeItem(t.db, {
      name: "Retired",
      archivedAt: new Date(),
    });
    await makeMovement(t.db, archivedItem.id, b1.id, 1);

    const grid = await getBinGrid(t.db, place.id);
    expect(grid.bins.map((b) => b.name)).toEqual(["Bin 1", "Bin 2", "Bin 3"]);
    expect(grid.bins[0]?.items.map((i) => [i.name, i.qty])).toEqual([
      ["2.5 mm hex driver", 3],
    ]);
    expect(grid.bins[1]?.items).toEqual([]);
    expect(grid.items.map((i) => i.name)).toEqual(["Tweezers"]);
    expect(grid.offGrid.map((b) => b.name)).toEqual(["Bin 4"]);
    expect(grid.compartments).toEqual([]);
    expect(grid.uncovered).toEqual([]);
    // 54 units - 5 - 5 - 4 = 40 free; the lifted bin takes none.
    expect(grid.freeUnits).toBe(40);
    expect(grid.free).toHaveLength(160);
    // Free cells only; a covered cell is never listed.
    expect(
      grid.free.find((c) => c.rowIdx === 0 && c.colIdx === 0),
    ).toBeUndefined();
    expect(
      grid.free.find((c) => c.rowIdx === 0 && c.colIdx === 6),
    ).toBeUndefined();
    expect(
      grid.free.find((c) => c.rowIdx === 0 && c.colIdx === 4),
    ).toBeDefined();
  });

  it("counts free space in half units: 26.5", async () => {
    const place = await drawer();
    await add(place.id, R(0, 0, 9, 6 - 0.5));
    await add(place.id, R(0, 5.5, 8.5, 0.5));
    expect((await getBinGrid(t.db, place.id)).freeUnits).toBe(0.25);
    const other = await drawer("Other");
    await add(other.id, R(0, 0, 9, 3));
    await add(other.id, R(0, 3, 4.5, 3));
    // 54 - 27 - 13.5 units of area.
    expect((await getBinGrid(t.db, other.id)).freeUnits).toBe(13.5);
  });

  it("an organiser box placed on the grid is arranged like a bin and keeps its own grid", async () => {
    const place = await drawer();
    const { box } = await createBox(t.db, {
      parentId: place.id,
      name: "Dividers",
      rows: 1,
      cols: 3,
    });
    const answer = await arrangeBins(t.db, place.id, [
      { op: "place", binId: box.id, rect: R(0, 0, 3, 1) },
      { op: "setHeight", binId: box.id, heightUnits: 3 },
    ]);
    expect(answer.bins[0]).toMatchObject({
      name: "Dividers",
      place: "A1-C1",
      heightUnits: 3,
    });
    const [row] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, box.id));
    expect([row?.gridRows, row?.gridCols]).toEqual([1, 3]);
    await expectUndoRestores(place.id, [{ op: "liftOut", binId: box.id }]);
  });
});

// --- The ordinary place services and bins (round 1's rules, with the service in place) ------------------------------

describe("the ordinary place services with bins on a grid", () => {
  it("archive clears a bin's position and unarchive leaves it off the grid", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(2, 2, 1, 1));
    await archiveLocation(t.db, bin.id);
    const [archived] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, bin.id));
    expect([archived?.rowIdx, archived?.colIdx]).toEqual([null, null]);
    await unarchiveLocation(t.db, bin.id);
    const grid = await getBinGrid(t.db, place.id);
    expect(grid.bins).toEqual([]);
    expect(grid.offGrid.map((b) => b.name)).toEqual(["Bin 1"]);
  });

  it("moveLocation takes a bin off the grid, and the tree gives its cells and units", async () => {
    const place = await drawer();
    const bin = await add(place.id, R(2, 2, 1, 1), { heightUnits: 6 });
    const tree = await getTree(t.db);
    const drawerNode = tree.find((n) => n.id === place.id);
    expect(drawerNode).toMatchObject({
      gridRows: 12,
      gridCols: 18,
      cellsPerUnit: 2,
    });
    expect(drawerNode?.children[0]).toMatchObject({
      id: bin.id,
      rowIdx: 4,
      colIdx: 4,
      rowSpan: 2,
      colSpan: 2,
      heightUnits: 6,
      cellsPerUnit: null,
    });
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    await moveLocation(t.db, bin.id, shelf.id);
    const [moved] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, bin.id));
    expect([
      moved?.rowIdx,
      moved?.colIdx,
      moved?.rowSpan,
      moved?.colSpan,
      moved?.heightUnits,
    ]).toEqual([null, null, 2, 2, 6]);
  });

  it("a drawer never gets compartments, and an organiser box never gets a bin", async () => {
    const place = await drawer();
    await rejection(
      createCompartment(t.db, place.id, { rowIdx: 0, colIdx: 0 }),
    );
    const { box } = await createBox(t.db, { name: "Box 01", rows: 2, cols: 2 });
    await rejection(
      createLocation(t.db, { kind: "box", name: "Bin", parentId: box.id }),
    );
  });
});

// --- Two requests at once ---------------------------------------------------------------------------------------------

describe("two requests at once leave a grid its map can draw", () => {
  it("two adds over one unit: one wins, the other is refused whole", async () => {
    const place = await drawer();
    const results = await Promise.allSettled([
      arrangeBins(t.db, place.id, [{ op: "add", rect: R(0, 0, 2, 2) }]),
      arrangeBins(t.db, place.id, [{ op: "add", rect: R(1, 1, 2, 2) }]),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected");
    expect((lost as PromiseRejectedResult).reason).toBeInstanceOf(
      ConflictError,
    );
    expect(((lost as PromiseRejectedResult).reason as Error).message).toMatch(
      /^Bin \d+ does not fit at B2-C3: Bin 1 is in the way\.$|^Bin \d+ does not fit at A1-B2: Bin 1 is in the way\.$/,
    );
    await expectGridDrawable(place.id);
    expect((await getBinGrid(t.db, place.id)).bins).toHaveLength(1);
  });

  it("many adds of overlapping bins at once: the grid is always drawable and names are unique", async () => {
    const place = await drawer();
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) =>
        arrangeBins(t.db, place.id, [{ op: "add", rect: R(i % 3, 0, 2, 2) }]),
      ),
    );
    for (const r of results) {
      if (r.status === "rejected") {
        expect((r.reason as Error).message).toMatch(/in the way|taken now/);
      }
    }
    await expectGridDrawable(place.id);
    const names = (await getBinGrid(t.db, place.id)).bins.map((b) => b.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("two moves of different bins onto one free unit: one wins", async () => {
    const place = await drawer();
    const a = await add(place.id, R(0, 0, 1, 1));
    const b = await add(place.id, R(1, 0, 1, 1));
    const results = await Promise.allSettled([
      arrangeBins(t.db, place.id, [
        { op: "place", binId: a.id, rect: R(5, 5, 1, 1) },
      ]),
      arrangeBins(t.db, place.id, [
        { op: "place", binId: b.id, rect: R(5, 5, 1, 1) },
      ]),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await expectGridDrawable(place.id);
  });

  it("a resize and an add at once: no bin is left outside the grid", async () => {
    const place = await drawer();
    await Promise.allSettled([
      arrangeBins(t.db, place.id, [{ op: "add", rect: R(8, 0, 1, 1) }]),
      resizeGrid(t.db, place.id, { rows: 12, cols: 16 }),
    ]);
    await expectGridDrawable(place.id);
  });

  it("a shift at the left and an add at once: every bin lands on its own cells", async () => {
    const place = await drawer();
    await add(place.id, R(0, 0, 1, 1));
    await Promise.allSettled([
      resizeGrid(t.db, place.id, { rows: 12, cols: 20 }, { cols: "left" }),
      arrangeBins(t.db, place.id, [{ op: "add", rect: R(1, 0, 1, 1) }]),
      arrangeBins(t.db, place.id, [{ op: "add", rect: R(2, 0, 1, 1) }]),
    ]);
    await expectGridDrawable(place.id);
  });

  it("a grid change waits for the tree lock another connection holds, then sees what it wrote", async (ctx) => {
    if (t.kind !== "postgres") return ctx.skip();
    const place = await drawer();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => {};
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    // Another connection: the tree lock, then a bin at A1, not yet committed.
    const first = t.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('bindex.locations.tree'))`,
      );
      await arrangeBins(tx, place.id, [{ op: "add", rect: R(0, 0, 2, 2) }]);
      locked();
      await held;
    });
    await isLocked;
    let settled = false;
    const second = arrangeBins(t.db, place.id, [
      { op: "add", rect: R(1, 1, 1, 1) },
    ]).then(
      (value) => {
        settled = true;
        return value;
      },
      (error) => {
        settled = true;
        throw error;
      },
    );
    await new Promise((done) => setTimeout(done, 300));
    expect(settled).toBe(false);
    release();
    await first;
    const error = await rejection(second);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "Bin 2 does not fit at B2: Bin 1 is in the way.",
    );
    await expectGridDrawable(place.id);
  });

  it("a stock check cannot start in the middle of a grid change (it takes the shared lock)", async (ctx) => {
    if (t.kind !== "postgres") return ctx.skip();
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => {};
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const arranging = t.db.transaction(async (tx) => {
      await arrangeBins(tx, place.id, [
        { op: "place", binId: bin.id, rect: R(4, 4, 1, 1) },
      ]);
      locked();
      await held;
    });
    await isLocked;
    const probe = await t.db
      .transaction(async (tx) => {
        await tx.execute(sql`set local lock_timeout = '300ms'`);
        try {
          await tx.execute(
            sql`select pg_advisory_xact_lock_shared(hashtext('bindex.locations.tree'))`,
          );
          return "granted";
        } catch {
          return "waited";
        }
      })
      .catch(() => "waited");
    expect(probe).toBe("waited");
    release();
    await arranging;
  });

  it("reads a grid again after waiting for its row (section 6.3 order: tree lock, then every touched grid FOR UPDATE)", async (ctx) => {
    if (t.kind !== "postgres") return ctx.skip();
    // A writer that holds a drawer's row, without the tree lock (as no service
    // does), shrinks its grid and has not committed yet. Only the row lock makes
    // arrangeBins wait for it and read the grid it left: without the lock the
    // bin is written outside the new grid.
    const shrinkWhileArranging = async (
      gridId: string,
      run: () => Promise<unknown>,
    ) => {
      let release: () => void = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let locked: () => void = () => {};
      const isLocked = new Promise<void>((resolve) => {
        locked = resolve;
      });
      const holder = t.db.transaction(async (tx) => {
        await tx.execute(
          sql`select id from locations where id = ${gridId} for update`,
        );
        await tx
          .update(locations)
          .set({ gridRows: 4, gridCols: 4 })
          .where(eq(locations.id, gridId));
        locked();
        await held;
      });
      await isLocked;
      const outcome = run().then(
        () => null,
        (error) => error,
      );
      await new Promise((done) => setTimeout(done, 300));
      release();
      await holder;
      return outcome;
    };

    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    const error = await shrinkWhileArranging(place.id, () =>
      arrangeBins(t.db, place.id, [
        { op: "place", binId: bin.id, rect: R(3, 3, 1, 1) },
      ]),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as Error).message).toMatch(/does not fit/);
    await expectGridDrawable(place.id);

    // A grid a bin is moved to is locked too.
    const target = await drawer("Drawer 3");
    const other = await shrinkWhileArranging(target.id, () =>
      arrangeBins(t.db, place.id, [
        {
          op: "moveTo",
          binId: bin.id,
          parentId: target.id,
          rect: R(5, 5, 1, 1),
        },
      ]),
    );
    expect(other).toBeInstanceOf(Error);
    expect((other as Error).message).toMatch(/does not fit/);
    await expectGridDrawable(place.id);
    await expectGridDrawable(target.id);
  });
});

describe("when the unique index is what catches a race", () => {
  it("answers 'taken now' (409), not the compartment sentence, and writes nothing of the call", async (ctx) => {
    if (t.kind !== "postgres") return ctx.skip();
    const place = await drawer();
    const bin = await add(place.id, R(0, 0, 1, 1));
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let inserted: () => void = () => {};
    const isInserted = new Promise<void>((resolve) => {
      inserted = resolve;
    });
    // A writer that bypasses the tree lock (as no service does) puts a box that
    // is off the grid onto the unit at C3 and has not committed yet: the
    // arranging connection read it as off the grid, so only the unique index
    // can stop it.
    const rogueBox = await add(place.id, R(8, 5, 1, 1), { name: "Rogue" });
    await arrangeBins(t.db, place.id, [{ op: "liftOut", binId: rogueBox.id }]);
    const rogue = t.db.transaction(async (tx) => {
      await tx
        .update(locations)
        .set({ rowIdx: 4, colIdx: 4, rowSpan: 2, colSpan: 2 })
        .where(eq(locations.id, rogueBox.id));
      inserted();
      await held;
    });
    await isInserted;
    const arranging = arrangeBins(t.db, place.id, [
      { op: "place", binId: bin.id, rect: R(2, 2, 1, 1) },
    ]);
    const outcome = arranging.then(
      () => null,
      (error) => error,
    );
    await new Promise((done) => setTimeout(done, 300));
    release();
    await rogue;
    const error = await outcome;
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(PLACE_TAKEN);
    // The bin is where it was.
    const grid = await getBinGrid(t.db, place.id);
    expect(grid.bins.find((b) => b.id === bin.id)?.place).toBe("A1");
  });
});

describe("what the race sentence says", () => {
  it("is the design's", () => {
    expect(PLACE_TAKEN).toBe("That place on the grid is taken now; try again.");
  });
});

describe("binPlaceWords", () => {
  it("gives a bin's place, size and height, a bin off the grid no place, and says nothing of other places", async () => {
    const place = await drawer("Drawer 2");
    const [one, half, off] = (
      await arrangeBins(t.db, place.id, [
        { op: "add", rect: R(0, 0, 1, 5), heightUnits: 6 },
        { op: "add", rect: R(5.5, 2, 0.5, 1) },
        { op: "add", rect: R(3, 0, 2, 2) },
      ])
    ).bins;
    if (!one || !half || !off) throw new Error("no bins");
    await arrangeBins(t.db, place.id, [{ op: "liftOut", binId: off.id }]);
    const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf" });
    const plain = await createLocation(t.db, {
      kind: "box",
      name: "Plain",
      parentId: shelf.id,
    });
    const words = await binPlaceWords(t.db, [
      one.id,
      half.id,
      off.id,
      plain.id,
      place.id,
      "not-an-id",
    ]);
    expect([...words.keys()].sort()).toEqual([one.id, half.id, off.id].sort());
    expect(words.get(one.id)).toEqual({
      place: "A1-A5",
      size: "1×5",
      heightUnits: 6,
    });
    expect(words.get(half.id)).toEqual({
      place: "F3, right half",
      size: "0.5×1",
      heightUnits: null,
    });
    expect(words.get(off.id)).toEqual({
      place: null,
      size: "2×2",
      heightUnits: null,
    });
    expect((await binPlaceWords(t.db, [])).size).toBe(0);
  });
});
