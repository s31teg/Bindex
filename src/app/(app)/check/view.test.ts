import { beforeEach, describe, expect, it } from "vitest";
import { addGrid, arrangeBins } from "@/server/services/bins";
import { createBox } from "@/server/services/locations";
import { startCheck } from "@/server/services/stock-checks";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
} from "../../../../test/helpers/factories";
import { loadCheckView } from "./view";

const t = setupTestDb();
const actor = "user:test";

beforeEach(async () => {
  await resetData(t.db);
});

describe("loadCheckView", () => {
  it("gives a drawer's bins their own map, in cells, named by the bins' names", async () => {
    const drawer = await makeLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
    });
    await addGrid(t.db, drawer.id, 12, 18);
    const made = await arrangeBins(t.db, drawer.id, [
      { op: "add", rect: { rowIdx: 0, colIdx: 0, rowSpan: 10, colSpan: 2 } },
      { op: "add", rect: { rowIdx: 0, colIdx: 2, rowSpan: 10, colSpan: 2 } },
      { op: "add", rect: { rowIdx: 4, colIdx: 11, rowSpan: 2, colSpan: 1 } },
    ]);
    const [one, two] = made.bins;
    if (!one || !two) throw new Error("no bins");
    for (const [bin, name] of [
      [one, "2.5 mm hex driver"],
      [two, "3 mm hex driver"],
    ] as const) {
      const item = await makeItem(t.db, { kind: "tool", name });
      await makeMovement(t.db, item.id, bin.id, 1);
    }
    const kept = await makeItem(t.db, { kind: "tool", name: "Spare bit" });
    await makeMovement(t.db, kept.id, drawer.id, 2);

    const check = await startCheck(t.db, { scopeLocationId: drawer.id }, actor);
    const view = await loadCheckView(t.db, check.id);

    expect(view.boxes).toHaveLength(1);
    const [map] = view.boxes;
    expect(map).toMatchObject({
      id: drawer.id,
      name: "Drawer 2",
      gridKind: "bins",
      rows: 12,
      cols: 18,
    });
    // every bin of the drawer is on the map, counted or not
    expect(map?.cells.map((c) => c.name)).toEqual(["Bin 1", "Bin 2", "Bin 3"]);
    expect(map?.cells[0]).toMatchObject({
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 10,
      colSpan: 2,
    });
    expect(view.boxOfCell[one.id]).toBe(drawer.id);
    expect(view.boxOfCell[two.id]).toBe(drawer.id);
    // what is kept in the drawer itself has no cell on its map
    expect(view.boxOfCell[drawer.id]).toBeUndefined();
    const line = view.lines.find((l) => l.itemName === "2.5 mm hex driver");
    expect(line).toMatchObject({
      place: "Drawer 2 / Bin 1",
      placeName: "Bin 1",
    });
    expect(view.lines.find((l) => l.itemName === "Spare bit")?.place).toBe(
      "Drawer 2",
    );
  });

  it("carries each item's chosen picture on its line, null when there is none (amendment 48)", async () => {
    const room = await makeLocation(t.db, { kind: "room", name: "Garage" });
    const box = await createBox(t.db, {
      name: "Box 01",
      rows: 1,
      cols: 3,
      parentId: room.id,
    });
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
    const [a1, b1, c1] = box.compartments.map((c) => c.id);
    for (const [cell, name, pictureChoice] of [
      [a1, "Coupling nut", chosen],
      [b1, "Socket cap screw", { source: "none" }],
      [c1, "Hex nut", null],
    ] as const) {
      const item = await makeItem(t.db, { name, pictureChoice });
      await makeMovement(t.db, item.id, cell as string, 5);
    }
    const check = await startCheck(t.db, { scopeLocationId: room.id }, actor);
    const view = await loadCheckView(t.db, check.id);
    const choiceOf = (name: string) =>
      view.lines.find((l) => l.itemName === name)?.itemPictureChoice;
    expect(choiceOf("Coupling nut")).toEqual(chosen);
    expect(choiceOf("Socket cap screw")).toEqual({ source: "none" });
    expect(choiceOf("Hex nut")).toBeNull();
  });

  it("keeps an organiser box's map as it was, and a bin of a drawer beside it", async () => {
    const room = await makeLocation(t.db, { kind: "room", name: "Garage" });
    const box = await createBox(t.db, {
      name: "Box 01",
      rows: 2,
      cols: 2,
      parentId: room.id,
    });
    const item = await makeItem(t.db, { name: "Nut" });
    await makeMovement(t.db, item.id, box.compartments[0]?.id as string, 5);
    const check = await startCheck(t.db, { scopeLocationId: room.id }, actor);
    const view = await loadCheckView(t.db, check.id);
    expect(view.boxes).toHaveLength(1);
    expect(view.boxes[0]?.gridKind).toBeUndefined();
    expect(view.boxes[0]?.cells.map((c) => c.name)).toEqual([
      "A1",
      "B1",
      "A2",
      "B2",
    ]);
    expect(view.lines[0]).toMatchObject({
      place: "Box 01 / A1",
      placeName: "A1",
    });
  });

  it("counts one bin as a plain place is counted: its own lines, with the drawer's map for orientation", async () => {
    const drawer = await makeLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
    });
    await addGrid(t.db, drawer.id, 4, 4);
    const made = await arrangeBins(t.db, drawer.id, [
      { op: "add", rect: { rowIdx: 0, colIdx: 0, rowSpan: 2, colSpan: 2 } },
    ]);
    const bin = made.bins[0];
    if (!bin) throw new Error("no bin");
    const item = await makeItem(t.db, { kind: "tool", name: "Driver" });
    await makeMovement(t.db, item.id, bin.id, 1);
    const check = await startCheck(t.db, { scopeLocationId: bin.id }, actor);
    const view = await loadCheckView(t.db, check.id);
    // the bin is the check's scope: its lines are all there is, and the drawer's map shows where it sits
    expect(view.boxes.map((b) => b.id)).toEqual([drawer.id]);
    expect(view.lines).toHaveLength(1);
    expect(view.lines[0]?.place).toBe("Drawer 2 / Bin 1");
  });
});
