import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { stock } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { createApiFixtures } from "@/server/http/test-harness";
import { createItem } from "@/server/services/items";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser } from "../../../../../test/helpers/factories";
import * as merge from "./[idOrCode]/merge/route";
import * as one from "./[idOrCode]/route";
import * as split from "./[idOrCode]/split/route";
import * as boxes from "./boxes/route";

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
const post = (handler: Call, idOrCode: string, body?: unknown) =>
  api.call(handler, { method: "POST", path: "/x", params: { idOrCode }, body });

async function makeBox(rows = 2, cols = 3) {
  const answer = await api.call(boxes.POST, {
    method: "POST",
    path: "/locations/boxes",
    body: { parentId: null, name: "Box 01", rows, cols },
  });
  expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  return answer.body as {
    box: { id: string; code: string };
    compartments: { id: string; name: string; code: string }[];
  };
}

async function part(name: string, locationId: string, quantity: number) {
  return createItem(
    t.db,
    { kind: "part", name, placement: { locationId, quantity } },
    "user:test",
  );
}

describe("POST /locations/{box}/merge", () => {
  it("answers with the merged compartment, the cells it hid and the undo that puts every part back", async () => {
    const { box, compartments: cells } = await makeBox();
    const [a1, b1] = cells;
    const first = await part("Heat-set insert", a1?.id as string, 20);
    const second = await part("Washer", b1?.id as string, 132);
    const merged = await post(merge.POST, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    expect(merged.status).toBe(200);
    // The compartment's own fields stay where they were; `hidden` and `undo` are new.
    expect(merged.body).toMatchObject({
      id: a1?.id,
      name: "A1-B1",
      code: a1?.code,
      colSpan: 2,
      hidden: [{ id: b1?.id, code: b1?.code, name: "B1" }],
      undo: { split: { compartmentId: a1?.id } },
    });
    const placements = merged.body.undo.split.placements;
    expect(placements).toHaveLength(2);
    expect(placements).toEqual(
      expect.arrayContaining([
        { itemId: first.id, cellId: a1?.id, qty: 20 },
        { itemId: second.id, cellId: b1?.id, qty: 132 },
      ]),
    );
  });

  it("refuses a misspelt field and a merge over an open stock check", async () => {
    const { box } = await makeBox();
    expect(
      (
        await post(merge.POST, box.id, {
          rowIdx: 0,
          colIdx: 0,
          rowSpan: 1,
          colSpan: 2,
          undo: true,
        })
      ).status,
    ).toBe(400);
  });
});

describe("POST /locations/{compartment}/split", () => {
  async function mergedWithParts() {
    const { box, compartments: cells } = await makeBox();
    const [a1, b1] = cells;
    const first = await part("Heat-set insert", a1?.id as string, 20);
    const second = await part("Washer", b1?.id as string, 132);
    const merged = await post(merge.POST, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    return { box, a1, b1, first, second, merged: merged.body };
  }

  it("splits with the undo of the merge: everything goes back, and the answer says what moved and how to merge again", async () => {
    const { a1, b1, first, second, merged } = await mergedWithParts();
    const undone = await post(split.POST, merged.id, {
      placements: merged.undo.split.placements,
    });
    expect(undone.status).toBe(200);
    expect(
      undone.body.compartments.map((c: { name: string }) => c.name),
    ).toEqual(["A1", "B1"]);
    expect(undone.body.restored).toEqual([
      { id: b1?.id, code: b1?.code, name: "B1" },
    ]);
    expect(undone.body.created).toEqual([]);
    expect(undone.body.moved).toEqual([
      { itemId: second.id, cellId: b1?.id, qty: 132 },
    ]);
    expect(undone.body.undo).toEqual({
      merge: { rowIdx: 0, colIdx: 0, rowSpan: 1, colSpan: 2 },
    });
    const rows = await t.db.select().from(stock);
    expect(rows.map((r) => [r.itemId, r.locationId, r.qty]).sort()).toEqual(
      [
        [first.id, a1?.id, 20],
        [second.id, b1?.id, 132],
      ].sort(),
    );
  });

  it("splits without placements by the suggestion, and the merge it answers with takes it back", async () => {
    const { box, merged, first, second } = await mergedWithParts();
    const done = await post(split.POST, merged.id);
    expect(done.status).toBe(200);
    expect(done.body.moved).toHaveLength(1);
    const again = await post(merge.POST, box.id, done.body.undo.merge);
    expect(again.status).toBe(200);
    expect(again.body.name).toBe("A1-B1");
    const rows = await t.db
      .select()
      .from(stock)
      .where(eq(stock.locationId, merged.id));
    expect(rows.map((r) => [r.itemId, r.qty]).sort()).toEqual(
      [
        [first.id, 20],
        [second.id, 132],
      ].sort(),
    );
  });

  it("answers 400 for placements that do not add up, and changes nothing", async () => {
    const { merged, first, second, a1, b1 } = await mergedWithParts();
    const bad = await post(split.POST, merged.id, {
      placements: [
        { itemId: first.id, cellId: a1?.id, qty: 19 },
        { itemId: second.id, cellId: b1?.id, qty: 132 },
      ],
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details).toMatchObject({
      reason: "placements",
      itemId: first.id,
    });
    const still = await api.call(one.GET, {
      path: "/x",
      params: { idOrCode: merged.id },
      as: "read",
    });
    expect(still.body).toMatchObject({ name: "A1-B1", colSpan: 2 });
  });

  it("refuses a misspelt placement field and a placement without a quantity", async () => {
    const { merged, first, a1 } = await mergedWithParts();
    expect(
      (
        await post(split.POST, merged.id, {
          placements: [{ itemId: first.id, cellId: a1?.id, qty: 20, extra: 1 }],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post(split.POST, merged.id, {
          placements: [{ itemId: first.id, cellId: a1?.id }],
        })
      ).status,
    ).toBe(400);
  });

  it("a hidden cell's page says which compartment covers it, and lists it as archived on request", async () => {
    const { box, b1, merged } = await mergedWithParts();
    const hidden = await api.call(one.GET, {
      path: "/x",
      params: { idOrCode: b1?.code as string },
      as: "read",
    });
    expect(hidden.status).toBe(200);
    expect(hidden.body).toMatchObject({
      name: "B1",
      mergedInto: { id: merged.id, code: merged.code, name: "A1-B1" },
    });
    const plain = await api.call(one.GET, {
      path: "/x",
      params: { idOrCode: box.code },
      as: "read",
    });
    expect(plain.body.children.map((c: { name: string }) => c.name)).toEqual([
      "A1-B1",
      "C1",
      "A2",
      "B2",
      "C2",
    ]);
    expect(
      plain.body.grid.compartments.map((c: { name: string }) => c.name),
    ).toEqual(["A1-B1", "C1", "A2", "B2", "C2"]);
    const all = await api.call(one.GET, {
      path: "/x?includeArchived=true",
      params: { idOrCode: box.code },
      as: "read",
    });
    const archived = all.body.children.filter(
      (c: { archivedAt: string | null }) => c.archivedAt,
    );
    expect(archived.map((c: { name: string }) => c.name)).toEqual(["B1"]);
  });
});
