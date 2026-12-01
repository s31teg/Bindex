import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/server/db/types";
import { createApiFixtures } from "@/server/http/test-harness";
import { createItem } from "@/server/services/items";
import { createLocation } from "@/server/services/locations";
import { setDefaultMinQty } from "@/server/services/minimum";
import { clearSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser } from "../../../../../test/helpers/factories";
import * as availability from "../availability/route";
import * as adjust from "./adjust/route";
import * as assign from "./assign/route";
import * as low from "./low/route";
import * as move from "./move/route";
import * as undo from "./movements/[id]/undo/route";
import * as reorder from "./reorder/route";
import * as set from "./set/route";
import * as unassign from "./unassign/route";

vi.mock("next/server", () => ({ connection: async () => {} }));
const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

const t = setupTestDb();
let api: Awaited<ReturnType<typeof createApiFixtures>>;
let shelf: { id: string; code: string | null };
let drawer: { id: string; code: string | null };
let item: { id: string; code: string | null };

beforeEach(async () => {
  await resetData(t.db);
  holder.db = t.db as Database;
  api = await createApiFixtures(t.db, (await makeUser(t.db)).id);
  shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf A" });
  drawer = await createLocation(t.db, { kind: "drawer", name: "Drawer 1" });
  item = await createItem(
    t.db,
    {
      kind: "part",
      name: "Hex screw",
      spec: "M3 x 8",
      minQty: 10,
      placement: { locationId: shelf.id, quantity: 20 },
      supplier: {
        supplier: "Example Store",
        url: "https://store.example.com/p/screw",
        packQty: 100,
      },
    },
    "user:test",
  );
});

const post = (
  handler: { POST: Parameters<typeof api.call>[0] },
  path: string,
  body?: unknown,
  extra: Record<string, unknown> = {},
) => api.call(handler.POST, { method: "POST", path, body, ...extra });

