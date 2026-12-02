import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/server/db/types";
import { resetEnvCache } from "@/server/env";
import { createApiFixtures } from "@/server/http/test-harness";
import { archiveItem, createItem, updateItem } from "@/server/services/items";
import { createLocation } from "@/server/services/locations";
import { setDefaultMinQty } from "@/server/services/minimum";
import { clearSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser } from "../../../../../test/helpers/factories";
import * as exportRoute from "../export/route";
import * as itemsCollection from "../items/route";
import * as tokenOne from "../tokens/[id]/route";
import * as tokens from "../tokens/route";
import * as settings from "./route";

vi.mock("next/server", () => ({ connection: async () => {} }));
const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

const t = setupTestDb();
let api: Awaited<ReturnType<typeof createApiFixtures>>;
let userId: string;

beforeEach(async () => {
  await resetData(t.db);
  process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex_unused";
  delete process.env.PUBLIC_BASE_URL;
  delete process.env.ANTHROPIC_API_KEY;
  resetEnvCache();
  holder.db = t.db as Database;
  userId = (await makeUser(t.db)).id;
  api = await createApiFixtures(t.db, userId);
});

type Call = Parameters<typeof api.call>[0];
const put = (body: unknown, as: "admin" | "write" = "admin") =>
  api.call(settings.PUT, { method: "PUT", path: "/settings", body, as });
const post = (
  handler: Call,
  body?: unknown,
  extra: Record<string, unknown> = {},
) => api.call(handler, { method: "POST", path: "/x", body, ...extra });

