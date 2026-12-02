import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/server/db/types";
import { createApiFixtures } from "@/server/http/test-harness";
import { createLocation } from "@/server/services/locations";
import { setDefaultMinQty } from "@/server/services/minimum";
import { clearSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser } from "../../../../../test/helpers/factories";
import * as adjust from "../stock/adjust/route";
import * as supplierLink from "../supplier-links/[id]/route";
import * as archive from "./[idOrCode]/archive/route";
import * as movements from "./[idOrCode]/movements/route";
import * as one from "./[idOrCode]/route";
import * as supplierLinks from "./[idOrCode]/supplier-links/route";
import * as unarchive from "./[idOrCode]/unarchive/route";
import * as collection from "./route";

vi.mock("next/server", () => ({ connection: async () => {} }));
const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

const t = setupTestDb();
let api: Awaited<ReturnType<typeof createApiFixtures>>;
let shelf: { id: string; code: string | null };

beforeEach(async () => {
  await resetData(t.db);
  holder.db = t.db as Database;
  api = await createApiFixtures(t.db, (await makeUser(t.db)).id);
  shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf A" });
});

async function createItem(body: Record<string, unknown>) {
  const answer = await api.call(collection.POST, {
    method: "POST",
    path: "/items",
    body,
  });
  expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  return answer.body;
}

describe("POST /items", () => {
  it("creates an item with a placement and a supplier link", async () => {
    const item = await createItem({
      kind: "part",
      name: "Hex screw",
      spec: "M3 x 8",
      minQty: 10,
      tags: ["fastener"],
      placement: { locationId: shelf.id, quantity: 25 },
      supplier: {
        supplier: "Example Store",
        url: "https://store.example.com/products/m3-screw",
        packQty: 100,
      },
    });
    expect(item).toMatchObject({
      name: "Hex screw",
      // Sent as "M3 x 8"; kept with the multiplication sign.
      spec: "M3×8",
      quantity: 25,
      state: "ok",
      tags: ["fastener"],
      stock: [{ locationId: shelf.id, quantity: 25 }],
      supplierLinks: [
        { supplier: "Example Store", packQty: 100, isPrimary: true },
      ],
    });
    expect(item.code).toMatch(/^[0-9A-Z]{6}$/);
    expect(item.createdAt).toMatch(/^\d{4}-\d\d-\d\dT/);
  });

  it("needs the write scope", async () => {
    const answer = await api.call(collection.POST, {
      method: "POST",
      path: "/items",
      body: { kind: "part", name: "x" },
      as: "read",
    });
    expect(answer.status).toBe(403);
  });

  it("rejects an unknown field and a missing name", async () => {
    const unknown = await api.call(collection.POST, {
      method: "POST",
      path: "/items",
      body: { kind: "part", name: "x", colour: "red" },
    });
    expect(unknown.status).toBe(400);
    const missing = await api.call(collection.POST, {
      method: "POST",
      path: "/items",
      body: { kind: "part" },
    });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details.issues[0].path).toBe("name");
  });

  it("answers 404 when the placement's place does not exist", async () => {
    const answer = await api.call(collection.POST, {
      method: "POST",
      path: "/items",
      body: {
        kind: "part",
        name: "x",
        placement: {
          locationId: "11111111-1111-4111-8111-111111111111",
          quantity: 1,
        },
      },
    });
    expect(answer.status).toBe(404);
  });
});

