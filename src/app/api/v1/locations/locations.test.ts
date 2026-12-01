import { beforeEach, describe, expect, it, vi } from "vitest";
import { stockChecks } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { createApiFixtures } from "@/server/http/test-harness";
import { createItem } from "@/server/services/items";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser } from "../../../../../test/helpers/factories";
import * as code from "../codes/[code]/route";
import * as archive from "./[idOrCode]/archive/route";
import * as binsRoute from "./[idOrCode]/bins/route";
import * as compartments from "./[idOrCode]/compartments/route";
import * as contents from "./[idOrCode]/contents/route";
import * as gridRoute from "./[idOrCode]/grid/route";
import * as merge from "./[idOrCode]/merge/route";
import * as move from "./[idOrCode]/move/route";
import * as resize from "./[idOrCode]/resize/route";
import * as one from "./[idOrCode]/route";
import * as split from "./[idOrCode]/split/route";
import * as unarchive from "./[idOrCode]/unarchive/route";
import * as boxes from "./boxes/route";
import * as collection from "./route";

vi.mock("next/server", () => ({ connection: async () => {} }));
const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

const t = setupTestDb();
let api: Awaited<ReturnType<typeof createApiFixtures>>;

beforeEach(async () => {
  await resetData(t.db);
  holder.db = t.db as Database;
  api = await createApiFixtures(t.db, (await makeUser(t.db)).id);
});

type Call = Parameters<typeof api.call>[0];
const post = (handler: Call, idOrCode: string, body?: unknown, as?: "read") =>
  api.call(handler, {
    method: "POST",
    path: "/x",
    params: { idOrCode },
    body,
    as,
  });

async function makeRoom(name = "Garage") {
  const answer = await api.call(collection.POST, {
    method: "POST",
    path: "/locations",
    body: { kind: "room", name },
  });
  expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  return answer.body;
}
async function makeBox(
  parentId: string | null,
  name = "Box 01",
  rows = 2,
  cols = 3,
) {
  const answer = await api.call(boxes.POST, {
    method: "POST",
    path: "/locations/boxes",
    body: { parentId, name, rows, cols },
  });
  expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  return answer.body as {
    box: { id: string; code: string };
    compartments: { id: string; name: string; code: string }[];
  };
}