describe("POST /stock/adjust", () => {
  it("takes stock out and puts it back, by id or short code", async () => {
    const out = await post(adjust, "/stock/adjust", {
      itemId: item.code,
      locationId: shelf.code,
      delta: -5,
      reason: "consume",
      note: "job",
    });
    expect(out.status).toBe(201);
    expect(out.body).toMatchObject({
      quantity: 15,
      replayed: false,
      movement: {
        delta: -5,
        reason: "consume",
        note: "job",
        locationId: shelf.id,
      },
    });
    const back = await post(adjust, "/stock/adjust", {
      itemId: item.id,
      delta: 3,
      reason: "receive",
    });
    expect(back.body.quantity).toBe(18);
  });

  it("answers 409 insufficient_stock with the figures", async () => {
    const answer = await post(adjust, "/stock/adjust", {
      itemId: item.id,
      delta: -50,
      reason: "consume",
    });
    expect(answer.status).toBe(409);
    expect(answer.body.error).toMatchObject({
      code: "insufficient_stock",
      details: { available: 20, requested: 50 },
    });
  });

  it("asks which place when the item is in several", async () => {
    await post(assign, "/stock/assign", {
      itemId: item.id,
      locationId: drawer.id,
    });
    const answer = await post(adjust, "/stock/adjust", {
      itemId: item.id,
      delta: -1,
      reason: "consume",
    });
    expect(answer.status).toBe(400);
    expect(answer.body.error.details.locations).toHaveLength(2);
  });

  it("replays a repeated Idempotency-Key without writing again, and refuses reuse for another request", async () => {
    const body = { itemId: item.id, delta: -2, reason: "consume" };
    const headers = { "idempotency-key": "job-42" };
    const first = await post(adjust, "/stock/adjust", body, { headers });
    const second = await post(adjust, "/stock/adjust", body, { headers });
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.replayed).toBe(true);
    expect(second.body.movement.id).toBe(first.body.movement.id);
    expect(second.body.quantity).toBe(18);
    const reused = await post(
      adjust,
      "/stock/adjust",
      { ...body, delta: -3 },
      { headers },
    );
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe("conflict");
  });

  it("rejects bad input: zero delta, unknown field, unknown item, scope", async () => {
    expect(
      (
        await post(adjust, "/stock/adjust", {
          itemId: item.id,
          delta: 0,
          reason: "adjust",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post(adjust, "/stock/adjust", {
          itemId: item.id,
          delta: 1,
          reason: "adjust",
          qty: 1,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post(adjust, "/stock/adjust", {
          itemId: item.id,
          delta: 1,
          reason: "move",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post(adjust, "/stock/adjust", {
          itemId: "ZZZZZZ",
          delta: 1,
          reason: "adjust",
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await post(
          adjust,
          "/stock/adjust",
          { itemId: item.id, delta: 1, reason: "adjust" },
          { as: "read" },
        )
      ).status,
    ).toBe(403);
  });
});

describe("POST /stock/set", () => {
  it("sets the quantity to a count and reports the difference", async () => {
    const answer = await post(set, "/stock/set", {
      itemId: item.id,
      locationId: shelf.id,
      quantity: 17,
    });
    expect(answer.status).toBe(201);
    expect(answer.body).toMatchObject({
      quantity: 17,
      difference: -3,
      movement: { delta: -3, reason: "adjust" },
    });
  });

  it("writes nothing when the count already matches", async () => {
    const answer = await post(set, "/stock/set", {
      itemId: item.id,
      locationId: shelf.id,
      quantity: 20,
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ movement: null, difference: 0 });
  });

  it("rejects a negative count", async () => {
    const answer = await post(set, "/stock/set", {
      itemId: item.id,
      locationId: shelf.id,
      quantity: -1,
    });
    expect(answer.status).toBe(400);
  });
});

describe("POST /stock/move and /stock/movements/{id}/undo", () => {
  it("moves part of the stock and undoes the move as a whole", async () => {
    const moved = await post(move, "/stock/move", {
      itemId: item.id,
      fromLocationId: shelf.id,
      toLocationId: drawer.code,
      quantity: 8,
    });
    expect(moved.status).toBe(201);
    expect(moved.body).toMatchObject({
      quantity: 8,
      from: { locationId: shelf.id, quantity: 12 },
      to: { locationId: drawer.id, quantity: 8 },
    });
    expect(moved.body.movements).toHaveLength(2);

    const id = moved.body.movements[0].id;
    const undone = await post(undo, `/stock/movements/${id}/undo`, undefined, {
      params: { id: String(id) },
    });
    expect(undone.status).toBe(201);
    expect(undone.body.undone).toHaveLength(2);
    const again = await post(undo, `/stock/movements/${id}/undo`, undefined, {
      params: { id: String(id) },
    });
    expect(again.status).toBe(409);
  });

  it("refuses to move more than is there, and to the same place", async () => {
    const tooMany = await post(move, "/stock/move", {
      itemId: item.id,
      fromLocationId: shelf.id,
      toLocationId: drawer.id,
      quantity: 99,
    });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.code).toBe("insufficient_stock");
    const same = await post(move, "/stock/move", {
      itemId: item.id,
      fromLocationId: shelf.id,
      toLocationId: shelf.id,
      quantity: 1,
    });
    expect(same.status).toBe(400);
  });

  it("answers 404 for an unknown or malformed movement id", async () => {
    expect(
      (await post(undo, "/x", undefined, { params: { id: "999999" } })).status,
    ).toBe(404);
    expect(
      (await post(undo, "/x", undefined, { params: { id: "abc" } })).status,
    ).toBe(404);
  });

  it("replays an undo with the same Idempotency-Key", async () => {
    const taken = await post(adjust, "/stock/adjust", {
      itemId: item.id,
      delta: -4,
      reason: "consume",
    });
    const id = String(taken.body.movement.id);
    const headers = { "idempotency-key": "undo-1" };
    const first = await post(undo, "/x", undefined, {
      params: { id },
      headers,
    });
    const second = await post(undo, "/x", undefined, {
      params: { id },
      headers,
    });
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.replayed).toBe(true);
  });
});

describe("POST /stock/assign and /stock/unassign", () => {
  it("assigns an item to a place and removes the empty assignment again", async () => {
    const created = await post(assign, "/stock/assign", {
      itemId: item.id,
      locationId: drawer.id,
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ created: true, quantity: 0 });
    const repeat = await post(assign, "/stock/assign", {
      itemId: item.id,
      locationId: drawer.id,
    });
    expect(repeat.status).toBe(200);
    expect(repeat.body.created).toBe(false);
    const removed = await post(unassign, "/stock/unassign", {
      itemId: item.id,
      locationId: drawer.id,
    });
    expect(removed.body).toMatchObject({ unassigned: true });
  });

  it("refuses to unassign a place that still holds stock", async () => {
    const answer = await post(unassign, "/stock/unassign", {
      itemId: item.id,
      locationId: shelf.id,
    });
    expect(answer.status).toBe(409);
    expect(
      (
        await post(unassign, "/stock/unassign", {
          itemId: item.id,
          locationId: drawer.id,
        })
      ).status,
    ).toBe(404);
  });
});

describe("GET /stock/low and /stock/reorder", () => {
  it("lists what is at or below its minimum, and what to buy", async () => {
    expect(
      (await api.call(low.GET, { path: "/stock/low", as: "read" })).body.items,
    ).toHaveLength(0);
    await post(adjust, "/stock/adjust", {
      itemId: item.id,
      delta: -15,
      reason: "consume",
    });
    const lowList = await api.call(low.GET, { path: "/stock/low", as: "read" });
    expect(lowList.body.items).toEqual([
      expect.objectContaining({
        itemId: item.id,
        quantity: 5,
        minQty: 10,
        state: "low",
      }),
    ]);
    expect(lowList.body.nextCursor).toBeNull();

    const buy = await api.call(reorder.GET, {
      path: "/stock/reorder",
      as: "read",
    });
    expect(buy.body.items[0]).toMatchObject({
      itemId: item.id,
      packsToBuy: 1,
      supplier: { supplier: "Example Store", packQty: 100 },
    });
    const everything = await api.call(reorder.GET, {
      path: "/stock/reorder?onlyLow=false",
      as: "read",
    });
    expect(everything.body.items).toHaveLength(1);
    expect(
      (await api.call(low.GET, { path: "/stock/low?limit=0", as: "read" }))
        .status,
    ).toBe(400);
  });
});

describe("GET /stock/low with a default minimum", () => {
  it("lists a part with no minimum of its own, and carries minQtyInForce", async () => {
    const bare = await createItem(
      t.db,
      {
        kind: "part",
        name: "Washer",
        minQty: null,
        placement: { locationId: shelf.id, quantity: 7 },
      },
      "user:test",
    );
    const listed = async () =>
      (await api.call(low.GET, { path: "/stock/low", as: "read" })).body
        .items as { itemId: string }[];
    expect((await listed()).map((i) => i.itemId)).not.toContain(bare.id);
    try {
      await setDefaultMinQty(t.db, 10);
      const answer = await api.call(low.GET, {
        path: "/stock/low",
        as: "read",
      });
      expect(answer.body.items).toEqual([
        expect.objectContaining({
          itemId: bare.id,
          quantity: 7,
          minQty: null,
          minQtyInForce: 10,
          state: "low",
        }),
      ]);
      const buy = await api.call(reorder.GET, {
        path: "/stock/reorder",
        as: "read",
      });
      expect(buy.body.items[0]).toMatchObject({
        itemId: bare.id,
        minQty: null,
        minQtyInForce: 10,
      });
    } finally {
      await clearSetting(t.db, "defaultMinQty");
    }
  });
});

describe("POST /availability", () => {
  it("checks a list against stock with a read token", async () => {
    const answer = await post(
      availability,
      "/availability",
      {
        lines: [
          { query: "M3 x 8", quantity: 30 },
          { query: "unobtainium", quantity: 1 },
        ],
      },
      { as: "read" },
    );
    expect(answer.status).toBe(200);
    expect(answer.body.lines.map((l: { status: string }) => l.status)).toEqual([
      "short",
      "missing",
    ]);
    expect(answer.body.lines[0]).toMatchObject({
      have: 20,
      need: 30,
      reorder: { packsToBuy: 1 },
    });
    const enough = await post(
      availability,
      "/availability",
      { lines: [{ itemId: item.id, quantity: 5 }] },
      { as: "read" },
    );
    expect(enough.body.summary).toMatchObject({ ok: 1, total: 1 });
  });

  it("rejects an empty list and an unknown field inside a line", async () => {
    expect(
      (await post(availability, "/availability", { lines: [] }, { as: "read" }))
        .status,
    ).toBe(400);
    expect(
      (
        await post(
          availability,
          "/availability",
          { lines: [{ query: "x", quantity: 1, colour: 2 }] },
          { as: "read" },
        )
      ).status,
    ).toBe(400);
  });
});