describe("GET /items", () => {
  beforeEach(async () => {
    await createItem({
      kind: "part",
      name: "Brass nut",
      spec: "M4",
      minQty: 5,
      placement: { locationId: shelf.id, quantity: 2 },
    });
    await createItem({
      kind: "part",
      name: "Steel washer",
      placement: { locationId: shelf.id, quantity: 50 },
    });
    await createItem({
      kind: "tool",
      name: "Hex key set",
      placement: { locationId: shelf.id, quantity: 1 },
    });
  });

  it("lists items by name in the standard list body", async () => {
    const answer = await api.call(collection.GET, { path: "/items" });
    expect(answer.status).toBe(200);
    expect(answer.body.nextCursor).toBeNull();
    expect(answer.body.items.map((i: { name: string }) => i.name)).toEqual([
      "Brass nut",
      "Hex key set",
      "Steel washer",
    ]);
  });

  it("searches, filters by kind and state, and reports the match", async () => {
    const search = await api.call(collection.GET, { path: "/items?q=brass" });
    expect(search.body.items).toHaveLength(1);
    expect(search.body.items[0]).toMatchObject({
      name: "Brass nut",
      match: "text",
      state: "low",
    });
    const tools = await api.call(collection.GET, { path: "/items?kind=tool" });
    expect(tools.body.items.map((i: { name: string }) => i.name)).toEqual([
      "Hex key set",
    ]);
    const low = await api.call(collection.GET, { path: "/items?state=low" });
    expect(low.body.items.map((i: { name: string }) => i.name)).toEqual([
      "Brass nut",
    ]);
    const here = await api.call(collection.GET, {
      path: `/items?locationId=${shelf.id}`,
    });
    expect(here.body.items).toHaveLength(3);
  });

  it("carries minQtyInForce beside minQty, and a stored default makes a part with no minimum low", async () => {
    const own = async () =>
      (await api.call(collection.GET, { path: "/items" })).body.items as {
        name: string;
        minQty: number | null;
        minQtyInForce: number | null;
        state: string;
      }[];
    expect(await own()).toMatchObject([
      { name: "Brass nut", minQty: 5, minQtyInForce: 5, state: "low" },
      { name: "Hex key set", minQty: null, minQtyInForce: null, state: "ok" },
      {
        name: "Steel washer",
        minQty: null,
        minQtyInForce: null,
        state: "ok",
      },
    ]);
    try {
      await setDefaultMinQty(t.db, 60);
      expect(await own()).toMatchObject([
        { name: "Brass nut", minQty: 5, minQtyInForce: 5, state: "low" },
        // A tool never takes the default.
        { name: "Hex key set", minQty: null, minQtyInForce: null, state: "ok" },
        {
          name: "Steel washer",
          minQty: null,
          minQtyInForce: 60,
          state: "low",
        },
      ]);
      const low = await api.call(collection.GET, { path: "/items?state=low" });
      expect(low.body.items.map((i: { name: string }) => i.name)).toEqual([
        "Brass nut",
        "Steel washer",
      ]);
      const ok = await api.call(collection.GET, { path: "/items?state=ok" });
      expect(ok.body.items.map((i: { name: string }) => i.name)).toEqual([
        "Hex key set",
      ]);
    } finally {
      await clearSetting(t.db, "defaultMinQty");
    }
  });

  it("filters by a place's short code as well as its id, and answers 404 for an unknown place", async () => {
    expect(shelf.code).toEqual(expect.any(String));
    const byCode = await api.call(collection.GET, {
      path: `/items?locationId=${shelf.code}`,
    });
    expect(byCode.status, JSON.stringify(byCode.body)).toBe(200);
    expect(byCode.body.items).toHaveLength(3);
    const lowercase = await api.call(collection.GET, {
      path: `/items?locationId=${shelf.code?.toLowerCase()}`,
    });
    expect(lowercase.body.items).toHaveLength(3);
    const unknown = await api.call(collection.GET, {
      path: "/items?locationId=ZZZZZZ",
    });
    expect(unknown.status).toBe(404);
  });

  it("pages with limit and cursor", async () => {
    const first = await api.call(collection.GET, { path: "/items?limit=2" });
    expect(first.body.items).toHaveLength(2);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const second = await api.call(collection.GET, {
      path: `/items?limit=2&cursor=${encodeURIComponent(first.body.nextCursor)}`,
    });
    expect(second.body.items.map((i: { name: string }) => i.name)).toEqual([
      "Steel washer",
    ]);
    expect(second.body.nextCursor).toBeNull();
  });

  it("rejects bad parameters with 400", async () => {
    for (const path of [
      "/items?state=bogus",
      "/items?kind=gadget",
      "/items?limit=abc",
      "/items?cursor=zzz",
      "/items?nope=1",
    ]) {
      const answer = await api.call(collection.GET, { path });
      expect(answer.status, path).toBe(400);
      expect(answer.body.error.code).toBe("validation_error");
    }
  });
});

