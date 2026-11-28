import { beforeEach, describe, expect, it, vi } from "vitest";

// An item read that can be made to fail on its nth call: the take's own reads are the 1st (before) and the 2nd (the answer).
const failing = vi.hoisted(() => ({ on: -1, calls: 0 }));
vi.mock("@/server/services/items", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/services/items")>();
  return {
    ...real,
    getItem: async (...args: Parameters<typeof real.getItem>) => {
      failing.calls += 1;
      if (failing.calls === failing.on) {
        throw new Error("connection terminated unexpectedly");
      }
      return real.getItem(...args);
    },
  };
});

import { runAction } from "@/server/actions";
import { createItem } from "@/server/services/items";
import { createBox } from "@/server/services/locations";
import { listMovements } from "@/server/services/stock";
import { addSupplierLink } from "@/server/services/suppliers";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { lookupHandler, takeOutHandler } from "./handlers";
import { lookupSchema, takeOutSchema } from "./schemas";

const t = setupTestDb();
const actor = "user:test";
const user = { id: "11111111-1111-4111-8111-111111111111", username: "owner" };
const signedIn = {
  requireUser: async () => user,
  getDb: () => t.db,
  log: () => undefined,
};

beforeEach(async () => {
  await resetData(t.db);
  failing.on = -1;
  failing.calls = 0;
});

async function world() {
  const { compartments } = await createBox(t.db, {
    name: "Box 01",
    rows: 2,
    cols: 2,
  });
  const [a1, b1] = compartments;
  if (!a1 || !b1) throw new Error("no compartments");
  const insert = await createItem(
    t.db,
    {
      kind: "part",
      name: "Heat-set insert",
      spec: "M3×5×4",
      placement: { locationId: b1.id, quantity: 132 },
    },
    actor,
  );
  await addSupplierLink(t.db, insert.id, {
    supplier: "Bambu Lab",
    productCode: "AB012",
    url: "https://store.example.com/products/insert",
    packQty: 20,
  } as never);
  const cutters = await createItem(
    t.db,
    {
      kind: "tool",
      name: "Flush cutters",
      placement: { locationId: a1.id, quantity: 3 },
    },
    actor,
  );
  return { insert, cutters };
}

const removed = async (itemId: string) =>
  (await listMovements(t.db, { itemId })).movements.filter(
    (m) => m.delta === -1,
  ).length;

const take = (text: string, key: string) =>
  runAction(takeOutSchema, { text, key }, takeOutHandler, signedIn);

describe("a take is one transaction (F3)", () => {
  it("an error after the stock change leaves nothing removed, so the error answer is true", async () => {
    const { insert } = await world();
    const text = `https://bindex.example.com/I/${insert.code}`;
    failing.on = 2;
    const first = await take(text, "first-try-0001");
    expect(first.ok).toBe(false);
    if (!first.ok) expect(first.error.code).toBe("internal_error");
    expect(await removed(insert.id)).toBe(0);
    // The retry (with the kept key, or a new one) removes exactly one part.
    failing.on = -1;
    const again = await take(text, "first-try-0001");
    expect(again.ok).toBe(true);
    expect(await removed(insert.id)).toBe(1);
    const third = await take(text, "first-try-0001");
    expect(third.ok).toBe(true);
    expect(await removed(insert.id)).toBe(1);
  });

  it("after an error answer a new key removes one part, not two", async () => {
    const { insert } = await world();
    const text = String(insert.code);
    failing.on = 2;
    expect((await take(text, "first-try-0002")).ok).toBe(false);
    failing.on = -1;
    expect((await take(text, "second-try-002")).ok).toBe(true);
    expect(await removed(insert.id)).toBe(1);
  });

  it("two requests with one key at the same time remove one part, and both are answered with the take", async () => {
    const { insert } = await world();
    const text = String(insert.code);
    const [a, b] = await Promise.all([
      take(text, "together-00001"),
      take(text, "together-00001"),
    ]);
    expect(a.ok && b.ok).toBe(true);
    expect(await removed(insert.id)).toBe(1);
  });
});

describe("Take out takes only on an identity (F5)", () => {
  it.each([
    "https://shop.example.com/p/flush-cutters",
    "cutters",
    "FLUSH CUTTERS 5IN",
    "Flush cutters",
    "https://supplier.example.com/products/AB012",
  ])("%s: removes nothing and answers with the matches", async (text) => {
    const { insert, cutters } = await world();
    const result = await take(text, "loose-match-001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.kind).toBe("other");
    if (result.data.kind !== "other") return;
    expect(result.data.lookup.kind).toBe("matches");
    expect(await removed(insert.id)).toBe(0);
    expect(await removed(cutters.id)).toBe(0);
  });

  it("lists the one item a name found, for the person to choose", async () => {
    const { cutters } = await world();
    const result = await takeOutHandler(
      takeOutSchema.parse({ text: "Flush cutters", key: "loose-0000002" }),
      { db: t.db, actor },
    );
    if (result.kind !== "other" || result.lookup.kind !== "matches") {
      throw new Error("expected the matches to choose from");
    }
    expect(result.lookup.total).toBe(1);
    expect(result.lookup.items.map((item) => item.id)).toEqual([cutters.id]);
  });

  it.each([
    "AB012",
    "ab012",
  ])("%s: a product code that exactly one item carries is an identity and takes one", async (text) => {
    const { insert } = await world();
    const result = await take(text, "product-code-01");
    expect(result.ok && result.data.kind).toBe("taken");
    expect(await removed(insert.id)).toBe(1);
  });

  it("a Bindex label takes one", async () => {
    const { cutters } = await world();
    const result = await take(
      `https://bindex.example.com/I/${cutters.code}`,
      "bindex-code-01",
    );
    expect(result.ok && result.data.kind).toBe("taken");
    expect(await removed(cutters.id)).toBe(1);
  });

  it("an address on any host that ends /I/ and one of your codes is a Bindex label link, so labels printed under an older address keep working (N5)", async () => {
    const { cutters } = await world();
    const result = await take(
      `https://old-address.example.net/I/${cutters.code}`,
      "other-host-01",
    );
    expect(result.ok && result.data.kind).toBe("taken");
    expect(await removed(cutters.id)).toBe(1);
    // An address of another site that is not shaped like that is no label.
    const shop = await take(
      `https://old-address.example.net/p/${cutters.code}`,
      "other-host-02",
    );
    expect(shop.ok && shop.data.kind).toBe("other");
    expect(await removed(cutters.id)).toBe(1);
  });

  it("Look up may still open a single loose match: opening a sheet changes nothing", async () => {
    const { cutters } = await world();
    const found = await lookupHandler(
      lookupSchema.parse({ text: "cutters", mode: "look" }),
      { db: t.db, actor },
    );
    expect(found.kind).toBe("item");
    expect(await removed(cutters.id)).toBe(0);
  });

  it("Count never changes stock for a loose match: it only names the line of a check, or says there is none", async () => {
    const { cutters, insert } = await world();
    const found = await lookupHandler(
      lookupSchema.parse({ text: "cutters", mode: "count" }),
      { db: t.db, actor },
    );
    expect(["count-line", "no-check"]).toContain(found.kind);
    expect(await removed(cutters.id)).toBe(0);
    expect(await removed(insert.id)).toBe(0);
  });
});