describe("/settings", () => {
  it("reports the defaults when nothing is set", async () => {
    const answer = await api.call(settings.GET, { path: "/settings" });
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({
      publicBaseUrl: null,
      publicBaseUrlSource: null,
      storeHost: "store.bambulab.com",
      visionEnabled: false,
    });
  });

  it("changes the public address and store host, and clears them with null", async () => {
    const changed = await put({
      publicBaseUrl: "https://Bindex.Example.com",
      storeHost: "store.example.com",
    });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(changed.body).toMatchObject({
      publicBaseUrl: "https://bindex.example.com",
      publicBaseUrlSource: "setting",
      storeHost: "store.example.com",
    });
    expect(
      (await api.call(settings.GET, { path: "/settings" })).body.publicBaseUrl,
    ).toBe("https://bindex.example.com");

    const partial = await put({ storeHost: null });
    expect(partial.body).toMatchObject({
      publicBaseUrl: "https://bindex.example.com",
      storeHost: "store.bambulab.com",
    });
    const cleared = await put({ publicBaseUrl: null });
    expect(cleared.body).toMatchObject({
      publicBaseUrl: null,
      publicBaseUrlSource: null,
    });
  });

  it("falls back to the environment variable and says so", async () => {
    process.env.PUBLIC_BASE_URL = "https://env.example.com";
    resetEnvCache();
    expect(
      (await api.call(settings.GET, { path: "/settings" })).body,
    ).toMatchObject({
      publicBaseUrl: "https://env.example.com",
      publicBaseUrlSource: "environment",
    });
    await put({ publicBaseUrl: "https://bindex.example.com" });
    expect(
      (await api.call(settings.GET, { path: "/settings" })).body
        .publicBaseUrlSource,
    ).toBe("setting");
    delete process.env.PUBLIC_BASE_URL;
  });

  it("validates before writing anything", async () => {
    const bad = await put({
      publicBaseUrl: "https://bindex.example.com/path?x=1",
      storeHost: "store.example.com",
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("validation_error");
    const invalidHost = await put({
      publicBaseUrl: "https://bindex.example.com",
      storeHost: "not a host",
    });
    expect(invalidHost.status).toBe(400);
    expect(
      (await api.call(settings.GET, { path: "/settings" })).body,
    ).toMatchObject({ publicBaseUrl: null, storeHost: "store.bambulab.com" });
    expect((await put({ setupCode: "x" })).status).toBe(400);
  });

  it("is admin only", async () => {
    expect((await put({ storeHost: null }, "write")).status).toBe(403);
    expect(
      (await api.call(settings.GET, { path: "/settings", as: "read" })).status,
    ).toBe(403);
  });
});

describe("/tokens", () => {
  it("creates a token that works, lists it without its secret, and revokes it", async () => {
    const created = await post(
      tokens.POST,
      {
        name: "Claude",
        scopes: ["read", "write"],
        expiresAt: "2099-01-01T00:00:00Z",
      },
      { as: "session" },
    );
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({
      name: "Claude",
      scopes: ["read", "write"],
      token: expect.stringMatching(/^bdx_[0-9a-f]{8}_/),
      expiresAt: "2099-01-01T00:00:00.000Z",
    });

    const used = await api.call(itemsCollection.GET, {
      path: "/items",
      authorization: `Bearer ${created.body.token}`,
    });
    expect(used.status).toBe(200);

    const listed = await api.call(tokens.GET, {
      path: "/tokens",
      as: "session",
    });
    const row = listed.body.items.find(
      (tok: { id: string }) => tok.id === created.body.id,
    );
    expect(row).toMatchObject({ name: "Claude", prefix: created.body.prefix });
    expect(row).not.toHaveProperty("token");
    expect(JSON.stringify(listed.body)).not.toContain(created.body.token);
    expect(JSON.stringify(listed.body)).not.toMatch(/tokenHash|token_hash/);

    const revoked = await api.call(tokenOne.DELETE, {
      method: "DELETE",
      path: "/x",
      params: { id: created.body.id },
      as: "session",
    });
    expect(revoked.body).toEqual({ revoked: true });
    const after = await api.call(itemsCollection.GET, {
      path: "/items",
      authorization: `Bearer ${created.body.token}`,
    });
    expect(after.status).toBe(401);
  });

  it("refuses API tokens on all three endpoints, even an admin token", async () => {
    expect(
      (await api.call(tokens.GET, { path: "/tokens", as: "admin" })).status,
    ).toBe(403);
    expect(
      (
        await post(
          tokens.POST,
          { name: "x", scopes: ["read"] },
          { as: "admin" },
        )
      ).status,
    ).toBe(403);
    const created = await post(
      tokens.POST,
      { name: "x", scopes: ["read"] },
      { as: "session" },
    );
    const refused = await api.call(tokenOne.DELETE, {
      method: "DELETE",
      path: "/x",
      params: { id: created.body.id },
      as: "admin",
    });
    expect(refused.status).toBe(403);
    expect(
      (await api.call(tokens.GET, { path: "/tokens", as: "none" })).status,
    ).toBe(401);
  });

  it("gives a read, write or print token the session-only answer, not a missing-scope one", async () => {
    for (const scope of ["read", "write", "print", "admin"] as const) {
      const listed = await api.call(tokens.GET, {
        path: "/tokens",
        as: scope,
      });
      expect(listed.status, scope).toBe(403);
      expect(listed.body.error.details, scope).toEqual({ sessionOnly: true });
      const created = await post(
        tokens.POST,
        { name: "x", scopes: ["read"] },
        { as: scope },
      );
      expect(created.status, scope).toBe(403);
      expect(created.body.error.details, scope).toEqual({ sessionOnly: true });
    }
    const wrong = await api.call(tokens.GET, {
      path: "/tokens",
      authorization:
        "Bearer bdx_00000000_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    });
    expect(wrong.status).toBe(401);
  });

  it("validates the request", async () => {
    for (const body of [
      { name: "", scopes: ["read"] },
      { name: "x", scopes: [] },
      { name: "x", scopes: ["root"] },
      { name: "x", scopes: ["read"], expiresAt: "2001-01-01T00:00:00Z" },
      { name: "x", scopes: ["read"], expiresAt: "tomorrow" },
      { name: "x", scopes: ["read"], colour: 1 },
    ]) {
      const answer = await post(tokens.POST, body, { as: "session" });
      expect(answer.status, JSON.stringify(body)).toBe(400);
    }
  });

  it("answers 404 when revoking another user's or an unknown token", async () => {
    const other = await makeUser(t.db);
    const { createApiToken } = await import("@/server/auth/api-tokens");
    const theirs = await createApiToken(t.db, other.id, {
      name: "theirs",
      scopes: ["read"],
    });
    expect(
      (
        await api.call(tokenOne.DELETE, {
          method: "DELETE",
          path: "/x",
          params: { id: theirs.id },
          as: "session",
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await api.call(tokenOne.DELETE, {
          method: "DELETE",
          path: "/x",
          params: { id: "nope" },
          as: "session",
        })
      ).status,
    ).toBe(404);
  });
});

describe("GET /export", () => {
  async function seed() {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const drawer = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer, left",
    });
    const screw = await createItem(
      t.db,
      {
        kind: "part",
        name: "Hex screw",
        spec: "M3 x 8",
        category: "Fasteners",
        tags: ["steel", "m3"],
        minQty: 5,
        placement: { locationId: shelf.id, quantity: 12 },
        supplier: {
          supplier: "Example Store",
          url: "https://store.example.com/p/screw",
          packQty: 100,
          priceMinor: 499,
          currency: "eur",
          productCode: "AB012",
        },
      },
      "user:test",
    );
    const { assignLocation } = await import("@/server/services/stock");
    await assignLocation(t.db, screw.id, drawer.id);
    await createItem(
      t.db,
      { kind: "tool", name: '=HYPERLINK("x")' },
      "user:test",
    );
    const old = await createItem(
      t.db,
      { kind: "part", name: "Old thing" },
      "user:test",
    );
    await archiveItem(t.db, old.id);
    return { screw };
  }

  it("exports every item with its stock and supplier links as JSON, archived ones included", async () => {
    const { screw } = await seed();
    const answer = await api.call(exportRoute.GET, {
      path: "/export?format=json",
      as: "read",
    });
    expect(answer.status).toBe(200);
    expect(answer.body.count).toBe(3);
    expect(answer.body.exportedAt).toMatch(/^\d{4}-/);
    const row = answer.body.items.find(
      (i: { id: string }) => i.id === screw.id,
    );
    expect(row).toMatchObject({
      name: "Hex screw",
      quantity: 12,
      tags: ["steel", "m3"],
      supplierLinks: [
        {
          supplier: "Example Store",
          packQty: 100,
          priceMinor: 499,
          currency: "EUR",
          productCode: "AB012",
        },
      ],
    });
    expect(
      row.stock.map((s: { path: string; quantity: number }) => [
        s.path,
        s.quantity,
      ]),
    ).toEqual([
      ["Shelf A", 12],
      ["Drawer, left", 0],
    ]);
    expect(
      answer.body.items.some(
        (i: { archivedAt: string | null }) => i.archivedAt,
      ),
    ).toBe(true);
    expect(
      (await api.call(exportRoute.GET, { path: "/export", as: "read" })).body
        .count,
    ).toBe(3);
  });

  it("carries each item's chosen picture in the JSON, and none in the CSV", async () => {
    const { screw } = await seed();
    const choice = { source: "none" } as const;
    await updateItem(t.db, screw.id, { pictureChoice: choice });
    const json = await api.call(exportRoute.GET, {
      path: "/export?format=json",
      as: "read",
    });
    const rows = json.body.items as { id: string; pictureChoice: unknown }[];
    expect(rows.find((i) => i.id === screw.id)?.pictureChoice).toEqual(choice);
    expect(
      rows.filter((i) => i.id !== screw.id).map((i) => i.pictureChoice),
    ).toEqual([null, null]);
    const csv = await api.call(exportRoute.GET, {
      path: "/export?format=csv",
      as: "read",
    });
    expect(csv.text.split("\r\n")[0]).not.toMatch(/picture/i);
  });

  it("exports CSV with one row per item and place, quoted and safe to open in a spreadsheet", async () => {
    await seed();
    const answer = await api.call(exportRoute.GET, {
      path: "/export?format=csv",
      as: "read",
    });
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toMatch(/^text\/csv/);
    expect(answer.headers.get("content-disposition")).toMatch(
      /^attachment; filename="bindex-export-\d{4}-\d\d-\d\d\.csv"$/,
    );
    const lines = answer.text.trimEnd().split("\r\n");
    expect(lines[0]).toBe(
      "code,name,kind,spec,material,category,brand,unit,tags,min_qty,total_quantity,state,archived,location_code,location_path,location_quantity,supplier,supplier_product_code,supplier_url,pack_qty,price_minor,currency,min_qty_in_force",
    );
    expect(lines).toHaveLength(1 + 2 + 1 + 1);
    expect(answer.text).toContain('"Drawer, left"');
    expect(answer.text).toContain("steel; m3");
    expect(answer.text).toContain(
      "Example Store,AB012,https://store.example.com/p/screw,100,499,EUR",
    );
    expect(answer.text).not.toMatch(/(^|,)=HYPERLINK/m);
    expect(answer.text).toContain("'=HYPERLINK");
  });

  it("ends each CSV row with the minimum in force and keeps every other column where it was", async () => {
    await seed();
    const plain = (
      await api.call(exportRoute.GET, {
        path: "/export?format=csv",
        as: "read",
      })
    ).text
      .trimEnd()
      .split("\r\n");
    try {
      await setDefaultMinQty(t.db, 10);
      const withDefault = (
        await api.call(exportRoute.GET, {
          path: "/export?format=csv",
          as: "read",
        })
      ).text
        .trimEnd()
        .split("\r\n");
      const cells = (line: string) => line.slice(line.lastIndexOf(",") + 1);
      const withoutLast = (line: string) =>
        line.slice(0, line.lastIndexOf(","));
      expect(withDefault).toHaveLength(plain.length);
      // Every column but the last is where it was: only a part that follows
      // the default changes (its state), and its own minimum column stays empty.
      for (const [index, line] of plain.entries()) {
        if (index === 0) continue;
        const now = withDefault[index] as string;
        const own =
          line.startsWith("Hex screw") || line.includes(",Hex screw,");
        if (own) expect(withoutLast(now)).toBe(withoutLast(line));
      }
      const hex = withDefault.filter((l) => l.includes(",Hex screw,"));
      expect(hex).toHaveLength(2);
      expect(hex.map(cells)).toEqual(["5", "5"]);
      const tool = withDefault.find((l) => l.includes("HYPERLINK")) as string;
      expect(cells(tool)).toBe("");
      const old = withDefault.find((l) => l.includes(",Old thing,")) as string;
      expect(cells(old)).toBe("10");
      expect(plain.find((l) => l.includes(",Old thing,"))?.endsWith(",")).toBe(
        true,
      );
    } finally {
      await clearSetting(t.db, "defaultMinQty");
    }
  });

  it("validates the format and needs the read scope", async () => {
    expect(
      (await api.call(exportRoute.GET, { path: "/export?format=xml" })).status,
    ).toBe(400);
    expect(
      (await api.call(exportRoute.GET, { path: "/export", as: "print" }))
        .status,
    ).toBe(403);
    expect(
      (await api.call(exportRoute.GET, { path: "/export", as: "none" })).status,
    ).toBe(401);
  });

  it("exports an empty inventory", async () => {
    expect(
      (await api.call(exportRoute.GET, { path: "/export" })).body,
    ).toMatchObject({ count: 0, items: [] });
    const csv = await api.call(exportRoute.GET, { path: "/export?format=csv" });
    expect(csv.text.trimEnd().split("\r\n")).toHaveLength(1);
  });
});
