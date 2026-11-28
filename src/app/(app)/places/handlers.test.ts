import { beforeEach, describe, expect, it } from "vitest";
import { partDrawing } from "@/lib/part-picture";
import { type ActionContext, runAction } from "@/server/actions";
import { ConflictError, ValidationError } from "@/server/errors";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { makeItem, makeMovement } from "../../../../test/helpers/factories";
import {
  archivePlaceHandler,
  assignHomeHandler,
  assignHomeSchema,
  boxMapHandler,
  createBoxHandler,
  createBoxSchema,
  createPlaceHandler,
  createPlaceSchema,
  deletePlaceHandler,
  mergeHandler,
  mergeSchema,
  movePlaceHandler,
  resizeBoxHandler,
  searchItemsHandler,
  splitHandler,
  takeOutHandler,
  takeOutSchema,
  unarchivePlaceHandler,
  undoHandler,
  updatePlaceHandler,
} from "./handlers";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

const ctx = (): ActionContext => ({
  db: t.db,
  actor: "user:test",
  user: { id: "test" } as ActionContext["user"],
});

async function room(name = "Garage") {
  return createPlaceHandler({ kind: "room", name }, ctx());
}

describe("createPlaceHandler", () => {
  it("creates a place with a short code, inside another", async () => {
    const garage = await room();
    const cabinet = await createPlaceHandler(
      { kind: "cabinet", name: "Tool cabinet", parentId: garage.id },
      ctx(),
    );
    expect(cabinet.name).toBe("Tool cabinet");
    expect(cabinet.code).toMatch(/^[0-9A-Z]{6}$/);
  });

  it("refuses a name already used beside it, in the service's words", async () => {
    await room();
    await expect(room()).rejects.toThrow(/already a place called "Garage"/);
  });

  it("the schema accepts only the five kinds of the form", () => {
    expect(
      createPlaceSchema.safeParse({ kind: "box", name: "x" }).success,
    ).toBe(false);
    expect(
      createPlaceSchema.safeParse({ kind: "shelf", name: "x", parentId: null })
        .success,
    ).toBe(true);
  });
});

