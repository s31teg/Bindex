import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/server/db/types";
import { createApiFixtures } from "@/server/http/test-harness";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { makeUser } from "../../../../test/helpers/factories";
import * as codes from "./codes/[code]/route";
import * as exportRoute from "./export/route";
import * as itemMovements from "./items/[idOrCode]/movements/route";
import * as itemOne from "./items/[idOrCode]/route";
import * as itemsCollection from "./items/route";
import * as preview from "./labels/preview/route";
import * as locationOne from "./locations/[idOrCode]/route";
import * as boxes from "./locations/boxes/route";
import * as settings from "./settings/route";
import * as adjust from "./stock/adjust/route";
import * as low from "./stock/low/route";
import * as move from "./stock/move/route";
import * as undo from "./stock/movements/[id]/undo/route";
import * as stockCheckCommit from "./stock-checks/[id]/commit/route";
import * as stockCheckLines from "./stock-checks/[id]/lines/route";
import * as stockCheck from "./stock-checks/[id]/route";
import * as stockChecks from "./stock-checks/route";
import * as tokens from "./tokens/route";

vi.mock("next/server", () => ({ connection: async () => {} }));
const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
  process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex_unused";
  holder.db = t.db as Database;
});

describe("a workshop day, through the API alone", () => {
  it("creates a box, stocks a compartment, takes some out, undoes it, moves it, counts it and exports it", async () => {
    const api = await createApiFixtures(t.db, (await makeUser(t.db)).id);

    // Sign in with the browser session, set the public address and mint a token for a script.
    const set = await api.call(settings.PUT, {
      method: "PUT",
      path: "/settings",
      as: "session",
      body: { publicBaseUrl: "https://bindex.example.com" },
    });
    expect(set.status).toBe(200);
    const minted = await api.call(tokens.POST, {
      method: "POST",
      path: "/tokens",
      as: "session",
      body: { name: "workshop script", scopes: ["read", "write"] },
    });
    expect(minted.status).toBe(201);
    const auth = `Bearer ${minted.body.token}`;
    const call = (
      handler: Parameters<typeof api.call>[0],
      init: Omit<Parameters<typeof api.call>[1], "authorization" | "as">,
    ) => api.call(handler, { ...init, authorization: auth });

    // 1. A box with a 2 x 3 grid.
    const made = await call(boxes.POST, {
      method: "POST",
      path: "/locations/boxes",
      body: { name: "Box 01", rows: 2, cols: 3 },
    });
    expect(made.status).toBe(201);
    const box = made.body as {
      box: { id: string; code: string };
      compartments: { id: string; code: string; name: string }[];
    };
    const a1 = box.compartments[0] as { id: string; code: string };
    const b1 = box.compartments[1] as { id: string; code: string };

    // 2. An item in compartment A1, 40 on hand with a minimum of 15.
    const created = await call(itemsCollection.POST, {
      method: "POST",
      path: "/items",
      body: {
        kind: "part",
        name: "Hex screw",
        spec: "M3 x 8",
        minQty: 15,
        placement: { locationId: a1.code, quantity: 40 },
      },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const item = created.body as { id: string; code: string };

    // 3. Scan the label: the code resolves to the item.
    const scanned = await call(codes.GET, {
      path: "/x",
      params: { code: item.code },
    });
    expect(scanned.body).toMatchObject({
      type: "item",
      item: { id: item.id, quantity: 40, state: "ok" },
    });

    // 4. Take 30 out for a job (with an idempotency key, sent twice).
    const headers = { "idempotency-key": "job-7-screws" };
    const taken = await call(adjust.POST, {
      method: "POST",
      path: "/stock/adjust",
      headers,
      body: {
        itemId: item.code,
        locationId: a1.id,
        delta: -30,
        reason: "consume",
        note: "job 7",
      },
    });
    const retried = await call(adjust.POST, {
      method: "POST",
      path: "/stock/adjust",
      headers,
      body: {
        itemId: item.code,
        locationId: a1.id,
        delta: -30,
        reason: "consume",
        note: "job 7",
      },
    });
    expect(taken.status).toBe(201);
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({ replayed: true, quantity: 10 });
    const lowNow = await call(low.GET, { path: "/stock/low" });
    expect(lowNow.body.items).toEqual([
      expect.objectContaining({ itemId: item.id, quantity: 10, state: "low" }),
    ]);

    // 5. Taking more than is there is refused.
    const tooMuch = await call(adjust.POST, {
      method: "POST",
      path: "/stock/adjust",
      body: { itemId: item.id, delta: -11, reason: "consume" },
    });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error.code).toBe("insufficient_stock");

    // 6. Oops, the job was cancelled: undo the withdrawal.
    const undone = await call(undo.POST, {
      method: "POST",
      path: "/x",
      params: { id: String(taken.body.movement.id) },
    });
    expect(undone.status).toBe(201);
    expect(
      (await call(itemOne.GET, { path: "/x", params: { idOrCode: item.code } }))
        .body.quantity,
    ).toBe(40);

    // 7. Move 15 to compartment B1.
    const moved = await call(move.POST, {
      method: "POST",
      path: "/stock/move",
      body: {
        itemId: item.id,
        fromLocationId: a1.code,
        toLocationId: b1.code,
        quantity: 15,
      },
    });
    expect(moved.body).toMatchObject({
      from: { quantity: 25 },
      to: { quantity: 15 },
    });

    // 8. The ledger tells the story, newest first.
    const ledger = await call(itemMovements.GET, {
      path: "/x",
      params: { idOrCode: item.id },
    });
    expect(
      ledger.body.items.map(
        (m: { reason: string; delta: number }) => `${m.reason}:${m.delta}`,
      ),
    ).toEqual([
      "move:15",
      "move:-15",
      "adjust:30",
      "consume:-30",
      "initial:40",
    ]);
    expect(ledger.body.items[2]).toMatchObject({ undone: false, isUndo: true });

    // 9. Count the box: A1 has 24 (one fell on the floor), B1 is right.
    const started = await call(stockChecks.POST, {
      method: "POST",
      path: "/stock-checks",
      body: { scopeLocationId: box.box.code },
    });
    expect(started.status).toBe(201);
    const counted = await call(stockCheckLines.PUT, {
      method: "PUT",
      path: "/x",
      params: { id: started.body.id },
      body: {
        lines: [
          { itemId: item.id, locationId: a1.id, countedQty: 24 },
          { itemId: item.id, locationId: b1.id, matches: true },
        ],
      },
    });
    expect(counted.status).toBe(200);
    const detail = await call(stockCheck.GET, {
      path: "/x",
      params: { id: started.body.id },
    });
    expect(detail.body.progress).toMatchObject({
      total: 2,
      counted: 2,
      differences: 1,
    });
    const committed = await call(stockCheckCommit.POST, {
      method: "POST",
      path: "/x",
      params: { id: started.body.id },
      body: {},
    });
    expect(committed.body).toMatchObject({
      adjusted: 1,
      totalRemoved: 1,
      totalAdded: 0,
    });

    // 10. The box now shows 24 + 15 = 39 in total.
    const grid = await call(locationOne.GET, {
      path: "/x",
      params: { idOrCode: box.box.code },
    });
    expect(grid.body.grid.compartments[0].items).toEqual([
      expect.objectContaining({ name: "Hex screw", qty: 24 }),
    ]);
    expect(grid.body.grid.compartments[1].items).toEqual([
      expect.objectContaining({ qty: 15 }),
    ]);

    // 11. A label preview works now that the public address is set.
    const label = await call(preview.GET, {
      path: `/labels/preview?itemId=${item.code}`,
    });
    expect(label.status).toBe(200);
    expect(label.body.svg).toMatch(/^<svg/);

    // 12. Export: the item with its two places, and 39 in total.
    const exported = await call(exportRoute.GET, {
      path: "/export?format=json",
    });
    expect(exported.body.count).toBe(1);
    expect(exported.body.items[0]).toMatchObject({ id: item.id, quantity: 39 });
    expect(
      exported.body.items[0].stock.map(
        (s: { path: string; quantity: number }) => [s.path, s.quantity],
      ),
    ).toEqual([
      ["Box 01 / A1", 24],
      ["Box 01 / B1", 15],
    ]);
    const csv = await call(exportRoute.GET, { path: "/export?format=csv" });
    expect(csv.text).toContain("Hex screw");
    expect(csv.text).toContain("Box 01 / B1");
  });
});
