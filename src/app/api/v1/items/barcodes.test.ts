import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { itemBarcodes, items } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { createApiFixtures } from "@/server/http/test-harness";
import { rememberBarcode } from "@/server/services/barcodes";
import { archiveItem, createItem } from "@/server/services/items";
import { createLocation } from "@/server/services/locations";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser } from "../../../../../test/helpers/factories";
import * as barcodeOne from "./[idOrCode]/barcodes/[barcodeId]/route";
import * as barcodes from "./[idOrCode]/barcodes/route";
import * as one from "./[idOrCode]/route";
import * as collection from "./route";

/** The barcode routes of an item (design-spec amendment 45). Every number is made up. */

vi.mock("next/server", () => ({ connection: async () => {} }));
const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

const t = setupTestDb();
let api: Awaited<ReturnType<typeof createApiFixtures>>;
let insert: Awaited<ReturnType<typeof createItem>>;
let nut: Awaited<ReturnType<typeof createItem>>;

beforeEach(async () => {
  await resetData(t.db);
  holder.db = t.db as Database;
  api = await createApiFixtures(t.db, (await makeUser(t.db)).id);
  const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf A" });
  insert = await createItem(
    t.db,
    {
      kind: "part",
      name: "Heat-set insert",
      spec: "M3×5×4",
      placement: { locationId: shelf.id, quantity: 132 },
    },
    "user:test",
  );
  nut = await createItem(
    t.db,
    {
      kind: "part",
      name: "Hex nut",
      spec: "M3",
      placement: { locationId: shelf.id, quantity: 10 },
    },
    "user:test",
  );
});

const list = (idOrCode: string, as: "read" | "write" | "admin" = "read") =>
  api.call(barcodes.GET, {
    path: `/items/${idOrCode}/barcodes`,
    params: { idOrCode },
    as,
  });
const remember = (
  idOrCode: string,
  body: unknown,
  as: "read" | "write" | "admin" = "write",
) =>
  api.call(barcodes.POST, {
    method: "POST",
    path: `/items/${idOrCode}/barcodes`,
    params: { idOrCode },
    body,
    as,
  });
const forget = (
  idOrCode: string,
  barcodeId: string,
  as: "read" | "write" | "admin" = "write",
) =>
  api.call(barcodeOne.DELETE, {
    method: "DELETE",
    path: `/items/${idOrCode}/barcodes/${barcodeId}`,
    params: { idOrCode, barcodeId },
    as,
  });

const ZERO = "00000000-0000-4000-8000-000000000000";