describe("/items/{idOrCode}", () => {
  it("reads an item by id and by short code", async () => {
    const item = await createItem({
      kind: "part",
      name: "Washer",
      placement: { locationId: shelf.id, quantity: 4 },
    });
    for (const idOrCode of [item.id, item.code, item.code.toLowerCase()]) {
      const answer = await api.call(one.GET, {
        path: `/items/${idOrCode}`,
        params: { idOrCode },
      });
      expect(answer.status).toBe(200);
      expect(answer.body.id).toBe(item.id);
      expect(answer.body.stock[0].path).toBe("Shelf A");
    }
  });

  it("carries minQtyInForce, which PATCH refuses to write", async () => {
    const item = await createItem({
      kind: "part",
      name: "Washer",
      placement: { locationId: shelf.id, quantity: 4 },
    });
    const params = { idOrCode: item.id };
    expect(item).toMatchObject({ minQty: null, minQtyInForce: null });
    try {
      await setDefaultMinQty(t.db, 10);
      const read = await api.call(one.GET, { path: "/x", params });
      expect(read.body).toMatchObject({
        minQty: null,
        minQtyInForce: 10,
        state: "low",
      });
      const patched = await api.call(one.PATCH, {
        method: "PATCH",
        path: "/x",
        params,
        body: { minQty: 3 },
      });
      expect(patched.body).toMatchObject({
        minQty: 3,
        minQtyInForce: 3,
        state: "ok",
      });
    } finally {
      await clearSetting(t.db, "defaultMinQty");
    }
    const refused = await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      params,
      body: { minQtyInForce: 5 },
    });
    expect(refused.status).toBe(400);
  });

  it("answers 404 for an unknown id or code", async () => {
    const answer = await api.call(one.GET, {
      path: "/items/ZZZZZZ",
      params: { idOrCode: "ZZZZZZ" },
    });
    expect(answer.status).toBe(404);
    expect(answer.body.error.code).toBe("not_found");
  });

  it("edits fields with PATCH and refuses unknown ones", async () => {
    const item = await createItem({ kind: "part", name: "Washer" });
    const params = { idOrCode: item.id };
    const ok = await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      params,
      body: { name: "Flat washer", minQty: 3, notes: null },
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ name: "Flat washer", minQty: 3 });
    const bad = await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      params,
      body: { quantity: 3 },
    });
    expect(bad.status).toBe(400);
    const readOnly = await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      params,
      body: { name: "x" },
      as: "read",
    });
    expect(readOnly.status).toBe(403);
  });

  it("archives and unarchives; archived items leave the default list", async () => {
    const item = await createItem({ kind: "part", name: "Washer" });
    const params = { idOrCode: item.id };
    const archived = await api.call(archive.POST, {
      method: "POST",
      path: "/x",
      params,
    });
    expect(archived.body.archivedAt).toEqual(expect.any(String));
    const list = await api.call(collection.GET, { path: "/items" });
    expect(list.body.items).toHaveLength(0);
    const withArchived = await api.call(collection.GET, {
      path: "/items?includeArchived=true",
    });
    expect(withArchived.body.items).toHaveLength(1);
    const back = await api.call(unarchive.POST, {
      method: "POST",
      path: "/x",
      params,
    });
    expect(back.body.archivedAt).toBeNull();
  });

  it("deletes an item with no history and refuses one with history", async () => {
    const empty = await createItem({ kind: "part", name: "Never used" });
    const deleted = await api.call(one.DELETE, {
      method: "DELETE",
      path: "/x",
      params: { idOrCode: empty.id },
    });
    expect(deleted.body).toEqual({ deleted: true });
    expect(
      (await api.call(one.GET, { path: "/x", params: { idOrCode: empty.id } }))
        .status,
    ).toBe(404);

    const used = await createItem({
      kind: "part",
      name: "Used",
      placement: { locationId: shelf.id, quantity: 3 },
    });
    const refused = await api.call(one.DELETE, {
      method: "DELETE",
      path: "/x",
      params: { idOrCode: used.id },
    });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("conflict");
  });
});

