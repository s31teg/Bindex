import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addGrid, arrangeBins, getBinGrid } from "@/server/services/bins";
import { createItem } from "@/server/services/items";
import {
  createBox,
  createLocation,
  getBoxGrid,
  getContents,
} from "@/server/services/locations";
import { setDefaultMinQty } from "@/server/services/minimum";
import { clearSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { loadBinView, loadBoxView } from "./_data";

const t = setupTestDb();
const actor = "user:test";

beforeEach(async () => {
  await resetData(t.db);
});
afterEach(async () => {
  await clearSetting(t.db, "defaultMinQty");
});

const part = (
  name: string,
  locationId: string,
  quantity: number,
  minQty?: number,
) =>
  createItem(
    t.db,
    {
      kind: "part",
      name,
      ...(minQty === undefined ? {} : { minQty }),
      placement: { locationId, quantity },
    },
    actor,
  );

describe("the box page's items carry the minimum in force (default minimum)", () => {
  it("copies minQtyInForce, and keeps minQty as the own minimum, in a compartment", async () => {
    await setDefaultMinQty(t.db, 10);
    const { box, compartments } = await createBox(t.db, {
      name: "Box 06",
      rows: 1,
      cols: 2,
    });
    const [a1, b1] = compartments;
    if (!a1 || !b1) throw new Error("no compartments");
    await part("Insert follows", a1.id, 5);
    await part("Insert own", b1.id, 5, 20);

    const view = await loadBoxView(
      t.db,
      await getBoxGrid(t.db, box.id),
      "/places/BOX0001",
    );
    const byName = new Map(view.all.map((i) => [i.name, i]));
    expect(byName.get("Insert follows")).toMatchObject({
      minQty: null,
      minQtyInForce: 10,
      state: "low",
    });
    expect(byName.get("Insert own")).toMatchObject({
      minQty: 20,
      minQtyInForce: 20,
      state: "low",
    });
  });

  it("with no default stored, minQtyInForce is the own minimum, and null for a part with none", async () => {
    const { box, compartments } = await createBox(t.db, {
      name: "Box 06",
      rows: 1,
      cols: 2,
    });
    const [a1, b1] = compartments;
    if (!a1 || !b1) throw new Error("no compartments");
    await part("Insert follows", a1.id, 5);
    await part("Insert own", b1.id, 5, 20);
    const view = await loadBoxView(
      t.db,
      await getBoxGrid(t.db, box.id),
      "/places/BOX0001",
    );
    const byName = new Map(view.all.map((i) => [i.name, i]));
    expect(byName.get("Insert follows")).toMatchObject({
      minQty: null,
      minQtyInForce: null,
      state: "ok",
    });
    expect(byName.get("Insert own")).toMatchObject({
      minQty: 20,
      minQtyInForce: 20,
    });
  });
});

describe("the drawer page's items carry the minimum in force (default minimum)", () => {
  it("copies minQtyInForce for an item in a bin", async () => {
    await setDefaultMinQty(t.db, 10);
    const room = await createLocation(t.db, { kind: "room", name: "Garage" });
    const drawer = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
      parentId: room.id,
    });
    await addGrid(t.db, drawer.id, 12, 18);
    const made = await arrangeBins(t.db, drawer.id, [
      { op: "add", rect: { rowIdx: 0, colIdx: 0, rowSpan: 4, colSpan: 4 } },
    ]);
    const bin = made.bins[0];
    if (!bin) throw new Error("no bin");
    await part("Bit follows", bin.id, 4);

    const view = await loadBinView(
      t.db,
      await getBinGrid(t.db, drawer.id),
      "/places/BIN0001",
    );
    expect(view.all).toHaveLength(1);
    expect(view.all[0]).toMatchObject({
      name: "Bit follows",
      minQty: null,
      minQtyInForce: 10,
      state: "low",
    });
  });
});

describe("a place's rows carry the minimum in force (default minimum)", () => {
  it("getContents rows have minQtyInForce 10 for a part that follows the default", async () => {
    await setDefaultMinQty(t.db, 10);
    const { box, compartments } = await createBox(t.db, {
      name: "Box 06",
      rows: 1,
      cols: 1,
    });
    const [a1] = compartments;
    if (!a1) throw new Error("no compartment");
    await part("Insert follows", a1.id, 5);
    const rows = await getContents(t.db, box.id, { recursive: true });
    expect(rows[0]).toMatchObject({
      minQty: null,
      minQtyInForce: 10,
      state: "low",
    });
  });
});