describe("POST /items/{idOrCode}/barcodes", () => {
  it("remembers a barcode with source api: 201 and added true", async () => {
    const answer = await remember(insert.code ?? "", { text: "5012345678900" });
    expect(answer.status, answer.text).toBe(201);
    expect(answer.body).toEqual({
      barcode: {
        id: expect.any(String),
        text: "5012345678900",
        key: "05012345678900",
        gtin: true,
        source: "api",
        createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
        alsoOn: [],
      },
      added: true,
    });
    expect(answer.body.barcode).not.toHaveProperty("itemId");
  });

  it("answers 200 with added false when the item already carries it, in any written form", async () => {
    await remember(insert.id, { text: "012345678905" });
    const again = await remember(insert.code ?? "", { text: "0012345678905" });
    expect(again.status).toBe(200);
    expect(again.body.added).toBe(false);
    expect(again.body.barcode.text).toBe("012345678905");
  });

  it("lists the other items that carry it as alsoOn, and that is not an error", async () => {
    await remember(insert.id, { text: "5012345678917" });
    const second = await remember(nut.id, { text: "5012345678917" });
    expect(second.status).toBe(201);
    expect(second.body.barcode.alsoOn).toEqual([
      {
        id: insert.id,
        code: insert.code,
        name: "Heat-set insert",
        spec: "M3×5×4",
      },
    ]);
  });

  it("refuses what cannot be a barcode with 400, the sentence and the reason", async () => {
    const answer = await remember(insert.id, { text: "7K2Q9X" });
    expect(answer.status).toBe(400);
    expect(answer.body.error.message).toBe(
      "That reads as a Bindex code, so a scan would take it for a label. Bindex cannot remember it as a barcode.",
    );
    expect(answer.body.error.details).toMatchObject({
      field: "text",
      reason: "label",
    });
    expect((await t.db.select().from(itemBarcodes)).length).toBe(0);
  });

  it("refuses an unknown field, a missing text and a text that is not a string", async () => {
    expect(
      (await remember(insert.id, { text: "5012345678900", x: 1 })).status,
    ).toBe(400);
    expect((await remember(insert.id, {})).status).toBe(400);
    expect((await remember(insert.id, { text: 5012345678900 })).status).toBe(
      400,
    );
  });

  it("answers 404 for an unknown item, by code or by id", async () => {
    expect((await remember("ZZZZ22", { text: "5012345678900" })).status).toBe(
      404,
    );
    expect((await remember(ZERO, { text: "5012345678900" })).status).toBe(404);
  });

  it("answers 409 for an archived item, and at 20 barcodes", async () => {
    await archiveItem(t.db, nut.id);
    const archived = await remember(nut.id, { text: "5012345678900" });
    expect(archived.status).toBe(409);
    expect(archived.body.error.message).toBe(
      "Hex nut M3 is archived. Restore it before adding a barcode.",
    );
    for (let i = 0; i < 20; i += 1) {
      await rememberBarcode(t.db, {
        itemId: insert.id,
        text: `PK-${1000 + i}-X`,
        source: "api",
      });
    }
    const full = await remember(insert.id, { text: "5012345678900" });
    expect(full.status).toBe(409);
    expect(full.body.error.message).toBe(
      "Heat-set insert M3×5×4 already has 20 barcodes. Remove one before adding another.",
    );
  });

  it("needs the write scope: a read token cannot remember a barcode", async () => {
    const answer = await remember(insert.id, { text: "5012345678900" }, "read");
    expect(answer.status).toBe(403);
    expect((await t.db.select().from(itemBarcodes)).length).toBe(0);
  });
});

describe("GET /items/{idOrCode}/barcodes", () => {
  it("lists an item's barcodes oldest first, for a read token", async () => {
    await remember(insert.id, { text: "5012345678900" });
    await remember(insert.id, { text: "BX-4417-M3" });
    await remember(nut.id, { text: "5012345678900" });
    const answer = await list(insert.code ?? "");
    expect(answer.status).toBe(200);
    expect(answer.body.barcodes.map((b: { text: string }) => b.text)).toEqual([
      "5012345678900",
      "BX-4417-M3",
    ]);
    expect(answer.body.barcodes[0].alsoOn).toEqual([
      { id: nut.id, code: nut.code, name: "Hex nut", spec: "M3" },
    ]);
    expect(answer.body.barcodes[1]).toMatchObject({
      gtin: false,
      key: "BX-4417-M3",
    });
  });

  it("answers 404 for an unknown item", async () => {
    expect((await list("ZZZZ22")).status).toBe(404);
  });
});