describe("GET /items/{idOrCode}/movements", () => {
  it("lists the ledger newest first with a cursor", async () => {
    const item = await createItem({
      kind: "part",
      name: "Washer",
      placement: { locationId: shelf.id, quantity: 10 },
    });
    for (const delta of [-1, -2]) {
      const answer = await api.call(adjust.POST, {
        method: "POST",
        path: "/stock/adjust",
        body: { itemId: item.id, delta, reason: "consume" },
      });
      expect(answer.status).toBe(201);
    }
    const params = { idOrCode: item.code };
    const first = await api.call(movements.GET, { path: "/x?limit=2", params });
    expect(first.body.items.map((m: { delta: number }) => m.delta)).toEqual([
      -2, -1,
    ]);
    expect(first.body.items[0]).toMatchObject({
      reason: "consume",
      locationPath: "Shelf A",
      actor: expect.stringMatching(/^token:/),
    });
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const second = await api.call(movements.GET, { path: "/x", params });
    expect(second.body.items).toHaveLength(3);
    const rest = await api.call(movements.GET, {
      path: `/x?limit=2&cursor=${first.body.nextCursor}`,
      params,
    });
    expect(rest.body.items.map((m: { delta: number }) => m.delta)).toEqual([
      10,
    ]);
    expect(rest.body.nextCursor).toBeNull();
  });
});

describe("supplier links", () => {
  it("adds, edits and removes a link", async () => {
    const item = await createItem({ kind: "part", name: "Washer" });
    const added = await api.call(supplierLinks.POST, {
      method: "POST",
      path: "/x",
      params: { idOrCode: item.code },
      body: {
        supplier: "Example Store",
        url: "https://store.example.com/p/washer",
        packQty: 50,
      },
    });
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({
      itemId: item.id,
      isPrimary: true,
      packQty: 50,
    });
    const id = added.body.id;

    const patched = await api.call(supplierLink.PATCH, {
      method: "PATCH",
      path: "/x",
      params: { id },
      body: { priceMinor: 450, currency: "eur" },
    });
    expect(patched.body).toMatchObject({ priceMinor: 450, currency: "EUR" });
    const unknown = await api.call(supplierLink.PATCH, {
      method: "PATCH",
      path: "/x",
      params: { id },
      body: { colour: 1 },
    });
    expect(unknown.status).toBe(400);

    const gone = await api.call(supplierLink.DELETE, {
      method: "DELETE",
      path: "/x",
      params: { id },
    });
    expect(gone.body).toEqual({ deleted: true });
    const again = await api.call(supplierLink.DELETE, {
      method: "DELETE",
      path: "/x",
      params: { id },
    });
    expect(again.status).toBe(404);
    const malformed = await api.call(supplierLink.DELETE, {
      method: "DELETE",
      path: "/x",
      params: { id: "nope" },
    });
    expect(malformed.status).toBe(404);
  });

  it("answers 400 for an invalid link URL and 404 for an unknown item", async () => {
    const item = await createItem({ kind: "part", name: "Washer" });
    const bad = await api.call(supplierLinks.POST, {
      method: "POST",
      path: "/x",
      params: { idOrCode: item.id },
      body: { url: "not a url" },
    });
    expect(bad.status).toBe(400);
    const missing = await api.call(supplierLinks.POST, {
      method: "POST",
      path: "/x",
      params: { idOrCode: "ZZZZZZ" },
      body: { url: "https://store.example.com/p/x" },
    });
    expect(missing.status).toBe(404);
  });
});

