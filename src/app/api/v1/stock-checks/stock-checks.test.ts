import { beforeEach, describe, expect, it, vi } from "vitest";
import { archivedWords } from "@/lib/archived-words";
import type { Database } from "@/server/db/types";
import { createApiFixtures } from "@/server/http/test-harness";
import { createItem } from "@/server/services/items";
import {
  archiveLocation,
  createBox,
  createLocation,
} from "@/server/services/locations";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser } from "../../../../../test/helpers/factories";
import * as abandon from "./[id]/abandon/route";
import * as commit from "./[id]/commit/route";
import * as lines from "./[id]/lines/route";
import * as one from "./[id]/route";
import * as collection from "./route";

vi.mock("next/server", () => ({ connection: async () => {} }));
const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

const t = setupTestDb();
let api: Awaited<ReturnType<typeof createApiFixtures>>;
let box: { id: string; code: string | null };
let a1: string;
let b1: string;
let other: { id: string };
let screw: { id: string; code: string | null };
let nut: { id: string; code: string | null };

beforeEach(async () => {
  await resetData(t.db);
  holder.db = t.db as Database;
  api = await createApiFixtures(t.db, (await makeUser(t.db)).id);
  const made = await createBox(t.db, { name: "Box 01", rows: 1, cols: 2 });
  box = made.box;
  a1 = made.compartments[0]?.id as string;
  b1 = made.compartments[1]?.id as string;
  other = await createLocation(t.db, { kind: "shelf", name: "Elsewhere" });
  screw = await createItem(
    t.db,
    {
      kind: "part",
      name: "Screw",
      placement: { locationId: a1, quantity: 10 },
    },
    "user:test",
  );
  nut = await createItem(
    t.db,
    { kind: "part", name: "Nut", placement: { locationId: b1, quantity: 5 } },
    "user:test",
  );
});

async function start(scope: string = box.id) {
  return api.call(collection.POST, {
    method: "POST",
    path: "/stock-checks",
    body: { scopeLocationId: scope, note: "Spring count" },
  });
}
const put = (id: string, body: unknown) =>
  api.call(lines.PUT, { method: "PUT", path: "/x", params: { id }, body });

describe("POST /stock-checks", () => {
  it("starts a check on a place given by short code, with a line per stock row", async () => {
    const answer = await start(box.code as string);
    expect(answer.status).toBe(201);
    expect(answer.body).toMatchObject({
      status: "open",
      scopePath: "Box 01",
      note: "Spring count",
      lineCount: 2,
    });
  });

  it("answers 409 with the open check's id when the place already has one", async () => {
    const first = await start();
    const second = await start();
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("conflict");
    expect(second.body.error.details.checkId).toBe(first.body.id);
  });

  it("answers 409 for an archived place, and for a place inside one, with the reason and the place", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Old shelf",
    });
    const inside = await createLocation(t.db, {
      kind: "box",
      name: "Inside box",
      parentId: shelf.id,
    });
    await archiveLocation(t.db, inside.id);
    await archiveLocation(t.db, shelf.id);
    const own = await start(shelf.id);
    expect(own.status).toBe(409);
    expect(own.body.error.code).toBe("conflict");
    expect(own.body.error.message).toBe(archivedWords("Old shelf", "count"));
    expect(own.body.error.details).toMatchObject({
      reason: "archived",
      id: shelf.id,
    });
    // The nearest archived place is named: the box, not the shelf above it.
    const below = await start(inside.id);
    expect(below.status).toBe(409);
    expect(below.body.error.details).toMatchObject({
      reason: "archived",
      id: inside.id,
    });
    // Nothing was started.
    const all = await api.call(collection.GET, {
      path: "/stock-checks",
      as: "read",
    });
    expect(all.body.items).toHaveLength(0);
  });

  it("answers 404 for an unknown place and 403 for a read token", async () => {
    expect((await start("ZZZZZZ")).status).toBe(404);
    const denied = await api.call(collection.POST, {
      method: "POST",
      path: "/x",
      body: { scopeLocationId: box.id },
      as: "read",
    });
    expect(denied.status).toBe(403);
  });
});

