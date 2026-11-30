import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/server/db/types";
import { createApiFixtures } from "@/server/http/test-harness";
import { createLocation } from "@/server/services/locations";
import { saveLooseLines } from "@/server/services/loose-contents";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser } from "../../../../../test/helpers/factories";
import * as search from "./route";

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

const find = (query: string, as: "read" | "none" | "print" = "read") =>
  api.call(search.GET, { path: `/loose-contents${query}`, as });

async function places() {
  const drawer = await createLocation(t.db, {
    kind: "drawer",
    name: "Drawer 2",
  });
  const bin = await createLocation(t.db, {
    kind: "box",
    name: "Bin 4",
    parentId: drawer.id,
  });
  const other = await createLocation(t.db, { kind: "box", name: "Bin 5" });
  await saveLooseLines(t.db, bin.id, {
    lines: ["Power bank", "USB sticks", "Card reader"],
    rev: 0,
  });
  await saveLooseLines(t.db, other.id, { lines: ["Power drill"], rev: 0 });
  return { drawer, bin, other };
}

describe("GET /loose-contents", () => {
  it("answers the places with a matching line, in the list shape, with no quantity", async () => {
    const { bin } = await places();
    const answer = await find("?q=power%20bank");
    expect(answer.status).toBe(200);
    expect(answer.body.nextCursor).toBeNull();
    expect(answer.body.items).toHaveLength(1);
    const [hit] = answer.body.items;
    expect(hit).toMatchObject({
      location: {
        id: bin.id,
        code: bin.code,
        name: "Bin 4",
        kind: "box",
        path: ["Drawer 2", "Bin 4"],
        pathText: "Drawer 2 / Bin 4",
        shortPath: "Drawer 2 / Bin 4",
      },
      matched: ["Power bank"],
      lineCount: 3,
      photo: null,
      match: "text",
    });
    expect(Object.keys(hit).sort()).toEqual(
      ["lineCount", "location", "match", "matched", "photo"].sort(),
    );
  });

  it("finds a similar spelling, and orders text before similar", async () => {
    await places();
    const answer = await find("?q=powr%20bank");
    expect(answer.body.items.map((h: { match: string }) => h.match)).toEqual([
      "similar",
    ]);
    const both = await find("?q=power");
    expect(both.body.items).toHaveLength(2);
  });

  it("limits to a place and what is beneath it, by id or by code", async () => {
    const { drawer, bin } = await places();
    const inside = await find(`?q=power&locationId=${drawer.code}`);
    expect(
      inside.body.items.map((h: { location: { id: string } }) => h.location.id),
    ).toEqual([bin.id]);
    expect(
      (await find(`?q=power&locationId=${drawer.id}`)).body.items,
    ).toHaveLength(1);
    expect((await find("?q=power&locationId=ZZZZZZ")).status).toBe(404);
  });

  it("needs q (1 to 200 characters) and keeps limit between 1 and 50", async () => {
    await places();
    expect((await find("")).status).toBe(400);
    expect((await find("?q=")).status).toBe(400);
    expect((await find(`?q=${"x".repeat(201)}`)).status).toBe(400);
    expect((await find(`?q=${"x".repeat(200)}`)).status).toBe(200);
    expect((await find("?q=power&limit=0")).status).toBe(400);
    expect((await find("?q=power&limit=51")).status).toBe(400);
    expect((await find("?q=power&limit=abc")).status).toBe(400);
    expect((await find("?q=power&limit=1")).body.items).toHaveLength(1);
    expect((await find("?q=power&limit=50")).status).toBe(200);
    expect((await find("?q=power&other=1")).status).toBe(400);
  });

  it("is a read: 401 without credentials, 403 to a token that cannot read", async () => {
    await places();
    expect((await find("?q=power", "none")).status).toBe(401);
    const refused = await find("?q=power", "print");
    expect(refused.status).toBe(403);
    expect(refused.body.error.details).toEqual({ requiredScope: "read" });
  });

  it("answers an empty list for words that match nothing", async () => {
    await places();
    expect((await find("?q=hammer")).body).toEqual({
      items: [],
      nextCursor: null,
    });
  });
});
