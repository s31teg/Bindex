import { eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { setupTestDb } from "../../../test/helpers/db";
import { makeItem } from "../../../test/helpers/factories";
import { pgErrorInfo } from "../errors";
import { itemBarcodes, items } from "./schema";

const t = setupTestDb();

async function expectConstraint(
  promise: PromiseLike<unknown>,
  constraint: string,
) {
  let error: unknown;
  try {
    await promise;
  } catch (caught) {
    error = caught;
  }
  expect(error, `expected ${constraint} to reject the statement`).toBeDefined();
  expect(pgErrorInfo(error)?.constraint).toBe(constraint);
}

// Made-up numbers (design-spec amendment 45).
const row = (itemId: string, key = "05012345678900") => ({
  itemId,
  key,
  text: "5012345678900",
  source: "scan" as const,
});

describe("item_barcodes", () => {
  it("stores a barcode with an id and a creation time", async () => {
    const item = await makeItem(t.db);
    const [stored] = await t.db
      .insert(itemBarcodes)
      .values(row(item.id))
      .returning();
    expect(stored?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(stored?.createdAt).toBeInstanceOf(Date);
    expect(stored?.key).toBe("05012345678900");
  });

  it("accepts the four sources and refuses another", async () => {
    const item = await makeItem(t.db);
    for (const [index, source] of (
      ["scan", "photo", "typed", "api"] as const
    ).entries()) {
      await t.db
        .insert(itemBarcodes)
        .values({ ...row(item.id, `KEY-${index}`), source });
    }
    await expectConstraint(
      t.db
        .insert(itemBarcodes)
        .values({ ...row(item.id, "KEY-SHOP"), source: "shop" as "scan" }),
      "item_barcodes_source_check",
    );
  });

  it("keeps a key of 4 to 64 characters", async () => {
    const item = await makeItem(t.db);
    await t.db.insert(itemBarcodes).values(row(item.id, "ABCD"));
    await t.db.insert(itemBarcodes).values(row(item.id, "A".repeat(64)));
    await expectConstraint(
      t.db.insert(itemBarcodes).values(row(item.id, "ABC")),
      "item_barcodes_key_length",
    );
    await expectConstraint(
      t.db.insert(itemBarcodes).values(row(item.id, "A".repeat(65))),
      "item_barcodes_key_length",
    );
  });

  it("keeps a text of 1 to 200 characters", async () => {
    const item = await makeItem(t.db);
    await t.db
      .insert(itemBarcodes)
      .values({ ...row(item.id, "KEY-ONE"), text: "x" });
    await t.db
      .insert(itemBarcodes)
      .values({ ...row(item.id, "KEY-TWO"), text: "x".repeat(200) });
    await expectConstraint(
      t.db
        .insert(itemBarcodes)
        .values({ ...row(item.id, "KEY-THREE"), text: "" }),
      "item_barcodes_text_length",
    );
    await expectConstraint(
      t.db
        .insert(itemBarcodes)
        .values({ ...row(item.id, "KEY-FOUR"), text: "x".repeat(201) }),
      "item_barcodes_text_length",
    );
  });

  it("holds a key once per item, and the same key on another item", async () => {
    const a = await makeItem(t.db);
    const b = await makeItem(t.db);
    const key = "05012345678917";
    await t.db.insert(itemBarcodes).values(row(a.id, key));
    await expectConstraint(
      t.db.insert(itemBarcodes).values(row(a.id, key)),
      "item_barcodes_item_key_uq",
    );
    // Not unique on the key alone: one barcode may be on several items.
    await t.db.insert(itemBarcodes).values(row(b.id, key));
    const carriers = await t.db
      .select()
      .from(itemBarcodes)
      .where(eq(itemBarcodes.key, key));
    expect(carriers.map((r) => r.itemId).sort()).toEqual([a.id, b.id].sort());
  });

  it("lets one item carry several barcodes", async () => {
    const item = await makeItem(t.db);
    await t.db
      .insert(itemBarcodes)
      .values([row(item.id, "KEY-A1"), row(item.id, "KEY-A2")]);
    const rows = await t.db
      .select()
      .from(itemBarcodes)
      .where(eq(itemBarcodes.itemId, item.id));
    expect(rows).toHaveLength(2);
  });

  it("refuses a barcode for an item that does not exist", async () => {
    await expectConstraint(
      t.db
        .insert(itemBarcodes)
        .values(row("00000000-0000-4000-8000-000000000000")),
      "item_barcodes_item_id_items_id_fk",
    );
  });

  it("goes with its item when the item is deleted, and not when it is archived", async () => {
    const kept = await makeItem(t.db);
    const gone = await makeItem(t.db);
    await t.db.insert(itemBarcodes).values(row(kept.id));
    await t.db.insert(itemBarcodes).values(row(gone.id));
    await t.db
      .update(items)
      .set({ archivedAt: new Date() })
      .where(eq(items.id, kept.id));
    await t.db.delete(items).where(eq(items.id, gone.id));
    const left = await t.db
      .select()
      .from(itemBarcodes)
      .where(inArray(itemBarcodes.itemId, [kept.id, gone.id]));
    expect(left.map((r) => r.itemId)).toEqual([kept.id]);
  });
});