describe("POST /locations", () => {
  it("creates a place under a parent given by short code, with its own code", async () => {
    const room = await makeRoom();
    const cabinet = await api.call(collection.POST, {
      method: "POST",
      path: "/locations",
      body: {
        parentId: room.code,
        kind: "cabinet",
        name: "Cabinet",
        notes: "left wall",
      },
    });
    expect(cabinet.status).toBe(201);
    expect(cabinet.body).toMatchObject({
      parentId: room.id,
      kind: "cabinet",
      name: "Cabinet",
      notes: "left wall",
      code: expect.stringMatching(/^[0-9A-Z]{6}$/),
    });
  });

  it("refuses a compartment, an unknown kind, an unknown field and an unknown parent", async () => {
    const compartment = await api.call(collection.POST, {
      method: "POST",
      path: "/x",
      body: { kind: "compartment", name: "A1" },
    });
    expect(compartment.status).toBe(400);
    expect(
      (
        await api.call(collection.POST, {
          method: "POST",
          path: "/x",
          body: { kind: "attic", name: "x" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api.call(collection.POST, {
          method: "POST",
          path: "/x",
          body: { kind: "room", name: "x", colour: 1 },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api.call(collection.POST, {
          method: "POST",
          path: "/x",
          body: { kind: "shelf", name: "x", parentId: "ZZZZZZ" },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await api.call(collection.POST, {
          method: "POST",
          path: "/x",
          body: { kind: "room", name: "x" },
          as: "read",
        })
      ).status,
    ).toBe(403);
  });
});

describe("POST /locations: storage boxes and bags", () => {
  const create = (body: unknown) =>
    api.call(collection.POST, { method: "POST", path: "/locations", body });

  it("takes the kinds storage_box and bag, and a bag goes in a storage box", async () => {
    const room = await makeRoom();
    const box = await create({
      parentId: room.id,
      kind: "storage_box",
      name: "Box 07",
      notes: "Cables and cards",
    });
    expect(box.status, JSON.stringify(box.body)).toBe(201);
    expect(box.body).toMatchObject({
      kind: "storage_box",
      parentId: room.id,
      notes: "Cables and cards",
      code: expect.stringMatching(/^[0-9A-Z]{6}$/),
    });
    const bag = await create({
      parentId: box.body.code,
      kind: "bag",
      name: "Bag 1",
    });
    expect(bag.status, JSON.stringify(bag.body)).toBe(201);
    expect(bag.body).toMatchObject({
      kind: "bag",
      parentId: box.body.id,
      sort: 0,
    });
    const next = await create({
      parentId: box.body.id,
      kind: "bag",
      name: "Bag 2",
    });
    expect(next.body.sort).toBe(1);
    const given = await create({
      parentId: box.body.id,
      kind: "bag",
      name: "Bag 3",
      sort: 9,
    });
    expect(given.body.sort).toBe(9);
  });

  it("refuses a place in a bag and a storage box in a storage box, with the sentences", async () => {
    const box = await create({ kind: "storage_box", name: "Box 07" });
    const bag = await create({
      parentId: box.body.id,
      kind: "bag",
      name: "Bag 3",
    });
    const inBag = await create({
      parentId: bag.body.id,
      kind: "shelf",
      name: "Shelf A",
    });
    expect(inBag.status).toBe(400);
    expect(inBag.body.error.message).toBe(
      '"Bag 3" is a bag; it holds things, not other places',
    );
    const boxInBox = await create({
      parentId: box.body.code,
      kind: "storage_box",
      name: "Box 08",
    });
    expect(boxInBox.status).toBe(400);
    expect(boxInBox.body.error.message).toBe(
      '"Box 07" is a storage box; another storage box does not go inside it',
    );
    const organiserInBag = await api.call(boxes.POST, {
      method: "POST",
      path: "/locations/boxes",
      body: { parentId: bag.body.id, name: "Organiser", rows: 1, cols: 1 },
    });
    expect(organiserInBag.status).toBe(400);
    expect(organiserInBag.body.error.message).toBe(
      '"Bag 3" is a bag; it holds things, not other places',
    );
  });

  it("a move into a storage box answers the place with the last sort, and a move out takes sort 0", async () => {
    const box = await create({ kind: "storage_box", name: "Box 07" });
    await create({ parentId: box.body.id, kind: "bag", name: "Bag 1" });
    await create({ parentId: box.body.id, kind: "bag", name: "Bag 2" });
    const shelf = await create({ kind: "shelf", name: "Shelf A" });
    const stray = await create({
      parentId: shelf.body.id,
      kind: "bag",
      name: "Bag 9",
      sort: 4,
    });
    const moved = await post(move.POST, stray.body.id, {
      parentId: box.body.id,
    });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(moved.body).toMatchObject({ parentId: box.body.id, sort: 2 });
    const out = await post(move.POST, stray.body.code, {
      parentId: shelf.body.code,
    });
    expect(out.body).toMatchObject({ parentId: shelf.body.id, sort: 0 });
    const other = await create({ kind: "shelf", name: "Shelf B" });
    const refused = await post(move.POST, other.body.id, {
      parentId: stray.body.id,
    });
    expect(refused.status).toBe(400);
    expect(refused.body.error.message).toBe(
      '"Bag 9" is a bag; it holds things, not other places',
    );
  });
});

describe("POST /locations/boxes", () => {
  it("creates a box with one compartment per cell", async () => {
    const room = await makeRoom();
    const { box, compartments: cells } = await makeBox(room.id);
    expect(box).toMatchObject({ kind: "box", gridRows: 2, gridCols: 3 });
    expect(cells.map((c) => c.name)).toEqual([
      "A1",
      "B1",
      "C1",
      "A2",
      "B2",
      "C2",
    ]);
  });

  it("rejects a grid that is too big", async () => {
    const answer = await api.call(boxes.POST, {
      method: "POST",
      path: "/x",
      body: { name: "Huge", rows: 99, cols: 99 },
    });
    expect(answer.status).toBe(400);
  });
});

describe("GET /locations (tree)", () => {
  it("returns the tree with counts, hiding archived places unless asked", async () => {
    const room = await makeRoom();
    const { box } = await makeBox(room.id);
    const tree = await api.call(collection.GET, {
      path: "/locations",
      as: "read",
    });
    expect(tree.body.nextCursor).toBeNull();
    expect(tree.body.items).toHaveLength(1);
    expect(tree.body.items[0]).toMatchObject({
      name: "Garage",
      children: [expect.objectContaining({ id: box.id, gridRows: 2 })],
    });
    expect(tree.body.items[0].children[0].children).toHaveLength(6);

    expect((await post(archive.POST, box.id)).status).toBe(200);
    const hidden = await api.call(collection.GET, {
      path: "/locations",
      as: "read",
    });
    expect(hidden.body.items[0].children).toHaveLength(0);
    const shown = await api.call(collection.GET, {
      path: "/locations?includeArchived=true",
      as: "read",
    });
    expect(shown.body.items[0].children).toHaveLength(1);
  });
});

describe("GET /locations: notes", () => {
  it("carries each place's notes as typed, null when it has none", async () => {
    const room = await api.call(collection.POST, {
      method: "POST",
      path: "/locations",
      body: { kind: "room", name: "Garage", notes: "Back half\nsecond line" },
    });
    expect(room.status).toBe(201);
    await makeRoom("Office");
    const tree = await api.call(collection.GET, {
      path: "/locations",
      as: "read",
    });
    const notes = Object.fromEntries(
      tree.body.items.map((n: { name: string; notes: string | null }) => [
        n.name,
        n.notes,
      ]),
    );
    expect(notes).toEqual({ Garage: "Back half\nsecond line", Office: null });
  });
});

describe("GET /locations/{idOrCode}", () => {
  it("returns the path, the children and, for a box, the grid with items", async () => {
    const room = await makeRoom();
    const { box, compartments: cells } = await makeBox(room.id);
    await createItem(
      t.db,
      {
        kind: "part",
        name: "Screw",
        placement: { locationId: cells[1]?.id as string, quantity: 7 },
      },
      "user:test",
    );

    const answer = await api.call(one.GET, {
      path: "/x",
      params: { idOrCode: box.code },
      as: "read",
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      id: box.id,
      pathText: "Garage / Box 01",
      path: [{ name: "Garage" }, { name: "Box 01" }],
    });
    expect(answer.body.children).toHaveLength(6);
    expect(answer.body.grid).toMatchObject({ rows: 2, cols: 3 });
    expect(answer.body.grid.compartments).toHaveLength(6);
    expect(answer.body.grid.compartments[1]).toMatchObject({
      name: "B1",
      items: [{ name: "Screw", qty: 7 }],
    });

    const plain = await api.call(one.GET, {
      path: "/x",
      params: { idOrCode: room.id },
      as: "read",
    });
    expect(plain.body.grid).toBeNull();
    expect(plain.body.children).toHaveLength(1);
  });

  it("answers 404 for an unknown place", async () => {
    const answer = await api.call(one.GET, {
      path: "/x",
      params: { idOrCode: "ZZZZZZ" },
    });
    expect(answer.status).toBe(404);
  });
});

describe("PATCH and DELETE /locations/{idOrCode}", () => {
  it("renames a place and clears its notes", async () => {
    const room = await makeRoom();
    const answer = await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      params: { idOrCode: room.code },
      body: { name: "Workshop", notes: null, sort: 3 },
    });
    expect(answer.body).toMatchObject({
      name: "Workshop",
      notes: null,
      sort: 3,
    });
    expect(
      (
        await api.call(one.PATCH, {
          method: "PATCH",
          path: "/x",
          params: { idOrCode: room.id },
          body: { kind: "shelf" },
        })
      ).status,
    ).toBe(400);
  });

  it("deletes an empty place and refuses one that holds stock", async () => {
    const empty = await makeRoom("Empty");
    const gone = await api.call(one.DELETE, {
      method: "DELETE",
      path: "/x",
      params: { idOrCode: empty.id },
    });
    expect(gone.body).toEqual({ deleted: true, locationsRemoved: 1 });

    const used = await makeRoom("Used");
    await createItem(
      t.db,
      {
        kind: "part",
        name: "Screw",
        placement: { locationId: used.id, quantity: 1 },
      },
      "user:test",
    );
    const refused = await api.call(one.DELETE, {
      method: "DELETE",
      path: "/x",
      params: { idOrCode: used.id },
    });
    expect(refused.status).toBe(409);
    // Stock is on hand, so archiving would be refused too: do not suggest it.
    expect(refused.body.error.details).toMatchObject({
      archive: false,
      next: "move-stock",
      stockOnHand: true,
      locations: [used.id],
    });
    expect(refused.body.error.message).toBe(
      'Cannot delete "Used": it holds stock and has stock history. Move the stock out first, then archive it.',
    );

    // A place that only has something inside it that holds stock does not
    // count itself among the places inside it.
    const outer = await makeRoom("Outer");
    const inner = await api.call(collection.POST, {
      method: "POST",
      path: "/x",
      body: { kind: "shelf", name: "Inner", parentId: outer.id },
    });
    await createItem(
      t.db,
      {
        kind: "part",
        name: "Nut",
        placement: { locationId: inner.body.id, quantity: 2 },
      },
      "user:test",
    );
    const nested = await api.call(one.DELETE, {
      method: "DELETE",
      path: "/x",
      params: { idOrCode: outer.id },
    });
    expect(nested.body.error.message).toBe(
      'Cannot delete "Outer": 1 place in it holds stock and has stock history (Outer / Inner). Move the stock out first, then archive it.',
    );
    expect(nested.body.error.details.locations).toEqual([inner.body.id]);

    // Only a stock check blocks it: archive works, and the message says so.
    const checked = await makeRoom("Checked");
    await t.db
      .insert(stockChecks)
      .values({ scopeLocationId: checked.id, status: "abandoned" });
    const byCheck = await api.call(one.DELETE, {
      method: "DELETE",
      path: "/x",
      params: { idOrCode: checked.id },
    });
    expect(byCheck.status).toBe(409);
    expect(byCheck.body.error.message).toBe(
      'Cannot delete "Checked": it has a stock check. Archive it instead.',
    );
    expect(byCheck.body.error.details).toMatchObject({
      archive: true,
      next: "archive",
      stockOnHand: false,
    });
  });
});

describe("move, archive, unarchive", () => {
  it("moves a place under another, to the top level, and refuses a loop", async () => {
    const a = await makeRoom("A");
    const b = await api.call(collection.POST, {
      method: "POST",
      path: "/x",
      body: { kind: "shelf", name: "B", parentId: a.id },
    });
    const moved = await post(move.POST, b.body.id, { parentId: null });
    expect(moved.body.parentId).toBeNull();
    const back = await post(move.POST, b.body.code, { parentId: a.code });
    expect(back.body.parentId).toBe(a.id);
    const loop = await post(move.POST, a.id, { parentId: b.body.id });
    expect(loop.status).toBe(409);
    expect((await post(move.POST, a.id, {})).status).toBe(400);
  });

  it("archives and unarchives, refusing to archive a place with stock", async () => {
    const room = await makeRoom();
    const archived = await post(archive.POST, room.id);
    expect(archived.body.archivedAt).toEqual(expect.any(String));
    expect((await post(unarchive.POST, room.id)).body.archivedAt).toBeNull();

    await createItem(
      t.db,
      {
        kind: "part",
        name: "Screw",
        placement: { locationId: room.id, quantity: 2 },
      },
      "user:test",
    );
    expect((await post(archive.POST, room.id)).status).toBe(409);
  });
});

describe("box layout: merge, split, resize, compartments", () => {
  it("merges two cells, splits them again, resizes and adds a compartment", async () => {
    const { box } = await makeBox(null);
    const merged = await post(merge.POST, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    expect(merged.status).toBe(200);
    expect(merged.body).toMatchObject({ name: "A1-B1", colSpan: 2 });

    const parts = await post(split.POST, merged.body.id);
    expect(
      parts.body.compartments.map((c: { name: string }) => c.name),
    ).toEqual(["A1", "B1"]);

    const bigger = await post(resize.POST, box.id, { rows: 3, cols: 3 });
    expect(bigger.body.added).toHaveLength(3);
    expect(bigger.body.box).toMatchObject({ gridRows: 3 });
    // The REST answer is the box, what was added and what was removed: no more.
    expect(Object.keys(bigger.body).sort()).toEqual([
      "added",
      "box",
      "removed",
    ]);
    const smaller = await post(resize.POST, box.id, { rows: 2, cols: 3 });
    expect(smaller.body.removed).toHaveLength(3);

    await api.call(merge.POST, {
      method: "POST",
      path: "/x",
      params: { idOrCode: box.id },
      body: { rowIdx: 0, colIdx: 0, rowSpan: 2, colSpan: 1 },
    });
    const clash = await post(compartments.POST, box.id, {
      rowIdx: 0,
      colIdx: 0,
    });
    expect(clash.status).toBe(409);
  });

  it("refuses a merge that does not fit and a split of something that is not a compartment", async () => {
    const { box } = await makeBox(null);
    expect(
      (
        await post(merge.POST, box.id, {
          rowIdx: 0,
          colIdx: 2,
          rowSpan: 1,
          colSpan: 2,
        })
      ).status,
    ).toBe(400);
    expect((await post(split.POST, box.id)).status).toBe(400);
    expect(
      (await post(merge.POST, box.id, { rowIdx: 0, colIdx: 0, rowSpan: 1 }))
        .status,
    ).toBe(400);
  });
});

describe("GET /locations/{idOrCode}/contents", () => {
  it("lists a place's stock, and everything beneath it when recursive", async () => {
    const room = await makeRoom();
    const { box, compartments: cells } = await makeBox(room.id);
    await createItem(
      t.db,
      {
        kind: "part",
        name: "Screw",
        placement: { locationId: cells[0]?.id as string, quantity: 7 },
      },
      "user:test",
    );
    await createItem(
      t.db,
      {
        kind: "tool",
        name: "Saw",
        placement: { locationId: room.id, quantity: 1 },
      },
      "user:test",
    );

    const direct = await api.call(contents.GET, {
      path: "/x",
      params: { idOrCode: room.id },
      as: "read",
    });
    expect(direct.body.items.map((r: { name: string }) => r.name)).toEqual([
      "Saw",
    ]);
    const deep = await api.call(contents.GET, {
      path: "/x?recursive=true",
      params: { idOrCode: room.code },
      as: "read",
    });
    expect(deep.body.items.map((r: { name: string }) => r.name)).toEqual([
      "Saw",
      "Screw",
    ]);
    expect(deep.body.items[1]).toMatchObject({
      qty: 7,
      pathText: "Garage / Box 01 / A1",
    });
    expect(box.id).toBeTruthy();
    expect(
      (
        await api.call(contents.GET, {
          path: "/x?recursive=maybe",
          params: { idOrCode: room.id },
        })
      ).status,
    ).toBe(400);
  });
});

describe("GET /codes/{code}", () => {
  it("resolves an item code and a place code, however it is typed", async () => {
    const room = await makeRoom();
    const item = await createItem(
      t.db,
      {
        kind: "part",
        name: "Screw",
        placement: { locationId: room.id, quantity: 1 },
      },
      "user:test",
    );
    const place = await api.call(code.GET, {
      path: "/x",
      params: { code: room.code.toLowerCase() },
      as: "read",
    });
    expect(place.body).toMatchObject({
      type: "location",
      code: room.code,
      location: { id: room.id },
    });
    const thing = await api.call(code.GET, {
      path: "/x",
      params: { code: item.code as string },
      as: "read",
    });
    expect(thing.body).toMatchObject({
      type: "item",
      item: { id: item.id, name: "Screw" },
    });
  });

  it("answers 404 for a code nothing carries", async () => {
    const answer = await api.call(code.GET, {
      path: "/x",
      params: { code: "ZZZZZZ" },
      as: "read",
    });
    expect(answer.status).toBe(404);
    expect(answer.body.error.code).toBe("not_found");
  });
});

describe("a drawer with a Gridfinity grid", () => {
  async function makeGridDrawer(across = 9, deep = 6) {
    const drawer = await api.call(collection.POST, {
      method: "POST",
      path: "/locations",
      body: { kind: "drawer", name: "Drawer 2" },
    });
    const grid = await api.call(gridRoute.POST, {
      method: "POST",
      path: "/x",
      params: { idOrCode: drawer.body.id },
      body: { across, deep },
    });
    expect(grid.status, JSON.stringify(grid.body)).toBe(201);
    return drawer.body as { id: string; code: string };
  }
  const arrange = (idOrCode: string, changes: unknown[]) =>
    api.call(binsRoute.POST, {
      method: "POST",
      path: "/x",
      params: { idOrCode },
      body: { changes },
    });
  const patch = (idOrCode: string, body: unknown) =>
    api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      params: { idOrCode },
      body,
    });

  it("GET gives the grid in units and in cells, its bins and no compartments", async () => {
    const drawer = await makeGridDrawer();
    const added = await arrange(drawer.id, [
      {
        op: "add",
        rect: { col: 0, row: 0, across: 1, deep: 5 },
        heightUnits: 6,
      },
      { op: "add", rect: { col: 5, row: 2, across: 0.5, deep: 1 } },
    ]);
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    const answer = await api.call(one.GET, {
      path: "/x",
      params: { idOrCode: drawer.code },
      as: "read",
    });
    expect(answer.status).toBe(200);
    expect(answer.body.grid).toMatchObject({
      gridKind: "bins",
      cellsPerUnit: 2,
      rows: 12,
      cols: 18,
      across: 9,
      deep: 6,
      compartments: [],
      uncovered: [],
      newBinHeight: null,
    });
    expect(answer.body.grid.bins).toHaveLength(2);
    expect(answer.body.grid.bins[0]).toMatchObject({
      name: "Bin 1",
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
    expect(answer.body.grid.bins[1]).toMatchObject({
      place: "F3, left half",
      size: "0.5×1",
      heightUnits: null,
      colSpan: 1,
    });
    expect(answer.body).toMatchObject({ heightUnits: null, kind: "drawer" });
    // Every place carries heightUnits, a bin its own.
    const bin = answer.body.children.find(
      (c: { name: string }) => c.name === "Bin 1",
    );
    expect(bin).toMatchObject({ heightUnits: 6, rowIdx: 0 });
  });

  it("GET of the tree gives heightUnits and cellsPerUnit on every node", async () => {
    const drawer = await makeGridDrawer();
    await arrange(drawer.id, [
      {
        op: "add",
        rect: { col: 0, row: 0, across: 1, deep: 1 },
        heightUnits: 3,
      },
    ]);
    const tree = await api.call(collection.GET, {
      path: "/locations",
      as: "read",
    });
    const node = tree.body.items.find(
      (n: { id: string }) => n.id === drawer.id,
    );
    expect(node).toMatchObject({
      cellsPerUnit: 2,
      gridRows: 12,
      gridCols: 18,
      heightUnits: null,
    });
    expect(node.children[0]).toMatchObject({
      heightUnits: 3,
      cellsPerUnit: null,
      rowSpan: 2,
      colSpan: 2,
    });
  });

  it("PATCH heightUnits sets a box's height, clears it, and refuses a drawer and a bad number", async () => {
    const drawer = await makeGridDrawer();
    const added = await arrange(drawer.id, [
      { op: "add", rect: { col: 0, row: 0, across: 1, deep: 1 } },
    ]);
    const bin = added.body.bins[0] as { id: string; code: string };
    const set = await patch(bin.code, { heightUnits: 6 });
    expect(set.status).toBe(200);
    expect(set.body.heightUnits).toBe(6);
    const withName = await patch(bin.id, {
      heightUnits: 9,
      name: "Hex drivers",
    });
    expect(withName.body).toMatchObject({
      heightUnits: 9,
      name: "Hex drivers",
    });
    const cleared = await patch(bin.id, { heightUnits: null });
    expect(cleared.body.heightUnits).toBeNull();

    const onDrawer = await patch(drawer.id, { heightUnits: 6 });
    expect(onDrawer.status).toBe(400);
    expect(onDrawer.body.error.message).toBe("Only a bin has a height.");
    for (const bad of [0, 31, 6.5, "6"]) {
      const refused = await patch(bin.id, { heightUnits: bad });
      expect(refused.status, String(bad)).toBe(400);
    }
    const sentence = await patch(bin.id, { heightUnits: 6.5 });
    expect(JSON.stringify(sentence.body)).toContain(
      "A height is a whole number of units of 7 mm, 1 to 30.",
    );
    // A refused name leaves the height alone: both are written together or not at all.
    await patch(bin.id, { heightUnits: 4 });
    const clash = await patch(bin.id, { heightUnits: 7, name: "" });
    expect(clash.status).toBe(400);
    expect((await patch(bin.id, {})).body.heightUnits).toBe(4);
  });

  it("POST /resize on a bin grid answers 400 and points to the grid route", async () => {
    const drawer = await makeGridDrawer();
    const answer = await post(resize.POST, drawer.id, { rows: 4, cols: 4 });
    expect(answer.status).toBe(400);
    expect(answer.body.error.message).toBe(
      "Drawer 2 is a bin grid; resize it with POST /locations/{place}/grid/resize.",
    );
    const grid = await api.call(one.GET, {
      path: "/x",
      params: { idOrCode: drawer.id },
      as: "read",
    });
    expect(grid.body.grid).toMatchObject({ rows: 12, cols: 18 });
  });

  it("an organiser box's GET answer is the one it always was", async () => {
    const { box } = await makeBox(null);
    const answer = await api.call(one.GET, {
      path: "/x",
      params: { idOrCode: box.id },
      as: "read",
    });
    expect(answer.body.grid).toMatchObject({ rows: 2, cols: 3 });
    expect(answer.body.grid).not.toHaveProperty("gridKind");
    expect(answer.body.grid).not.toHaveProperty("cellsPerUnit");
    expect(answer.body.grid.compartments).toHaveLength(6);
  });
});