describe("createBoxHandler", () => {
  it("creates the box with one compartment per cell", async () => {
    const made = await createBoxHandler(
      { name: "Box 01", rows: 4, cols: 6 },
      ctx(),
    );
    expect(made.compartments).toBe(24);
  });

  it("refuses a grid outside the limits", async () => {
    await expect(
      createBoxHandler({ name: "Big", rows: 13, cols: 6 }, ctx()),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(
      createBoxSchema.safeParse({ name: "x", rows: 1.5, cols: 2 }).success,
    ).toBe(false);
  });
});

describe("editing a place", () => {
  it("renames it and sets and clears its notes", async () => {
    const garage = await room();
    const saved = await updatePlaceHandler(
      { id: garage.id, name: "Workshop", notes: "Main bench" },
      ctx(),
    );
    expect(saved.name).toBe("Workshop");
    const cleared = await updatePlaceHandler(
      { id: garage.id, notes: "" },
      ctx(),
    );
    expect(cleared.name).toBe("Workshop");
  });

  it("moves a place to another parent and to the top level", async () => {
    const garage = await room();
    const office = await room("Office");
    const shelf = await createPlaceHandler(
      { kind: "shelf", name: "Shelf A", parentId: garage.id },
      ctx(),
    );
    await movePlaceHandler({ id: shelf.id, parentId: office.id }, ctx());
    await movePlaceHandler({ id: shelf.id, parentId: null }, ctx());
  });

  it("refuses a move that would make a cycle", async () => {
    const garage = await room();
    const shelf = await createPlaceHandler(
      { kind: "shelf", name: "Shelf A", parentId: garage.id },
      ctx(),
    );
    await expect(
      movePlaceHandler({ id: garage.id, parentId: shelf.id }, ctx()),
    ).rejects.toThrow(/cannot go inside itself or anything it contains/);
  });

  it("archives an empty place and brings it back", async () => {
    const garage = await room();
    await archivePlaceHandler({ id: garage.id }, ctx());
    await unarchivePlaceHandler({ id: garage.id }, ctx());
  });

  it("refuses to archive a place that holds stock, and to delete one with history", async () => {
    const garage = await room();
    const shelf = await createPlaceHandler(
      { kind: "shelf", name: "Shelf A", parentId: garage.id },
      ctx(),
    );
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, shelf.id, 5);
    await expect(
      archivePlaceHandler({ id: garage.id }, ctx()),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(deletePlaceHandler({ id: garage.id }, ctx())).rejects.toThrow(
      /Move the stock out first, then archive it\./,
    );
  });

  it("deletes an empty place with everything inside it", async () => {
    const garage = await room();
    await createPlaceHandler(
      { kind: "shelf", name: "Shelf A", parentId: garage.id },
      ctx(),
    );
    expect(await deletePlaceHandler({ id: garage.id }, ctx())).toEqual({
      deleted: 2,
    });
  });
});

describe("editing a box", () => {
  async function box(rows = 3, cols = 3) {
    const made = await createBoxHandler({ name: "Box 01", rows, cols }, ctx());
    const grid = await boxMapHandler({ boxId: made.id }, ctx());
    return { made, grid };
  }

  it("merges a rectangle and splits it again", async () => {
    const { made } = await box();
    const merged = await mergeHandler(
      { boxId: made.id, rowIdx: 0, colIdx: 0, rowSpan: 2, colSpan: 2 },
      ctx(),
    );
    expect(merged.name).toBe("A1-B2");
    expect(await splitHandler({ compartmentId: merged.id }, ctx())).toEqual({
      cells: 4,
    });
  });

  it("refuses a merge of two cells that both hold stock, with the service's message", async () => {
    const { made, grid } = await box();
    const [a1, b1] = grid.compartments;
    if (!a1 || !b1) throw new Error("no cells");
    const one = await makeItem(t.db);
    const two = await makeItem(t.db);
    await makeMovement(t.db, one.id, a1.id, 3);
    await makeMovement(t.db, two.id, b1.id, 3);
    await expect(
      mergeHandler(
        { boxId: made.id, rowIdx: 0, colIdx: 0, rowSpan: 1, colSpan: 2 },
        ctx(),
      ),
    ).rejects.toThrow(/Cannot merge A1-B1/);
  });

  it("asks for at least two cells", async () => {
    const { made } = await box();
    await expect(
      mergeHandler(
        { boxId: made.id, rowIdx: 0, colIdx: 0, rowSpan: 1, colSpan: 1 },
        ctx(),
      ),
    ).rejects.toThrow("Choose at least two cells to merge");
    expect(mergeSchema.safeParse({ boxId: "x", rowIdx: 0 }).success).toBe(
      false,
    );
  });

  it("grows the grid and refuses to shrink past stock", async () => {
    const { made, grid } = await box(2, 2);
    expect(
      await resizeBoxHandler({ id: made.id, rows: 3, cols: 2 }, ctx()),
    ).toEqual({ added: 2, removed: 0 });
    const last = grid.compartments.find((c) => c.rowIdx === 1);
    if (!last) throw new Error("no cell");
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, last.id, 2);
    await expect(
      resizeBoxHandler({ id: made.id, rows: 1, cols: 2 }, ctx()),
    ).rejects.toThrow(/Cannot shrink/);
  });

  it("describes the cells for the picker's map", async () => {
    const { grid } = await box(2, 2);
    expect(grid.rows).toBe(2);
    expect(grid.cols).toBe(2);
    expect(grid.compartments).toHaveLength(4);
    expect(grid.compartments.every((c) => c.state === "empty")).toBe(true);
  });
});

