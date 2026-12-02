import { beforeEach, describe, expect, it } from "vitest";
import { partDrawing } from "@/lib/part-picture";
import { type ActionContext, runAction } from "@/server/actions";
import { ConflictError, ValidationError } from "@/server/errors";
import { addGrid, arrangeBins } from "@/server/services/bins";
import {
  createLocation,
  getLocation,
  getRemovalState,
} from "@/server/services/locations";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { makeItem, makeMovement } from "../../../../test/helpers/factories";
import {
  addCompartmentHandler,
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
  placeIdSchema,
  removalStateHandler,
  resizeBoxHandler,
  resizeBoxSchema,
  resizePlanHandler,
  resizePlanSchema,
  searchItemsHandler,
  splitHandler,
  splitPlanHandler,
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

  it("the schema accepts only the kinds of the form", () => {
    expect(
      createPlaceSchema.safeParse({ kind: "box", name: "x" }).success,
    ).toBe(false);
    expect(
      createPlaceSchema.safeParse({ kind: "shelf", name: "x", parentId: null })
        .success,
    ).toBe(true);
    for (const kind of ["storage_box", "bag"]) {
      expect(createPlaceSchema.safeParse({ kind, name: "x" }).success).toBe(
        true,
      );
    }
  });

  it("answers the kind it made", async () => {
    const shelf = await createPlaceHandler(
      { kind: "shelf", name: "Wall rack" },
      ctx(),
    );
    expect(shelf.kind).toBe("shelf");
    const box = await createPlaceHandler(
      { kind: "storage_box", name: "Box 07", parentId: shelf.id },
      ctx(),
    );
    expect(box.kind).toBe("storage_box");
  });

  it("stores a storage box's description as its notes, cleaned", async () => {
    const shelf = await createPlaceHandler(
      { kind: "shelf", name: "Wall rack" },
      ctx(),
    );
    const box = await createPlaceHandler(
      {
        kind: "storage_box",
        name: "Box 07",
        parentId: shelf.id,
        description: "  Cables \t and   cards ",
      },
      ctx(),
    );
    expect((await getLocation(t.db, box.id))?.notes).toBe("Cables and cards");
    const bag = await createPlaceHandler(
      {
        kind: "bag",
        name: "Bag 1",
        parentId: box.id,
        description: "USB cables",
      },
      ctx(),
    );
    expect((await getLocation(t.db, bag.id))?.notes).toBe("USB cables");
    const blank = await createPlaceHandler(
      { kind: "bag", name: "Bag 2", parentId: box.id, description: "   " },
      ctx(),
    );
    expect((await getLocation(t.db, blank.id))?.notes).toBeNull();
  });

  it("ignores a description given with any other kind", async () => {
    const room = await createPlaceHandler(
      { kind: "room", name: "Garage", description: "Tools" },
      ctx(),
    );
    expect((await getLocation(t.db, room.id))?.notes).toBeNull();
  });

  it("refuses a description of more than 60 characters, naming the field", () => {
    const parsed = createPlaceSchema.safeParse({
      kind: "bag",
      name: "Bag 1",
      description: "x".repeat(61),
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual(["description"]);
    expect(parsed.error?.issues[0]?.message).toBe(
      "A description can be at most 60 characters.",
    );
  });

  it("refuses a place inside a bag and a storage box inside a storage box, in the service's words", async () => {
    const shelf = await createPlaceHandler(
      { kind: "shelf", name: "Wall rack" },
      ctx(),
    );
    const box = await createPlaceHandler(
      { kind: "storage_box", name: "Box 07", parentId: shelf.id },
      ctx(),
    );
    const bag = await createPlaceHandler(
      { kind: "bag", name: "Bag 1", parentId: box.id },
      ctx(),
    );
    await expect(
      createPlaceHandler(
        { kind: "other", name: "Tray", parentId: bag.id },
        ctx(),
      ),
    ).rejects.toThrow(/is a bag; it holds things, not other places/);
    await expect(
      createPlaceHandler(
        { kind: "storage_box", name: "Box 08", parentId: box.id },
        ctx(),
      ),
    ).rejects.toThrow(
      /is a storage box; another storage box does not go inside it/,
    );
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

  it("answers what archiving or deleting would do now, with the service's own sentences, and follows the place as it changes", async () => {
    const garage = await room();
    const shelf = await createPlaceHandler(
      { kind: "shelf", name: "Shelf A", parentId: garage.id },
      ctx(),
    );
    const before = await removalStateHandler({ id: shelf.id }, ctx());
    expect(before).toEqual(await getRemovalState(t.db, shelf.id));
    expect(before.canDelete).toBe(true);
    // Stock arrives after the page was loaded: the next answer says so.
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, shelf.id, 5);
    const after = await removalStateHandler({ id: shelf.id }, ctx());
    expect(after.canDelete).toBe(false);
    expect(after.canArchive).toBe(false);
    expect(after.sentences).toEqual(
      (await getRemovalState(t.db, shelf.id)).sentences,
    );
    expect(after.sentences.refusal).toMatch(/Move the stock out first/);
  });

  it("the removal state is refused for a place that does not exist, in the action's own shape", async () => {
    const result = await runAction(
      placeIdSchema,
      { id: "no-such-place" },
      removalStateHandler,
      {
        requireUser: async () => ({ id: "test" }) as never,
        getDb: () => t.db,
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("not_found");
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
    expect(merged).toMatchObject({
      name: "A1-B2",
      rowSpan: 2,
      colSpan: 2,
    });
    expect(merged.hidden.map((h) => h.name)).toEqual(["B1", "A2", "B2"]);
    const split = await splitHandler({ compartmentId: merged.id }, ctx());
    expect(split.cells.map((c) => c.name)).toEqual(["A1", "A2", "B1", "B2"]);
    expect(split.restored.map((c) => c.name)).toEqual(["B1", "A2", "B2"]);
    expect(split.created).toEqual([]);
    expect(split.undo).toEqual({
      merge: { rowIdx: 0, colIdx: 0, rowSpan: 2, colSpan: 2 },
    });
  });

  it("merges two cells that both hold parts and answers with the undo that puts each back", async () => {
    const { made, grid } = await box();
    const [a1, b1] = grid.compartments;
    if (!a1 || !b1) throw new Error("no cells");
    const one = await makeItem(t.db);
    const two = await makeItem(t.db);
    await makeMovement(t.db, one.id, a1.id, 3);
    await makeMovement(t.db, two.id, b1.id, 7);
    const merged = await mergeHandler(
      { boxId: made.id, rowIdx: 0, colIdx: 0, rowSpan: 1, colSpan: 2 },
      ctx(),
    );
    expect(merged.undo.split.compartmentId).toBe(a1.id);
    expect(merged.undo.split.placements).toHaveLength(2);
    expect(merged.undo.split.placements).toEqual(
      expect.arrayContaining([
        { itemId: one.id, cellId: a1.id, qty: 3 },
        { itemId: two.id, cellId: b1.id, qty: 7 },
      ]),
    );
    // The undo, as the grid page sends it: exact, and nothing moved but the second part.
    const undone = await splitHandler(
      {
        compartmentId: merged.undo.split.compartmentId,
        placements: merged.undo.split.placements,
      },
      ctx(),
    );
    expect(undone.moved).toEqual([{ itemId: two.id, cellId: b1.id, qty: 7 }]);
    expect(undone.cells.map((c) => c.name)).toEqual(["A1", "B1"]);
  });

  it("splits with the sheet's placements, and refuses placements that no longer add up", async () => {
    const { made, grid } = await box();
    const [a1, b1] = grid.compartments;
    if (!a1 || !b1) throw new Error("no cells");
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, a1.id, 5);
    await makeMovement(t.db, item.id, b1.id, 3);
    const merged = await mergeHandler(
      { boxId: made.id, rowIdx: 0, colIdx: 0, rowSpan: 1, colSpan: 2 },
      ctx(),
    );
    const plan = await splitPlanHandler({ compartmentId: merged.id }, ctx());
    expect(plan.cells.map((c) => c.name)).toEqual(["A1", "B1"]);
    expect(plan.parts[0]?.asBefore).toEqual([
      { cellId: a1.id, qty: 5 },
      { cellId: b1.id, qty: 3 },
    ]);
    await expect(
      splitHandler(
        {
          compartmentId: merged.id,
          placements: [{ itemId: item.id, cellId: b1.id, qty: 7 }],
        },
        ctx(),
      ),
    ).rejects.toMatchObject({ details: { reason: "placements" } });
    const done = await splitHandler(
      {
        compartmentId: merged.id,
        placements: [{ itemId: item.id, cellId: b1.id, qty: 8 }],
      },
      ctx(),
    );
    expect(done.moved).toEqual([{ itemId: item.id, cellId: b1.id, qty: 8 }]);
  });

  it("names the cells of a split the way the toast does: itself, the cells that came back down each column, then the new ones", async () => {
    const { made } = await box(4, 6);
    // E3-F4 is merged first; D3, D4 and E3-F4 then merge into D3-F4.
    await mergeHandler(
      { boxId: made.id, rowIdx: 2, colIdx: 4, rowSpan: 2, colSpan: 2 },
      ctx(),
    );
    const outer = await mergeHandler(
      { boxId: made.id, rowIdx: 2, colIdx: 3, rowSpan: 2, colSpan: 3 },
      ctx(),
    );
    const split = await splitHandler({ compartmentId: outer.id }, ctx());
    expect(split.cells.map((c) => c.name)).toEqual(["D3", "D4", "E3-F4"]);
  });

  it("adds a compartment for a cell that has none", async () => {
    const { made, grid } = await box(2, 2);
    const last = grid.compartments.find(
      (c) => c.rowIdx === 1 && c.colIdx === 1,
    );
    if (!last) throw new Error("no cell");
    await deletePlaceHandler({ id: last.id }, ctx());
    const added = await addCompartmentHandler(
      { boxId: made.id, rowIdx: 1, colIdx: 1 },
      ctx(),
    );
    expect(added.name).toBe("B2");
    expect(added.code).toMatch(/^[0-9A-Z]{6}$/);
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
    const grown = await resizeBoxHandler(
      { id: made.id, rows: 3, cols: 2 },
      ctx(),
    );
    expect(grown).toEqual({
      added: 2,
      removed: 0,
      addedIds: [expect.any(String), expect.any(String)],
      before: { rows: 2, cols: 2 },
    });
    const last = grid.compartments.find((c) => c.rowIdx === 1);
    if (!last) throw new Error("no cell");
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, last.id, 2);
    await expect(
      resizeBoxHandler({ id: made.id, rows: 1, cols: 2 }, ctx()),
    ).rejects.toThrow(/Cannot shrink/);
  });

  it("plans a resize without changing anything, then resizes with the ids it was shown", async () => {
    const { made } = await box(2, 3);
    const plan = await resizePlanHandler(
      { id: made.id, rows: 2, cols: 2 },
      ctx(),
    );
    expect(plan).toMatchObject({ rows: 2, cols: 2, adds: 0 });
    expect(plan.removes.map((r) => [r.name, r.hiddenCells])).toEqual([
      ["C1", 0],
      ["C2", 0],
    ]);
    expect(
      (await boxMapHandler({ boxId: made.id }, ctx())).compartments,
    ).toHaveLength(6);
    expect(
      await resizeBoxHandler(
        {
          id: made.id,
          rows: 2,
          cols: 2,
          expectRemoved: plan.removes.map((r) => r.id),
        },
        ctx(),
      ),
    ).toEqual({
      added: 0,
      removed: 2,
      addedIds: [],
      before: { rows: 2, cols: 3 },
    });
  });

  it("answers the ids of the compartments a grow added, and none when it adds nothing", async () => {
    const { made } = await box(2, 2);
    const before = new Set(
      (await boxMapHandler({ boxId: made.id }, ctx())).compartments.map(
        (c) => c.id,
      ),
    );
    const grown = await resizeBoxHandler(
      { id: made.id, rows: 3, cols: 3 },
      ctx(),
    );
    const after = (await boxMapHandler({ boxId: made.id }, ctx())).compartments;
    const fresh = after.filter((c) => !before.has(c.id)).map((c) => c.id);
    expect(fresh).toHaveLength(5);
    expect(grown.added).toBe(5);
    expect([...grown.addedIds].sort()).toEqual([...fresh].sort());
    // A resize that changes nothing, and one that only removes, add nothing.
    expect(
      await resizeBoxHandler({ id: made.id, rows: 3, cols: 3 }, ctx()),
    ).toEqual({
      added: 0,
      removed: 0,
      addedIds: [],
      before: { rows: 3, cols: 3 },
    });
    expect(
      (
        await resizeBoxHandler(
          { id: made.id, rows: 2, cols: 2, expectRemoved: [...grown.addedIds] },
          ctx(),
        )
      ).addedIds,
    ).toEqual([]);
  });

  it("refuses a resize whose shown compartments changed, and changes nothing", async () => {
    const { made } = await box(2, 3);
    const plan = await resizePlanHandler(
      { id: made.id, rows: 2, cols: 2 },
      ctx(),
    );
    await expect(
      resizeBoxHandler(
        {
          id: made.id,
          rows: 2,
          cols: 2,
          expectRemoved: plan.removes.slice(1).map((r) => r.id),
        },
        ctx(),
      ),
    ).rejects.toThrow(
      "Box 01 changed since this was shown. Close this and press Resize grid again.",
    );
    expect(
      (await boxMapHandler({ boxId: made.id }, ctx())).compartments,
    ).toHaveLength(6);
    // Without expectRemoved the same resize goes through, as before.
    expect(
      await resizeBoxHandler({ id: made.id, rows: 2, cols: 2 }, ctx()),
    ).toEqual({
      added: 0,
      removed: 2,
      addedIds: [],
      before: { rows: 2, cols: 3 },
    });
  });

  it("plans a refusal in the resize's own words", async () => {
    const { made, grid } = await box(2, 2);
    const last = grid.compartments.find((c) => c.rowIdx === 1);
    if (!last) throw new Error("no cell");
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, last.id, 2);
    const planned = await resizePlanHandler(
      { id: made.id, rows: 1, cols: 2 },
      ctx(),
    ).catch((e) => e);
    const resized = await resizeBoxHandler(
      { id: made.id, rows: 1, cols: 2 },
      ctx(),
    ).catch((e) => e);
    expect(planned).toBeInstanceOf(ConflictError);
    expect(planned.message).toBe(resized.message);
  });

  it("validates the plan and the resize input; expectRemoved is a strict list of ids", () => {
    expect(
      resizePlanSchema.safeParse({ id: "x", rows: 2, cols: 2 }).success,
    ).toBe(true);
    expect(
      resizePlanSchema.safeParse({ id: "x", rows: "2", cols: 2 }).success,
    ).toBe(false);
    expect(
      resizeBoxSchema.safeParse({ id: "x", rows: 2, cols: 2 }).success,
    ).toBe(true);
    expect(
      resizeBoxSchema.safeParse({
        id: "x",
        rows: 2,
        cols: 2,
        expectRemoved: ["a", "b"],
      }).success,
    ).toBe(true);
    for (const expectRemoved of ["a", [1], [""], [{}], null]) {
      expect(
        resizeBoxSchema.safeParse({ id: "x", rows: 2, cols: 2, expectRemoved })
          .success,
      ).toBe(false);
    }
  });

  it("the plan action asks for a session like the others", async () => {
    const result = await runAction(
      resizePlanSchema,
      { id: "x", rows: 2, cols: 2 },
      resizePlanHandler,
      {
        requireUser: async () => {
          throw new Error("no session");
        },
        getDb: () => t.db,
      },
    );
    expect(result.ok).toBe(false);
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

  it("carries each item's chosen picture into the picker's cells (null when there is none), and none for a cell of two", async () => {
    const made = await createBoxHandler(
      { name: "Box", rows: 1, cols: 3 },
      ctx(),
    );
    const grid = await boxMapHandler({ boxId: made.id }, ctx());
    const [a, b, c] = grid.compartments;
    if (!a || !b || !c) throw new Error("no cells");
    const chosen = {
      source: "drawing",
      drawing: {
        type: "nut",
        thread: "M4",
        length: null,
        outerDiameter: null,
        material: "steel",
      },
    } as const;
    const coupling = await makeItem(t.db, {
      name: "Coupling nut",
      spec: "M4",
      pictureChoice: chosen,
    });
    const screw = await makeItem(t.db, {
      name: "Socket cap screw",
      spec: "M3\u00d723",
      pictureChoice: { source: "none" },
    });
    const plain = await makeItem(t.db, { name: "Hex nut", spec: "M3" });
    const second = await makeItem(t.db, {
      name: "Washer",
      spec: "M3",
      pictureChoice: chosen,
    });
    await makeMovement(t.db, coupling.id, a.id, 3);
    await makeMovement(t.db, screw.id, b.id, 3);
    await makeMovement(t.db, plain.id, c.id, 3);
    await makeMovement(t.db, second.id, c.id, 3);
    const shown = await boxMapHandler({ boxId: made.id }, ctx());
    const words = (id: string) =>
      shown.compartments.find((cell) => cell.id === id)?.words;
    expect(words(a.id)?.pictureChoice).toEqual(chosen);
    expect(words(b.id)?.pictureChoice).toEqual({ source: "none" });
    // A cell of two parts shows no picture, whatever either chose.
    expect(words(c.id)).not.toHaveProperty("pictureChoice");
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

describe("the map of a drawer with a grid", () => {
  it("gives the bins in cells, named, marked as a bin grid, with what each holds", async () => {
    const drawer = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
    });
    await addGrid(t.db, drawer.id, 12, 18);
    const made = await arrangeBins(t.db, drawer.id, [
      { op: "add", rect: { rowIdx: 0, colIdx: 0, rowSpan: 10, colSpan: 2 } },
      { op: "add", rect: { rowIdx: 4, colIdx: 11, rowSpan: 2, colSpan: 1 } },
    ]);
    const [one] = made.bins;
    if (!one) throw new Error("no bins");
    const item = await makeItem(t.db, {
      kind: "tool",
      name: "T10 Torx driver",
    });
    await makeMovement(t.db, item.id, one.id, 1);

    const map = await boxMapHandler({ boxId: drawer.id }, ctx());
    expect(map).toMatchObject({ gridKind: "bins", rows: 12, cols: 18 });
    expect(map.compartments).toHaveLength(2);
    expect(map.compartments[0]).toMatchObject({
      id: one.id,
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 10,
      colSpan: 2,
      name: "Bin 1",
      spoken: "Bin 1, A1-A5",
      state: "occupied",
      itemName: "T10 Torx driver",
    });
    expect(map.compartments[1]).toMatchObject({
      name: "Bin 2",
      spoken: "Bin 2, F3, right half",
      state: "empty",
    });
  });

  it("keeps an organiser box's map and marks it as one", async () => {
    const made = await createBoxHandler(
      { name: "Box 01", rows: 2, cols: 2 },
      ctx(),
    );
    const map = await boxMapHandler({ boxId: made.id }, ctx());
    expect(map.gridKind).toBe("organiser");
    expect(map.compartments.map((c) => c.id)).toHaveLength(4);
  });

  it("refuses a place that has no grid, as before", async () => {
    const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf" });
    await expect(
      boxMapHandler({ boxId: shelf.id }, ctx()),
    ).rejects.toBeTruthy();
  });
});