describe("the owner's chosen picture reaches the places pages (amendment 48)", () => {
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
  const choosing = (name: string, locationId: string, pictureChoice: unknown) =>
    createItem(
      t.db,
      {
        kind: "part",
        name,
        pictureChoice: pictureChoice as never,
        placement: { locationId, quantity: 5 },
      },
      actor,
    );

  it("the box page's link() carries it for a part in a compartment, null when there is none", async () => {
    const { box, compartments } = await createBox(t.db, {
      name: "Box 06",
      rows: 1,
      cols: 3,
    });
    const [a1, b1, c1] = compartments;
    if (!a1 || !b1 || !c1) throw new Error("no compartments");
    await choosing("Coupling nut", a1.id, chosen);
    await choosing("Screw", b1.id, { source: "none" });
    await choosing("Hex nut", c1.id, null);
    const view = await loadBoxView(
      t.db,
      await getBoxGrid(t.db, box.id),
      "/places/BOX0001",
    );
    const byName = new Map(view.all.map((i) => [i.name, i.pictureChoice]));
    expect(byName.get("Coupling nut")).toEqual(chosen);
    expect(byName.get("Screw")).toEqual({ source: "none" });
    expect(byName.get("Hex nut")).toBeNull();
  });

  it("the box page's link() carries it for a part kept in the box itself", async () => {
    const { box } = await createBox(t.db, { name: "Box 07", rows: 1, cols: 1 });
    await choosing("Coupling nut", box.id, chosen);
    const view = await loadBoxView(
      t.db,
      await getBoxGrid(t.db, box.id),
      "/places/BOX0001",
    );
    expect(view.loose.map((i) => i.pictureChoice)).toEqual([chosen]);
  });

  it("the drawer page's link() carries it for a part in a bin", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Garage" });
    const drawer = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
      parentId: room.id,
    });
    await addGrid(t.db, drawer.id, 12, 18);
    const made = await arrangeBins(t.db, drawer.id, [
      { op: "add", rect: { rowIdx: 0, colIdx: 0, rowSpan: 4, colSpan: 4 } },
    ]);
    const bin = made.bins[0];
    if (!bin) throw new Error("no bin");
    await choosing("Coupling nut", bin.id, chosen);
    const view = await loadBinView(
      t.db,
      await getBinGrid(t.db, drawer.id),
      "/places/BIN0001",
    );
    expect(view.all.map((i) => i.pictureChoice)).toEqual([chosen]);
  });
});

describe("the items' links say which page they are drawn on", () => {
  async function stocked(name: string, locationId: string) {
    const item = await createItem(
      t.db,
      {
        kind: "part",
        name,
        placement: { locationId, quantity: 5 },
      },
      "user:test",
    );
    return item;
  }

  it("a box's items carry the box's address as their from", async () => {
    const { box, compartments } = await createBox(t.db, {
      name: "Box 08",
      rows: 1,
      cols: 1,
    });
    const [a1] = compartments;
    if (!a1) throw new Error("no compartments");
    const item = await stocked("Coupling nut", a1.id);
    const loose = await stocked("Spare screw", box.id);
    const view = await loadBoxView(
      t.db,
      await getBoxGrid(t.db, box.id),
      "/places/BOX0008",
    );
    const from = "?from=%2Fplaces%2FBOX0008";
    expect(view.compartments[0]?.items[0]?.href).toBe(`/i/${item.code}${from}`);
    expect(view.loose[0]?.href).toBe(`/i/${loose.code}${from}`);
  });

  it("a bin's items carry the page's address as their from", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Garage" });
    const drawer = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 3",
      parentId: room.id,
    });
    await addGrid(t.db, drawer.id, 12, 18);
    const made = await arrangeBins(t.db, drawer.id, [
      { op: "add", rect: { rowIdx: 0, colIdx: 0, rowSpan: 4, colSpan: 4 } },
    ]);
    const bin = made.bins[0];
    if (!bin) throw new Error("no bin");
    const item = await stocked("Bit", bin.id);
    const view = await loadBinView(
      t.db,
      await getBinGrid(t.db, drawer.id),
      "/places/DRW0003",
    );
    expect(view.all[0]?.href).toBe(`/i/${item.code}?from=%2Fplaces%2FDRW0003`);
  });
});