describe("a compartment's stock", () => {
  async function stocked(qty: number, minQty?: number) {
    const made = await createBoxHandler(
      { name: "Box", rows: 1, cols: 2 },
      ctx(),
    );
    const grid = await boxMapHandler({ boxId: made.id }, ctx());
    const cell = grid.compartments[0];
    if (!cell) throw new Error("no cell");
    const item = await makeItem(t.db, {
      name: "Insert",
      minQty: minQty ?? null,
    });
    if (qty > 0) await makeMovement(t.db, item.id, cell.id, qty);
    return { cell, item, made };
  }

  it("takes one out and undoes it", async () => {
    const { cell, item } = await stocked(5);
    const out = await takeOutHandler(
      { itemId: item.id, locationId: cell.id, amount: 1 },
      ctx(),
    );
    expect(out.quantity).toBe(4);
    expect(await undoHandler({ movementId: out.movementId }, ctx())).toEqual({
      undone: 1,
    });
  });

  it("refuses to take out more than is there", async () => {
    const { cell, item } = await stocked(0);
    await expect(
      takeOutHandler(
        { itemId: item.id, locationId: cell.id, amount: 1 },
        ctx(),
      ),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(
      takeOutSchema.safeParse({ itemId: "a", locationId: "b", amount: 0 })
        .success,
    ).toBe(false);
  });

  it("shows low and out in the picker's map", async () => {
    const { made, item } = await stocked(3, 5);
    const grid = await boxMapHandler({ boxId: made.id }, ctx());
    const first = grid.compartments[0];
    expect(first?.state).toBe("low");
    expect(first?.quantity).toBe(3);
    expect(first?.itemName).toBe(item.name);
  });

  it("carries each item's material and kind into the picker's cells, so a picture is drawn as the box page draws it", async () => {
    const made = await createBoxHandler(
      { name: "Box", rows: 1, cols: 3 },
      ctx(),
    );
    const grid = await boxMapHandler({ boxId: made.id }, ctx());
    const [a, b, c] = grid.compartments;
    if (!a || !b || !c) throw new Error("no cells");
    const black = await makeItem(t.db, {
      name: "Socket Head Cap Screw",
      spec: "M3\u00d78",
      material: "Black Oxide",
    });
    const nylon = await makeItem(t.db, {
      name: "Hex Nut",
      spec: "M4",
      material: "Nylon",
    });
    const tool = await makeItem(t.db, {
      kind: "tool",
      name: "Hex Key",
      spec: "M3",
    });
    await makeMovement(t.db, black.id, a.id, 3);
    await makeMovement(t.db, nylon.id, b.id, 3);
    await makeMovement(t.db, tool.id, c.id, 1);
    const shown = await boxMapHandler({ boxId: made.id }, ctx());
    const words = (id: string) =>
      shown.compartments.find((cell) => cell.id === id)?.words;
    expect(words(a.id)).toMatchObject({
      material: "Black Oxide",
      kind: "part",
    });
    expect(words(b.id)).toMatchObject({ material: "Nylon", kind: "part" });
    expect(words(c.id)).toMatchObject({ kind: "tool" });
    // what the cell's picture is decided from
    expect(
      partDrawing({
        name: "Socket Head Cap Screw",
        spec: "M3\u00d78",
        ...words(a.id),
      })?.material,
    ).toBe("black");
    expect(
      partDrawing({ name: "Hex Nut", spec: "M4", ...words(b.id) }),
    ).toBeNull();
    expect(
      partDrawing({ name: "Hex Key", spec: "M3", ...words(c.id) }),
    ).toBeNull();
  });

  it("shows a cell by its item's total: 10 here, 142 in all, minimum 20 is not low", async () => {
    const { cell, item, made } = await stocked(10, 20);
    const other = await createPlaceHandler(
      { kind: "room", name: "Shed" },
      ctx(),
    );
    await makeMovement(t.db, item.id, other.id, 132);
    const grid = await boxMapHandler({ boxId: made.id }, ctx());
    const shown = grid.compartments.find((c) => c.id === cell.id);
    expect(shown?.state).toBe("occupied");
    expect(shown?.quantity).toBe(10);
  });

  it("finds an item by search and gives it a home, idempotently", async () => {
    const { cell } = await stocked(0);
    const loose = await makeItem(t.db, { name: "Hex nut" });
    const found = await searchItemsHandler({ query: "hex" }, ctx());
    expect(found.map((f) => f.name)).toContain("Hex nut");
    const first = await assignHomeHandler(
      { itemId: loose.id, locationId: cell.id },
      ctx(),
    );
    const again = await assignHomeHandler(
      { itemId: loose.id, locationId: cell.id },
      ctx(),
    );
    expect(first.created).toBe(true);
    expect(again.created).toBe(false);
    expect(
      assignHomeSchema.safeParse({ itemId: "", locationId: "x" }).success,
    ).toBe(false);
  });

  it("an empty search finds nothing", async () => {
    expect(await searchItemsHandler({ query: "  " }, ctx())).toEqual([]);
  });
});

describe("through runAction", () => {
  it("a bad grid comes back as a message beside its field, not a throw", async () => {
    const result = await runAction(
      createBoxSchema,
      { name: "Box", rows: "4", cols: 6 },
      createBoxHandler,
      { requireUser: async () => ({ id: "test" }) as never, getDb: () => t.db },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.fields?.rows).toBeTruthy();
  });

  it("the service's refusal comes back as its own message", async () => {
    await room();
    const result = await runAction(
      createPlaceSchema,
      { kind: "room", name: "Garage" },
      createPlaceHandler,
      { requireUser: async () => ({ id: "test" }) as never, getDb: () => t.db },
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "conflict",
        message: expect.stringContaining("already a place called"),
      },
    });
  });
});