describe("PUT /stock-checks/{id}/lines and GET /stock-checks/{id}", () => {
  it("records counts, matches, cleared counts and found items", async () => {
    const check = (await start()).body;
    const answer = await put(check.id, {
      lines: [
        { itemId: screw.id, locationId: a1, countedQty: 8 },
        { itemId: nut.code, locationId: b1, matches: true },
        { itemId: screw.id, locationId: b1, found: true, countedQty: 2 },
      ],
    });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect(answer.body.lines).toEqual([
      expect.objectContaining({
        itemId: screw.id,
        locationId: a1,
        expectedQty: 10,
        countedQty: 8,
      }),
      expect.objectContaining({
        itemId: nut.id,
        expectedQty: 5,
        countedQty: 5,
      }),
      expect.objectContaining({
        itemId: screw.id,
        locationId: b1,
        expectedQty: 0,
        countedQty: 2,
      }),
    ]);

    const cleared = await put(check.id, {
      lines: [{ itemId: screw.id, locationId: a1, countedQty: null }],
    });
    expect(cleared.body.lines[0].countedQty).toBeNull();

    const detail = await api.call(one.GET, {
      path: "/x",
      params: { id: check.id },
      as: "read",
    });
    expect(detail.body.progress).toMatchObject({
      total: 3,
      counted: 2,
      uncounted: 1,
    });
    expect(detail.body.groups.map((g: { path: string }) => g.path)).toEqual([
      "Box 01 / A1",
      "Box 01 / B1",
    ]);
  });

  it("rejects malformed lines with 400 and writes nothing for them", async () => {
    const check = (await start()).body;
    const base = { itemId: screw.id, locationId: a1 };
    for (const lines of [
      [],
      [{ ...base }],
      [{ ...base, countedQty: 1, matches: true }],
      [{ ...base, found: true }],
      [{ ...base, countedQty: -1 }],
      [{ ...base, countedQty: 1, extra: 1 }],
    ]) {
      const answer = await put(check.id, { lines });
      expect(answer.status, JSON.stringify(lines)).toBe(400);
    }
    const detail = await api.call(one.GET, {
      path: "/x",
      params: { id: check.id },
      as: "read",
    });
    expect(detail.body.progress.counted).toBe(0);
  });

  it("refuses a found item in a place outside the check and an unknown item", async () => {
    const check = (await start()).body;
    const outside = await put(check.id, {
      lines: [
        { itemId: screw.id, locationId: other.id, found: true, countedQty: 1 },
      ],
    });
    expect(outside.status).toBe(400);
    const unknown = await put(check.id, {
      lines: [{ itemId: "ZZZZZZ", locationId: a1, countedQty: 1 }],
    });
    expect(unknown.status).toBe(404);
  });

  it("answers 404 for an unknown or malformed check id", async () => {
    expect(
      (
        await api.call(one.GET, {
          path: "/x",
          params: { id: "11111111-1111-4111-8111-111111111111" },
        })
      ).status,
    ).toBe(404);
    expect(
      (await api.call(one.GET, { path: "/x", params: { id: "nope" } })).status,
    ).toBe(404);
  });
});

describe("commit, abandon and list", () => {
  it("commits the counts as ledger movements and refuses a second commit", async () => {
    const check = (await start()).body;
    await put(check.id, {
      lines: [
        { itemId: screw.id, locationId: a1, countedQty: 8 },
        { itemId: nut.id, locationId: b1, countedQty: 9 },
      ],
    });
    const done = await api.call(commit.POST, {
      method: "POST",
      path: "/x",
      params: { id: check.id },
      body: {},
    });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({
      linesCounted: 2,
      adjusted: 2,
      totalAdded: 4,
      totalRemoved: 2,
    });

    const item = await api.call(
      (await import("../items/[idOrCode]/route")).GET,
      { path: "/x", params: { idOrCode: screw.id } },
    );
    expect(item.body.quantity).toBe(8);
    expect(item.body.recentMovements[0]).toMatchObject({
      reason: "count",
      delta: -2,
    });

    const again = await api.call(commit.POST, {
      method: "POST",
      path: "/x",
      params: { id: check.id },
      body: {},
    });
    expect(again.status).toBe(409);
    const detail = await api.call(one.GET, {
      path: "/x",
      params: { id: check.id },
    });
    expect(detail.body).toMatchObject({
      status: "committed",
      result: { adjusted: 2 },
    });
  });

  it("can treat uncounted lines as zero", async () => {
    const check = (await start()).body;
    await put(check.id, {
      lines: [{ itemId: screw.id, locationId: a1, matches: true }],
    });
    const done = await api.call(commit.POST, {
      method: "POST",
      path: "/x",
      params: { id: check.id },
      body: { treatUncountedAsZero: true },
    });
    expect(done.body).toMatchObject({
      linesCounted: 2,
      adjusted: 1,
      totalRemoved: 5,
    });
    expect(
      (
        await api.call(commit.POST, {
          method: "POST",
          path: "/x",
          params: { id: check.id },
          body: { colour: 1 },
        })
      ).status,
    ).toBe(400);
  });

  it("abandons a check without touching stock, then allows a new one", async () => {
    const check = (await start()).body;
    await put(check.id, {
      lines: [{ itemId: screw.id, locationId: a1, countedQty: 1 }],
    });
    const abandoned = await api.call(abandon.POST, {
      method: "POST",
      path: "/x",
      params: { id: check.id },
    });
    expect(abandoned.body.status).toBe("abandoned");
    expect(
      (
        await api.call(commit.POST, {
          method: "POST",
          path: "/x",
          params: { id: check.id },
          body: {},
        })
      ).status,
    ).toBe(409);
    expect((await start()).status).toBe(201);
  });

  it("lists checks newest first, filtered by status, with a cursor", async () => {
    const first = (await start()).body;
    await api.call(abandon.POST, {
      method: "POST",
      path: "/x",
      params: { id: first.id },
    });
    const second = (await start()).body;
    const all = await api.call(collection.GET, {
      path: "/stock-checks",
      as: "read",
    });
    expect(all.body.items.map((c: { id: string }) => c.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect(all.body.items[0].summary).toMatchObject({ total: 2 });
    const open = await api.call(collection.GET, {
      path: "/stock-checks?status=open",
      as: "read",
    });
    expect(open.body.items).toHaveLength(1);
    const paged = await api.call(collection.GET, {
      path: "/stock-checks?limit=1",
      as: "read",
    });
    expect(paged.body.nextCursor).toEqual(expect.any(String));
    const next = await api.call(collection.GET, {
      path: `/stock-checks?limit=1&cursor=${paged.body.nextCursor}`,
      as: "read",
    });
    expect(next.body.items[0].id).toBe(first.id);
    expect(
      (await api.call(collection.GET, { path: "/stock-checks?status=bogus" }))
        .status,
    ).toBe(400);
  });
});
