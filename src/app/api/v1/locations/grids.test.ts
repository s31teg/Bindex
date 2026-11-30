import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { locations } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { createApiFixtures } from "@/server/http/test-harness";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser } from "../../../../../test/helpers/factories";
import * as settings from "../settings/route";
import * as binsRoute from "./[idOrCode]/bins/route";
import * as resizeRoute from "./[idOrCode]/grid/resize/route";
import * as gridRoute from "./[idOrCode]/grid/route";
import * as one from "./[idOrCode]/route";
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
const send = (
  handler: Call,
  method: string,
  idOrCode: string,
  body?: unknown,
  as?: "read" | "write",
) =>
  api.call(handler, {
    method,
    path: "/x",
    params: { idOrCode },
    body,
    as,
  });

async function makeDrawer(name = "Drawer 2") {
  const answer = await api.call(collection.POST, {
    method: "POST",
    path: "/locations",
    body: { kind: "drawer", name },
  });
  expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  return answer.body as { id: string; code: string };
}

async function makeGridDrawer(across = 9, deep = 6) {
  const drawer = await makeDrawer();
  const answer = await send(gridRoute.POST, "POST", drawer.id, {
    across,
    deep,
  });
  expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  return drawer;
}

const arrange = (idOrCode: string, changes: unknown[]) =>
  send(binsRoute.POST, "POST", idOrCode, { changes });

async function organiser() {
  const answer = await api.call(boxes.POST, {
    method: "POST",
    path: "/locations/boxes",
    body: { parentId: null, name: "Box 01", rows: 4, cols: 6 },
  });
  expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  return answer.body.box as { id: string; code: string };
}

const ORGANISER =
  "Box 01 is an organiser box; change its compartments with Merge or split.";

describe("POST and DELETE /locations/{place}/grid", () => {
  it("takes units in and stores cells, answering both and the undo", async () => {
    const drawer = await makeDrawer();
    const answer = await send(gridRoute.POST, "POST", drawer.code, {
      across: 9,
      deep: 6,
    });
    expect(answer.status).toBe(201);
    expect(answer.body).toMatchObject({
      id: drawer.id,
      rows: 12,
      cols: 18,
      across: 9,
      deep: 6,
      cellsPerUnit: 2,
      arrived: [],
      undo: { removeGrid: true },
    });
    const [row] = await t.db.select().from(locations);
    expect([row?.gridRows, row?.gridCols]).toEqual([12, 18]);
  });

  it("takes half units: 9.5 across is 19 cells", async () => {
    const drawer = await makeDrawer();
    const answer = await send(gridRoute.POST, "POST", drawer.id, {
      across: 9.5,
      deep: 6.5,
    });
    expect(answer.status).toBe(201);
    expect(answer.body).toMatchObject({
      rows: 13,
      cols: 19,
      across: 9.5,
      deep: 6.5,
    });
  });

  it("applies the arrival rule to the boxes already in the drawer", async () => {
    const drawer = await makeDrawer();
    const box = await api.call(collection.POST, {
      method: "POST",
      path: "/locations",
      body: { kind: "box", name: "Loose", parentId: drawer.id },
    });
    const answer = await send(gridRoute.POST, "POST", drawer.id, {
      across: 3,
      deep: 3,
    });
    expect(answer.body.arrived).toEqual([box.body.id]);
    const got = await api.call(one.GET, {
      path: "/x",
      params: { idOrCode: drawer.id },
      as: "read",
    });
    expect(got.body.grid.offGrid[0]).toMatchObject({
      size: "1×1",
      rowSpan: 2,
      colSpan: 2,
    });
  });

  it("refuses a quarter with the sentence, and the limits", async () => {
    const drawer = await makeDrawer();
    const quarter = await send(gridRoute.POST, "POST", drawer.id, {
      across: 9.25,
      deep: 6,
    });
    expect(quarter.status).toBe(400);
    expect(quarter.body.error.message).toBe(
      "Positions and sizes are in units of 42 mm, in steps of 0.5.",
    );
    for (const body of [
      { across: 25, deep: 6 },
      { across: 9, deep: 13 },
      { across: 0, deep: 6 },
      { across: 0.5, deep: 6 },
    ]) {
      expect((await send(gridRoute.POST, "POST", drawer.id, body)).status).toBe(
        400,
      );
    }
    const [row] = await t.db.select().from(locations);
    expect(row?.gridRows).toBeNull();
  });

  it("refuses an organiser box, a place with a grid already, and a misspelt field", async () => {
    const box = await organiser();
    const refused = await send(gridRoute.POST, "POST", box.id, {
      across: 3,
      deep: 3,
    });
    expect(refused.status).toBe(400);
    expect(refused.body.error.message).toBe(ORGANISER);
    const removed = await send(gridRoute.DELETE, "DELETE", box.id);
    expect(removed.status).toBe(400);
    expect(removed.body.error.message).toBe(ORGANISER);

    const drawer = await makeGridDrawer();
    expect(
      (await send(gridRoute.POST, "POST", drawer.id, { across: 3, deep: 3 }))
        .status,
    ).toBe(409);
    for (const body of [
      { across: 3, deep: 3, extra: 1 },
      { acros: 3, deep: 3 },
      { across: 3 },
      { across: "3", deep: 3 },
    ]) {
      const other = await makeDrawer(`Drawer ${JSON.stringify(body).length}`);
      expect((await send(gridRoute.POST, "POST", other.id, body)).status).toBe(
        400,
      );
    }
  });

  it("DELETE takes the grid off while no bin is on it, with the undo", async () => {
    const drawer = await makeGridDrawer();
    await arrange(drawer.id, [
      { op: "add", rect: { col: 0, row: 0, across: 1, deep: 1 } },
    ]);
    const refused = await send(gridRoute.DELETE, "DELETE", drawer.id);
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toBe(
      "Lift the bins off the grid first: 1 bin sits on it.",
    );
    const got = await api.call(one.GET, {
      path: "/x",
      params: { idOrCode: drawer.id },
      as: "read",
    });
    await arrange(drawer.id, [
      { op: "liftOut", binId: got.body.grid.bins[0].id },
    ]);
    const removed = await send(gridRoute.DELETE, "DELETE", drawer.id);
    expect(removed.status).toBe(200);
    expect(removed.body).toMatchObject({
      rows: null,
      across: null,
      undo: { addGrid: { across: 9, deep: 6 } },
    });
  });

  it("needs a write token", async () => {
    const drawer = await makeDrawer();
    expect(
      (
        await send(
          gridRoute.POST,
          "POST",
          drawer.id,
          { across: 3, deep: 3 },
          "read",
        )
      ).status,
    ).toBe(403);
  });
});