describe("a chosen picture", () => {
  const drawing = {
    type: "insert",
    thread: "M2",
    length: 3,
    outerDiameter: 4,
    material: "brass",
  };
  const patch = (id: string, body: Record<string, unknown>) =>
    api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      params: { idOrCode: id },
      body,
    });

  it("is null in a created item, in the list and in a read of one", async () => {
    const item = await createItem({
      kind: "part",
      name: "Hex nut",
      spec: "M4",
    });
    expect(item.pictureChoice).toBeNull();
    const list = await api.call(collection.GET, { path: "/items" });
    expect(
      list.body.items.map(
        (row: { pictureChoice: unknown }) => row.pictureChoice,
      ),
    ).toEqual([null]);
    const read = await api.call(one.GET, {
      path: "/x",
      params: { idOrCode: item.id },
    });
    expect(read.body.pictureChoice).toBeNull();
  });

  it("is created with a drawing and answered in 201", async () => {
    const item = await createItem({
      kind: "part",
      name: "Heat-set insert",
      spec: "M2×4×3",
      pictureChoice: { source: "drawing", drawing },
    });
    expect(item.pictureChoice).toEqual({ source: "drawing", drawing });
    const list = await api.call(collection.GET, { path: "/items" });
    expect(list.body.items[0].pictureChoice).toEqual({
      source: "drawing",
      drawing,
    });
  });

  it("is created with a choice of none", async () => {
    const item = await createItem({
      kind: "part",
      name: "Hex nut",
      pictureChoice: { source: "none" },
    });
    expect(item.pictureChoice).toEqual({ source: "none" });
  });

  it("refuses a dowel of 7, naming the field and giving the picture route's message", async () => {
    const answer = await api.call(collection.POST, {
      method: "POST",
      path: "/items",
      body: {
        kind: "part",
        name: "Dowel pin",
        pictureChoice: {
          source: "drawing",
          drawing: {
            type: "dowel",
            thread: null,
            length: 16,
            outerDiameter: 7,
            material: "steel",
          },
        },
      },
    });
    expect(answer.status).toBe(400);
    expect(answer.body.error.details.issues[0]).toMatchObject({
      path: "pictureChoice.drawing.outerDiameter",
      message:
        "The diameter of a dowel pin must be one of 2, 2.5, 3, 4, 5, 6, 8, 10.",
    });
  });

  it("refuses a length that is not on the grid, and says the nearest", async () => {
    const answer = await api.call(collection.POST, {
      method: "POST",
      path: "/items",
      body: {
        kind: "part",
        name: "Heat-set insert",
        pictureChoice: {
          source: "drawing",
          drawing: { ...drawing, length: 3.2 },
        },
      },
    });
    expect(answer.status).toBe(400);
    expect(answer.body.error.details.issues[0]).toMatchObject({
      path: "pictureChoice.drawing.length",
      message:
        "3.2 is not a length Bindex draws for this picture; the nearest it draws is 3.",
    });
  });

  it("refuses text and an unknown source", async () => {
    for (const pictureChoice of ["none", { source: "library" }]) {
      const answer = await api.call(collection.POST, {
        method: "POST",
        path: "/items",
        body: { kind: "part", name: "Hex nut", pictureChoice },
      });
      expect(answer.status).toBe(400);
    }
  });

  it("refuses a tool with a chosen picture", async () => {
    const answer = await api.call(collection.POST, {
      method: "POST",
      path: "/items",
      body: { kind: "tool", name: "Pliers", pictureChoice: { source: "none" } },
    });
    expect(answer.status).toBe(400);
    expect(answer.body.error.details).toMatchObject({ field: "pictureChoice" });
    const part = await createItem({ kind: "part", name: "Hex nut" });
    const patched = await patch(part.id, {
      kind: "tool",
      pictureChoice: { source: "none" },
    });
    expect(patched.status).toBe(400);
  });

  it("PATCH sets, clears and leaves a choice", async () => {
    const item = await createItem({ kind: "part", name: "Heat-set insert" });
    const set = await patch(item.id, {
      pictureChoice: { source: "drawing", drawing },
    });
    expect(set.status).toBe(200);
    expect(set.body.pictureChoice).toEqual({ source: "drawing", drawing });
    const renamed = await patch(item.id, { notes: "x" });
    expect(renamed.body.pictureChoice).toEqual({ source: "drawing", drawing });
    const cleared = await patch(item.id, { pictureChoice: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.pictureChoice).toBeNull();
    const bad = await patch(item.id, {
      pictureChoice: {
        source: "drawing",
        drawing: { ...drawing, outerDiameter: 50 },
      },
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.issues[0].path).toBe(
      "pictureChoice.drawing.outerDiameter",
    );
  });

  it("PATCH making a part a tool clears its choice", async () => {
    const item = await createItem({
      kind: "part",
      name: "Heat-set insert",
      pictureChoice: { source: "drawing", drawing },
    });
    const patched = await patch(item.id, { kind: "tool" });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ kind: "tool", pictureChoice: null });
  });
});
