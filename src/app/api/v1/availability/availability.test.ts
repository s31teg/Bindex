import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/server/db/types";
import { createApiFixtures } from "@/server/http/test-harness";
import { createItem } from "@/server/services/items";
import { createLocation } from "@/server/services/locations";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser } from "../../../../../test/helpers/factories";
import * as availability from "./route";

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

async function stocked() {
  const drawer = await createLocation(t.db, {
    kind: "drawer",
    name: "Drawer 1",
  });
  const screw = await createItem(
    t.db,
    {
      kind: "part",
      name: "Socket cap screw",
      spec: "M3×23",
      placement: { locationId: drawer.id, quantity: 6 },
    },
    "user:test",
  );
  return { drawer, screw };
}

const check = (lines: unknown[], as: "read" | "none" = "read") =>
  api.call(availability.POST, {
    method: "POST",
    path: "/availability",
    body: { lines },
    as,
  });

describe("POST /availability", () => {
  it("needs a token", async () => {
    expect(
      (await check([{ query: "screw", quantity: 1 }], "none")).status,
    ).toBe(401);
  });

  it("gives the nearest items as candidates on a missing line: no M3x8, but an M3x23", async () => {
    const { screw } = await stocked();
    const answer = await check([
      { query: "M3x8 socket cap screw", quantity: 4 },
    ]);
    expect(answer.status).toBe(200);
    expect(answer.body.summary).toMatchObject({ missing: 1, ok: 0, total: 1 });
    expect(answer.body.lines[0]).toMatchObject({
      status: "missing",
      itemId: null,
      have: 0,
      candidates: [
        {
          itemId: screw.id,
          code: screw.code,
          name: "Socket cap screw",
          spec: "M3×23",
          quantity: 6,
          path: "Drawer 1",
        },
      ],
    });
  });

  it("accepts a short code or an id in itemId, and a missing line for one that matches nothing", async () => {
    const { screw } = await stocked();
    const answer = await check([
      { itemId: screw.code, quantity: 2 },
      { itemId: screw.id, quantity: 2 },
      { itemId: "ZZZZZZ", quantity: 1 },
      { itemId: "00000000-0000-4000-8000-000000000000", quantity: 1 },
    ]);
    expect(answer.status).toBe(200);
    expect(answer.body.lines[0]).toMatchObject({
      status: "ok",
      itemId: screw.id,
      have: 6,
    });
    expect(answer.body.lines[1]).toMatchObject({
      status: "ok",
      itemId: screw.id,
    });
    expect(answer.body.lines[2]).toMatchObject({
      status: "missing",
      itemId: null,
    });
    expect(answer.body.lines[3]).toMatchObject({
      status: "missing",
      itemId: null,
    });
    expect(answer.body.summary).toMatchObject({ ok: 2, missing: 2, total: 4 });
  });

  it("says why a line is ambiguous or missing, and does not read a count as a size", async () => {
    const { screw } = await stocked();
    const answer = await check([
      { query: "M3x23 socket cap screw T20", quantity: 1 },
      { query: "M3x23 bolt", quantity: 1 },
      { query: "M3x8 socket cap screw", quantity: 1 },
      { query: "qqqqzzzz", quantity: 1 },
      { itemId: "ZZZZZZ", quantity: 1 },
      { query: "M3x23 socket cap screws x4", quantity: 4 },
      { query: "M3x23 socket cap screw", quantity: 1 },
    ]);
    expect(answer.status).toBe(200);
    const lines = answer.body.lines;
    expect(lines.map((l: { reason: unknown }) => l.reason)).toEqual([
      { kind: "size_not_carried", size: "T20" },
      { kind: "different_description", size: null },
      { kind: "size_not_found", size: "M3×8" },
      { kind: "nothing_matches", size: null },
      { kind: "unknown_item_id", size: null },
      null,
      null,
    ]);
    expect(lines[4].requestedItemId).toBe("ZZZZZZ");
    expect(lines[5]).toMatchObject({ status: "ok", itemId: screw.id });
  });

  it("never answers ok on a word the item lacks, or on a later dimension, and says so in reason", async () => {
    const { screw } = await stocked();
    const answer = await check([
      { query: "M3x23 countersunk head screw", quantity: 1 },
      { query: "23 mm socket cap screw", quantity: 1 },
      { query: "M3 x 23 mm socket cap screw", quantity: 1 },
    ]);
    expect(answer.status).toBe(200);
    const lines = answer.body.lines;
    // "countersunk" and "head" are not words of the screw.
    expect(lines[0]).toMatchObject({
      status: "ambiguous",
      itemId: null,
      reason: { kind: "different_description", size: null },
      candidates: [{ itemId: screw.id }],
    });
    // 23 mm is the screw's length, a later dimension of "M3×23".
    expect(lines[1]).toMatchObject({
      status: "ambiguous",
      itemId: null,
      reason: { kind: "other_dimension", size: "23 mm" },
      candidates: [{ itemId: screw.id }],
    });
    expect(lines[2]).toMatchObject({ status: "ok", itemId: screw.id });
  });

  it("never resolves a line whose unit is not the item's, and keeps a one-letter word", async () => {
    const { screw } = await stocked();
    const answer = await check([
      { query: "M3x23 inch socket cap screw", quantity: 1 },
      { query: "T-socket cap screw M3x23", quantity: 1 },
    ]);
    expect(answer.status).toBe(200);
    const lines = answer.body.lines;
    // 23 inch is not 23 mm: not ok, the screw is only a candidate or the nearest item.
    expect(lines[0].status).not.toBe("ok");
    expect(lines[0].status).not.toBe("short");
    expect(lines[0].itemId).toBeNull();
    // "T" is a describing word the screw lacks.
    expect(lines[1]).toMatchObject({
      status: "ambiguous",
      itemId: null,
      reason: { kind: "different_description", size: null },
      candidates: [{ itemId: screw.id }],
    });
  });

  it("reads a x N after a unit as a dimension and a curly inch mark as the plain one", async () => {
    const { drawer } = await stocked();
    const make = (name: string, spec: string) =>
      createItem(
        t.db,
        {
          kind: "part",
          name,
          spec,
          placement: { locationId: drawer.id, quantity: 20 },
        },
        "user:test",
      );
    const oring = await make("O-ring", "8×2 mm");
    const magnet = await make("Disc magnet", "6×3 mm");
    const bolt = await make("Hex bolt", "1/4-20×1");
    const answer = await check([
      { query: "8mm x 3 o-ring", quantity: 1 },
      { query: "8mm x 2 o-ring", quantity: 1 },
      { query: "6 mm x 3 magnet", quantity: 1 },
      { query: "6mm x 3 magnet x 4", quantity: 4 },
      { query: "1/4-20 x 1” bolt", quantity: 1 },
      { query: "1/4” x 2 bolt", quantity: 1 },
      { query: "6x3” magnet", quantity: 1 },
    ]);
    expect(answer.status).toBe(200);
    const lines = answer.body.lines;
    // The 3 is a size the O-ring lacks: nothing has 8×3 mm.
    expect(lines[0]).toMatchObject({
      status: "missing",
      itemId: null,
      reason: { kind: "size_not_found", size: "8×3 mm" },
    });
    expect(lines[1]).toMatchObject({ status: "ok", itemId: oring.id });
    expect(lines[2]).toMatchObject({ status: "ok", itemId: magnet.id });
    // A count after a word stays a count.
    expect(lines[3]).toMatchObject({ status: "ok", itemId: magnet.id });
    expect(lines[4]).toMatchObject({ status: "ok", itemId: bolt.id });
    for (const i of [5, 6]) {
      expect(lines[i].status, String(i)).toBe("missing");
      expect(lines[i].itemId).toBeNull();
    }
  });

  it("still rejects a malformed list with a 400", async () => {
    expect((await check([])).status).toBe(400);
    expect((await check([{ quantity: 1 }])).status).toBe(400);
  });
});