describe("DELETE /items/{idOrCode}/barcodes/{barcodeId}", () => {
  it("forgets one and answers with the one removed, so a client can put it back", async () => {
    const made = await remember(insert.id, { text: "5012345678900" });
    const answer = await forget(insert.code ?? "", made.body.barcode.id);
    expect(answer.status).toBe(200);
    expect(answer.body.barcode).toMatchObject({
      id: made.body.barcode.id,
      text: "5012345678900",
      source: "api",
    });
    expect((await list(insert.id)).body.barcodes).toEqual([]);
    const back = await remember(insert.id, { text: answer.body.barcode.text });
    expect(back.status).toBe(201);
  });

  it("answers 404 when the item does not carry it: another item's, one already gone, a non-id", async () => {
    const made = await remember(insert.id, { text: "5012345678900" });
    expect((await forget(nut.id, made.body.barcode.id)).status).toBe(404);
    expect((await forget(insert.id, ZERO)).status).toBe(404);
    expect((await forget(insert.id, "not-an-id")).status).toBe(404);
    expect((await list(insert.id)).body.barcodes).toHaveLength(1);
  });

  it("works on an archived item (its barcodes may still be removed)", async () => {
    const made = await remember(insert.id, { text: "5012345678900" });
    await archiveItem(t.db, insert.id);
    expect((await forget(insert.id, made.body.barcode.id)).status).toBe(200);
  });

  it("needs the write scope: a read token cannot forget a barcode", async () => {
    const made = await remember(insert.id, { text: "5012345678900" });
    const answer = await forget(insert.id, made.body.barcode.id, "read");
    expect(answer.status).toBe(403);
    expect(await t.db.select().from(itemBarcodes)).toHaveLength(1);
  });
});

describe("what the other item routes say about barcodes", () => {
  it("GET /items/{idOrCode} carries the barcodes, oldest first", async () => {
    await remember(insert.id, { text: "5012345678900" });
    await remember(insert.id, { text: "012345678905" });
    const answer = await api.call(one.GET, {
      path: `/items/${insert.code}`,
      params: { idOrCode: insert.code ?? "" },
      as: "read",
    });
    expect(answer.body.barcodes).toEqual([
      expect.objectContaining({
        text: "5012345678900",
        key: "05012345678900",
        gtin: true,
        source: "api",
      }),
      expect.objectContaining({ text: "012345678905", key: "00012345678905" }),
    ]);
  });

  it("POST /items refuses a barcodes field as unknown, and makes nothing", async () => {
    const before = (await t.db.select().from(items)).length;
    const answer = await api.call(collection.POST, {
      method: "POST",
      path: "/items",
      body: { kind: "part", name: "Washer", barcodes: ["5012345678900"] },
    });
    expect(answer.status).toBe(400);
    expect((await t.db.select().from(items)).length).toBe(before);
  });

  it("PATCH /items/{idOrCode} refuses a barcodes field as unknown", async () => {
    const answer = await api.call(one.PATCH, {
      method: "PATCH",
      path: `/items/${insert.id}`,
      params: { idOrCode: insert.id },
      body: { barcodes: ["5012345678900"] },
    });
    expect(answer.status).toBe(400);
  });

  it("GET /items?q= finds a remembered barcode, as match barcode, in any written form", async () => {
    await remember(insert.id, { text: "012345678905" });
    const answer = await api.call(collection.GET, {
      path: "/items?q=0012345678905",
      as: "read",
    });
    expect(answer.body.items).toHaveLength(1);
    expect(answer.body.items[0]).toMatchObject({
      id: insert.id,
      match: "barcode",
    });
  });

  it("GET /export JSON carries each item's barcodes", async () => {
    const exported = await import("../export/route");
    await remember(insert.id, { text: "5012345678900" });
    const answer = await api.call(exported.GET, {
      path: "/export?format=json",
      as: "read",
    });
    expect(answer.status).toBe(200);
    const rows = answer.body.items as {
      id: string;
      barcodes: { text: string }[];
    }[];
    const row = rows.find((r) => r.id === insert.id);
    expect(row?.barcodes.map((b) => b.text)).toEqual(["5012345678900"]);
    expect(rows.find((r) => r.id === nut.id)?.barcodes).toEqual([]);
  });

  it("deleting an item takes its barcodes (the cascade)", async () => {
    const lone = await createItem(
      t.db,
      { kind: "part", name: "Lone" },
      "user:test",
    );
    await remember(lone.id, { text: "5012345678900" });
    await api.call(one.DELETE, {
      method: "DELETE",
      path: `/items/${lone.id}`,
      params: { idOrCode: lone.id },
    });
    expect(
      await t.db
        .select()
        .from(itemBarcodes)
        .where(eq(itemBarcodes.itemId, lone.id)),
    ).toEqual([]);
  });
});