describe("POST /locations/{place}/grid/resize", () => {
  it("takes units and a side, and answers the undo in units", async () => {
    const drawer = await makeGridDrawer();
    await arrange(drawer.id, [
      { op: "add", rect: { col: 0, row: 0, across: 1, deep: 5 } },
    ]);
    const grown = await send(resizeRoute.POST, "POST", drawer.id, {
      across: 10,
      deep: 6,
      at: { cols: "left" },
    });
    expect(grown.status, JSON.stringify(grown.body)).toBe(200);
    expect(grown.body).toMatchObject({
      rows: 12,
      cols: 20,
      across: 10,
      undo: {
        resizeGrid: { across: 9, deep: 6, at: { cols: "left", rows: "front" } },
      },
    });
    const got = await api.call(one.GET, {
      path: "/x",
      params: { idOrCode: drawer.id },
      as: "read",
    });
    // The bin shifted a whole unit right, keeping its name.
    expect(got.body.grid.bins[0]).toMatchObject({
      name: "Bin 1",
      col: 1,
      place: "B1-B5",
    });
    const back = await send(resizeRoute.POST, "POST", drawer.id, {
      ...grown.body.undo.resizeGrid,
    });
    expect(back.status).toBe(200);
    expect(back.body).toMatchObject({ cols: 18 });
  });

  it("refuses half a unit at the left or the back with the sentences", async () => {
    const drawer = await makeGridDrawer();
    const left = await send(resizeRoute.POST, "POST", drawer.id, {
      across: 9.5,
      deep: 6,
      at: { cols: "left" },
    });
    expect(left.status).toBe(400);
    expect(left.body.error.message).toBe(
      "A half unit can be added or removed only at the right or the front. Choose Right, or add a whole unit at the left.",
    );
    const back = await send(resizeRoute.POST, "POST", drawer.id, {
      across: 9,
      deep: 6.5,
      at: { rows: "back" },
    });
    expect(back.status).toBe(400);
    expect(back.body.error.message).toBe(
      "A half unit can be added or removed only at the right or the front. Choose Front, or add a whole unit at the back.",
    );
    // At the right it is allowed.
    const right = await send(resizeRoute.POST, "POST", drawer.id, {
      across: 9.5,
      deep: 6,
    });
    expect(right.status).toBe(200);
    expect(right.body).toMatchObject({ cols: 19, across: 9.5 });
  });

  it("refuses an organiser box, a quarter, a bad side and a misspelt field", async () => {
    const box = await organiser();
    const refused = await send(resizeRoute.POST, "POST", box.id, {
      across: 3,
      deep: 3,
    });
    expect(refused.status).toBe(400);
    expect(refused.body.error.message).toBe(ORGANISER);
    const drawer = await makeGridDrawer();
    expect(
      (
        await send(resizeRoute.POST, "POST", drawer.id, {
          across: 9.75,
          deep: 6,
        })
      ).body.error.message,
    ).toBe("Positions and sizes are in units of 42 mm, in steps of 0.5.");
    expect(
      (
        await send(resizeRoute.POST, "POST", drawer.id, {
          across: 9,
          deep: 6,
          at: { cols: "middle" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send(resizeRoute.POST, "POST", drawer.id, {
          across: 9,
          deep: 6,
          at: { cols: "left", sides: 1 },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send(resizeRoute.POST, "POST", drawer.id, {
          across: 9,
          deep: 6,
          rows: 1,
        })
      ).status,
    ).toBe(400);
  });

  it("refuses to shrink under a bin, with the sentence", async () => {
    const drawer = await makeGridDrawer();
    await arrange(drawer.id, [
      { op: "add", rect: { col: 8, row: 0, across: 1, deep: 1 } },
    ]);
    const refused = await send(resizeRoute.POST, "POST", drawer.id, {
      across: 8,
      deep: 6,
    });
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toBe(
      "Cannot shrink to 8 × 6: Bin 1 sits in column I. Move or lift it out first.",
    );
  });
});

describe("POST /locations/{place}/bins", () => {
  it("takes units in, stores cells, and answers bins, notes and an undo in units", async () => {
    const drawer = await makeGridDrawer();
    const answer = await arrange(drawer.code, [
      {
        op: "add",
        rect: { col: 0, row: 0, across: 1, deep: 5 },
        heightUnits: 6,
      },
      {
        op: "add",
        rect: { col: 5, row: 2, across: 0.5, deep: 1 },
        heightUnits: 3,
      },
    ]);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect(answer.body.gridId).toBe(drawer.id);
    expect(answer.body.notes).toEqual([]);
    expect(answer.body.bins).toHaveLength(2);
    expect(answer.body.bins[0]).toMatchObject({
      name: "Bin 1",
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 10,
      colSpan: 2,
      across: 1,
      deep: 5,
      place: "A1-A5",
      heightUnits: 6,
    });
    expect(answer.body.bins[1]).toMatchObject({
      colIdx: 10,
      colSpan: 1,
      across: 0.5,
      place: "F3, left half",
    });
    expect(answer.body.undo).toEqual([
      { op: "delete", binId: answer.body.bins[1].id },
      { op: "delete", binId: answer.body.bins[0].id },
    ]);
    // The raw rows are cells.
    const rows = await t.db.select().from(locations);
    const bin = rows.find((r) => r.name === "Bin 1");
    expect([bin?.rowIdx, bin?.colIdx, bin?.rowSpan, bin?.colSpan]).toEqual([
      0, 0, 10, 2,
    ]);
  });

  it("the undo can be sent back as the changes, and gives back the start", async () => {
    const drawer = await makeGridDrawer();
    const added = await arrange(drawer.id, [
      { op: "add", rect: { col: 0, row: 0, across: 2, deep: 2 } },
    ]);
    const bin = added.body.bins[0];
    const moved = await arrange(drawer.id, [
      {
        op: "place",
        binId: bin.id,
        rect: { col: 3, row: 3, across: 2, deep: 2 },
      },
      { op: "setHeight", binId: bin.id, heightUnits: 9 },
    ]);
    expect(moved.body.bins[0]).toMatchObject({
      place: "D4-E5",
      heightUnits: 9,
    });
    expect(moved.body.undo).toEqual([
      { op: "setHeight", binId: bin.id, heightUnits: null },
      {
        op: "place",
        binId: bin.id,
        rect: { col: 0, row: 0, across: 2, deep: 2 },
      },
    ]);
    const undone = await arrange(drawer.id, moved.body.undo);
    expect(undone.body.bins[0]).toMatchObject({
      place: "A1-B2",
      heightUnits: null,
    });
  });

  it("refuses 0.25 with the sentence, in a position and a size", async () => {
    const drawer = await makeGridDrawer();
    for (const rect of [
      { col: 0.25, row: 0, across: 1, deep: 1 },
      { col: 0, row: 0, across: 1, deep: 0.75 },
    ]) {
      const answer = await arrange(drawer.id, [{ op: "add", rect }]);
      expect(answer.status).toBe(400);
      expect(answer.body.error.message).toBe(
        "Positions and sizes are in units of 42 mm, in steps of 0.5.",
      );
    }
    expect((await t.db.select().from(locations)).length).toBe(1);
  });

  it("refuses a negative position and a size of 0 in units, not in cells", async () => {
    const drawer = await makeGridDrawer();
    for (const [rect, message] of [
      [
        { col: -1, row: 0, across: 1, deep: 1 },
        "A position is 0 units or more, in units of 42 mm.",
      ],
      [
        { col: 0, row: -0.5, across: 1, deep: 1 },
        "A position is 0 units or more, in units of 42 mm.",
      ],
      [
        { col: 0, row: 0, across: 0, deep: 1 },
        "A size is more than 0 units, in units of 42 mm.",
      ],
      [
        { col: 0, row: 0, across: 1, deep: -1 },
        "A size is more than 0 units, in units of 42 mm.",
      ],
    ] as const) {
      const answer = await arrange(drawer.id, [{ op: "add", rect }]);
      expect(answer.status).toBe(400);
      expect(JSON.stringify(answer.body)).toContain(message);
      expect(JSON.stringify(answer.body)).not.toContain("cells");
    }
    expect((await t.db.select().from(locations)).length).toBe(1);
  });

  it("refuses a height of 6.5, 0 and 31 with the sentence", async () => {
    const drawer = await makeGridDrawer();
    for (const height of [6.5, 0, 31]) {
      const answer = await arrange(drawer.id, [
        {
          op: "add",
          rect: { col: 0, row: 0, across: 1, deep: 1 },
          heightUnits: height,
        },
      ]);
      expect(answer.status).toBe(400);
      expect(JSON.stringify(answer.body)).toContain(
        "A height is a whole number of units of 7 mm, 1 to 30.",
      );
    }
  });

  it("refuses an organiser box with 400 and the sentence, and a place without a grid", async () => {
    const box = await organiser();
    const refused = await arrange(box.id, [
      { op: "add", rect: { col: 0, row: 0, across: 1, deep: 1 } },
    ]);
    expect(refused.status).toBe(400);
    expect(refused.body.error.message).toBe(ORGANISER);
    const plain = await makeDrawer("Drawer 3");
    const none = await arrange(plain.id, [
      { op: "add", rect: { col: 0, row: 0, across: 1, deep: 1 } },
    ]);
    expect(none.status).toBe(400);
    expect(none.body.error.message).toBe(
      "Drawer 3 has no grid. Add a grid first.",
    );
  });

  it("is strict: a misspelt field, an unknown op, a change missing what it needs", async () => {
    const drawer = await makeGridDrawer();
    const rect = { col: 0, row: 0, across: 1, deep: 1 };
    for (const body of [
      { changes: [{ op: "add", rect, heigth: 6 }] },
      { changes: [{ op: "add", rect: { ...rect, wide: 1 } }] },
      { changes: [{ op: "shuffle", rect }] },
      { changes: [{ op: "add" }] },
      { changes: [{ op: "place", rect }] },
      { changes: [{ op: "place", binId: "x" }] },
      { changes: [{ op: "remove" }] },
      { changes: [{ op: "setHeight", binId: "x" }] },
      { changes: [{ op: "moveTo", binId: "x" }] },
      { changes: [{ op: "add", rect, binId: "x" }] },
      { changes: [{ op: "place", binId: "x", rect, name: "Bin" }] },
      { changes: [{ op: "liftOut", binId: "x", rect }] },
      { changes: [{ op: "add", rect }], extra: true },
      { chnages: [] },
    ]) {
      const answer = await send(binsRoute.POST, "POST", drawer.id, body);
      expect(answer.status, JSON.stringify(body)).toBe(400);
    }
    expect((await t.db.select().from(locations)).length).toBe(1);
  });

  it("answers a refusal as the service words it: a bin in the way is a 409", async () => {
    const drawer = await makeGridDrawer();
    await arrange(drawer.id, [
      { op: "add", rect: { col: 0, row: 0, across: 2, deep: 2 } },
    ]);
    const answer = await arrange(drawer.id, [
      { op: "add", rect: { col: 1, row: 1, across: 1, deep: 1 } },
    ]);
    expect(answer.status).toBe(409);
    expect(answer.body.error.message).toBe(
      "Bin 2 does not fit at B2: Bin 1 is in the way.",
    );
    const outside = await arrange(drawer.id, [
      { op: "add", rect: { col: 0, row: 0, across: 1, deep: 7 } },
    ]);
    expect(outside.status).toBe(400);
    expect(outside.body.error.message).toBe(
      "A1-A7 does not fit: the grid is 6 units front to back.",
    );
  });

  it("moves a bin with moveTo to another place and back", async () => {
    const drawer = await makeGridDrawer();
    const shelf = await api.call(collection.POST, {
      method: "POST",
      path: "/locations",
      body: { kind: "shelf", name: "Shelf A" },
    });
    const added = await arrange(drawer.id, [
      { op: "add", rect: { col: 1, row: 1, across: 2, deep: 1 } },
    ]);
    const bin = added.body.bins[0];
    const moved = await arrange(drawer.id, [
      { op: "moveTo", binId: bin.id, parentId: shelf.body.id },
    ]);
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(moved.body.bins[0]).toMatchObject({
      parentId: shelf.body.id,
      place: null,
    });
    expect(moved.body.undo).toEqual([
      {
        op: "moveTo",
        binId: bin.id,
        parentId: drawer.id,
        rect: { col: 1, row: 1, across: 2, deep: 1 },
      },
    ]);
    const back = await arrange(drawer.id, moved.body.undo);
    expect(back.body.bins[0]).toMatchObject({
      parentId: drawer.id,
      place: "B2-C2",
    });
  });

  it("undoes a moveTo that changed the bin's footprint with a size, and takes a size for a move with no rect", async () => {
    const drawer = await makeGridDrawer();
    const shelf = await api.call(collection.POST, {
      method: "POST",
      path: "/locations",
      body: { kind: "shelf", name: "Shelf A" },
    });
    // A box on a plain shelf has the footprint of one cell (half a unit square).
    const loose = await api.call(collection.POST, {
      method: "POST",
      path: "/locations",
      body: { kind: "box", name: "Loose", parentId: shelf.body.id },
    });
    const spansOf = async () => {
      const [row] = await t.db
        .select({ rows: locations.rowSpan, cols: locations.colSpan })
        .from(locations)
        .where(eq(locations.id, loose.body.id));
      return row;
    };
    expect(await spansOf()).toEqual({ rows: 1, cols: 1 });

    // The arrival rule makes it one unit; the undo names the half unit it was.
    const arrived = await arrange(drawer.id, [
      { op: "moveTo", binId: loose.body.id, parentId: drawer.id },
    ]);
    expect(arrived.status, JSON.stringify(arrived.body)).toBe(200);
    expect(await spansOf()).toEqual({ rows: 2, cols: 2 });
    expect(arrived.body.undo).toEqual([
      {
        op: "moveTo",
        binId: loose.body.id,
        parentId: shelf.body.id,
        size: { across: 0.5, deep: 0.5 },
      },
    ]);
    const back = await arrange(drawer.id, arrived.body.undo);
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(await spansOf()).toEqual({ rows: 1, cols: 1 });
    expect(back.body.bins[0]).toMatchObject({
      parentId: shelf.body.id,
      across: 0.5,
      deep: 0.5,
    });

    // A rect of another size: the undo is the same.
    const placed = await arrange(drawer.id, [
      {
        op: "moveTo",
        binId: loose.body.id,
        parentId: drawer.id,
        rect: { col: 3, row: 2, across: 1.5, deep: 2 },
      },
    ]);
    expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    expect(await spansOf()).toEqual({ rows: 4, cols: 3 });
    expect(placed.body.undo).toEqual([
      {
        op: "moveTo",
        binId: loose.body.id,
        parentId: shelf.body.id,
        size: { across: 0.5, deep: 0.5 },
      },
    ]);
    await arrange(drawer.id, placed.body.undo);
    expect(await spansOf()).toEqual({ rows: 1, cols: 1 });

    // A size for a move with no rect; a rect and a size together are refused.
    const sized = await arrange(drawer.id, [
      {
        op: "moveTo",
        binId: loose.body.id,
        parentId: drawer.id,
        size: { across: 1, deep: 2 },
      },
    ]);
    expect(sized.status, JSON.stringify(sized.body)).toBe(200);
    expect(await spansOf()).toEqual({ rows: 4, cols: 2 });
    for (const body of [
      {
        op: "moveTo",
        binId: loose.body.id,
        parentId: drawer.id,
        rect: { col: 0, row: 0, across: 1, deep: 1 },
        size: { across: 1, deep: 1 },
      },
      {
        op: "place",
        binId: loose.body.id,
        rect: { col: 0, row: 0, across: 1, deep: 1 },
        size: { across: 1, deep: 1 },
      },
    ]) {
      expect((await arrange(drawer.id, [body])).status).toBe(400);
    }
  });

  it("needs a write token", async () => {
    const drawer = await makeGridDrawer();
    expect(
      (await send(binsRoute.POST, "POST", drawer.id, { changes: [] }, "read"))
        .status,
    ).toBe(403);
  });
});

// --- Sign-in off: the routes of a bin grid answer as their neighbours for places do -----------------------

describe("the routes of a bin grid while sign-in is off", () => {
  async function turnOff() {
    const { appSettings } = await import("@/server/db/schema");
    const [owner] = await t.db
      .select()
      .from((await import("@/server/db/schema")).users);
    await t.db.insert(appSettings).values({
      key: "signInOff",
      value: {
        mode: "network",
        since: "2026-11-29T10:00:00.000Z",
        ownerId: owner?.id,
        addresses: ["bindex.example.com"],
      },
    });
  }

  it("serve a browser session, a write token and nothing else, as POST /locations and /resize do", async () => {
    const drawer = await makeDrawer();
    await turnOff();
    // Sign-in is off for this database: an admin route refuses a browser session.
    const admin = await api.call(settings.GET, {
      method: "GET",
      path: "/settings",
      as: "session",
    });
    expect(admin.status).toBe(403);
    expect(admin.body.error.details).toEqual({ signInOff: true });
    const asSession = (
      handler: Call,
      method: string,
      body: unknown,
      path = drawer.id,
    ) =>
      api.call(handler, {
        method,
        path: "/x",
        params: { idOrCode: path },
        body,
        as: "session",
      });
    // The neighbour: a place's own route.
    const neighbour = await api.call(collection.POST, {
      method: "POST",
      path: "/locations",
      body: { kind: "shelf", name: "Shelf A" },
      as: "session",
    });
    expect(neighbour.status).toBe(201);

    const grid = await asSession(gridRoute.POST, "POST", {
      across: 9,
      deep: 6,
    });
    expect(grid.status, JSON.stringify(grid.body)).toBe(201);
    const bins = await asSession(binsRoute.POST, "POST", {
      changes: [{ op: "add", rect: { col: 0, row: 0, across: 1, deep: 1 } }],
    });
    expect(bins.status, JSON.stringify(bins.body)).toBe(200);
    const resized = await asSession(resizeRoute.POST, "POST", {
      across: 10,
      deep: 6,
    });
    expect(resized.status, JSON.stringify(resized.body)).toBe(200);
    await asSession(binsRoute.POST, "POST", {
      changes: [{ op: "liftOut", binId: bins.body.bins[0].id }],
    });
    const removed = await asSession(gridRoute.DELETE, "DELETE", undefined);
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);

    // A write token serves them, a read token and no credentials do not.
    const token = await send(gridRoute.POST, "POST", drawer.id, {
      across: 4,
      deep: 3,
    });
    expect(token.status).toBe(201);
    for (const handler of [gridRoute.POST, resizeRoute.POST, binsRoute.POST]) {
      const read = await send(handler, "POST", drawer.id, {}, "read");
      expect(read.status).toBe(403);
      const none = await api.call(handler, {
        method: "POST",
        path: "/x",
        params: { idOrCode: drawer.id },
        body: {},
        as: "none",
      });
      expect(none.status).toBe(401);
    }
  });
});
