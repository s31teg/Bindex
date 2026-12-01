import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { expectDbError, rowsOf, setupTestDb } from "../../../test/helpers/db";
import { makeItem, makeLocation } from "../../../test/helpers/factories";
import { ConflictError, pgErrorInfo, translateDbError } from "../errors";
import {
  apiTokens,
  items,
  labelPrintJobs,
  locations,
  printers,
  publicCodes,
  stockCheckLines,
  stockChecks,
  supplierLinks,
  users,
} from "./schema";

const t = setupTestDb();

/** Runs a statement that must violate the named constraint. */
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
  return error;
}

describe("users", () => {
  it("stores usernames lower-case and unique", async () => {
    await t.db.insert(users).values({ username: "alice", passwordHash: "x" });
    await expectConstraint(
      t.db.insert(users).values({ username: "alice", passwordHash: "x" }),
      "users_username_key",
    );
    await expectConstraint(
      t.db.insert(users).values({ username: "Bob", passwordHash: "x" }),
      "users_username_lower",
    );
  });
});

describe("api_tokens", () => {
  it("accepts only the four scopes and an 8-character prefix", async () => {
    const [user] = await t.db
      .insert(users)
      .values({ username: "tok", passwordHash: "x" })
      .returning();
    const base = { userId: user?.id as string, name: "n", prefix: "abcd1234" };
    await t.db
      .insert(apiTokens)
      .values({ ...base, tokenHash: "h1", scopes: ["read", "print"] });
    await expectConstraint(
      t.db
        .insert(apiTokens)
        .values({ ...base, tokenHash: "h2", scopes: ["read", "root"] }),
      "api_tokens_scopes_valid",
    );
    // A token that can do nothing is a mistake, not a token.
    await expectConstraint(
      t.db.insert(apiTokens).values({ ...base, tokenHash: "h4", scopes: [] }),
      "api_tokens_scopes_valid",
    );
    await expectConstraint(
      t.db.insert(apiTokens).values({
        ...base,
        prefix: "short",
        tokenHash: "h3",
        scopes: ["read"],
      }),
      "api_tokens_prefix_length",
    );
  });
});

describe("locations", () => {
  it("makes sibling names unique case-insensitively", async () => {
    const room = await makeLocation(t.db, { kind: "room", name: "Garage" });
    await makeLocation(t.db, { parentId: room.id, name: "Drawer A" });
    await expectConstraint(
      makeLocation(t.db, { parentId: room.id, name: "drawer a" }),
      "locations_sibling_name_uq",
    );
    // The same name under another parent is fine.
    const other = await makeLocation(t.db, { kind: "room", name: "Shed" });
    await makeLocation(t.db, { parentId: other.id, name: "Drawer A" });
  });

  it("takes the kinds storage_box and bag, and refuses any other kind (locations_kind_check, 23514)", async () => {
    const room = await makeLocation(t.db, { kind: "room", name: "Kinds room" });
    const box = await makeLocation(t.db, {
      kind: "storage_box",
      name: "Box 07",
      parentId: room.id,
    });
    const bag = await makeLocation(t.db, {
      kind: "bag",
      name: "Bag 1",
      parentId: box.id,
    });
    const [stored] = await t.db
      .select({ kind: locations.kind })
      .from(locations)
      .where(eq(locations.id, bag.id));
    expect(stored?.kind).toBe("bag");
    const error = await expectConstraint(
      t.db.execute(
        sql`insert into locations (kind, name, parent_id) values ('sack', 'Sack 1', ${room.id})`,
      ),
      "locations_kind_check",
    );
    expect(pgErrorInfo(error)?.code).toBe("23514");
  });

  it("makes top-level names unique case-insensitively too (parent_id null)", async () => {
    await makeLocation(t.db, { kind: "room", name: "Workshop" });
    await expectConstraint(
      makeLocation(t.db, { kind: "room", name: "WORKSHOP" }),
      "locations_root_name_uq",
    );
  });

  it("allows a sub-location to share a name with a top-level one", async () => {
    const top = await makeLocation(t.db, { kind: "room", name: "Loft" });
    await makeLocation(t.db, { parentId: top.id, name: "Workshop" });
  });

  it("makes a compartment's cell unique within its box", async () => {
    const box = await makeLocation(t.db, {
      name: "Organiser",
      gridRows: 2,
      gridCols: 3,
    });
    await makeLocation(t.db, {
      parentId: box.id,
      kind: "compartment",
      name: "A1",
      rowIdx: 0,
      colIdx: 0,
    });
    await expectConstraint(
      makeLocation(t.db, {
        parentId: box.id,
        kind: "compartment",
        name: "A1 again",
        rowIdx: 0,
        colIdx: 0,
      }),
      "locations_compartment_cell_uq",
    );
    await makeLocation(t.db, {
      parentId: box.id,
      kind: "compartment",
      name: "A2",
      rowIdx: 0,
      colIdx: 1,
    });
    const second = await makeLocation(t.db, {
      name: "Organiser 2",
      gridRows: 2,
      gridCols: 3,
    });
    await makeLocation(t.db, {
      parentId: second.id,
      kind: "compartment",
      name: "A1",
      rowIdx: 0,
      colIdx: 0,
    });
  });

  it("requires row and column for a compartment", async () => {
    const box = await makeLocation(t.db, { name: "Needs cells" });
    await expectConstraint(
      makeLocation(t.db, { parentId: box.id, kind: "compartment", name: "c1" }),
      "locations_compartment_cell",
    );
    await expectConstraint(
      makeLocation(t.db, {
        parentId: box.id,
        kind: "compartment",
        name: "c2",
        rowIdx: 1,
      }),
      "locations_compartment_cell",
    );
  });

  it("rejects negative cell indices and a compartment with no parent", async () => {
    const box = await makeLocation(t.db, {
      name: "Indices",
      gridRows: 2,
      gridCols: 2,
    });
    const cell = (name: string, rowIdx: number, colIdx: number) =>
      makeLocation(t.db, {
        parentId: box.id,
        kind: "compartment",
        name,
        rowIdx,
        colIdx,
      });
    await expectConstraint(
      cell("neg row", -5, 0),
      "locations_row_idx_non_negative",
    );
    await expectConstraint(
      cell("neg col", 0, -1),
      "locations_col_idx_non_negative",
    );
    await cell("ok", 0, 0);
    // A root-level compartment would escape the cell unique index (parent_id is null).
    await expectConstraint(
      makeLocation(t.db, {
        kind: "compartment",
        name: "orphan",
        rowIdx: 0,
        colIdx: 0,
      }),
      "locations_compartment_parent",
    );
  });

  it("requires both grid dimensions or neither, and positive spans", async () => {
    await expectConstraint(
      makeLocation(t.db, { gridRows: 3 }),
      "locations_grid_pair",
    );
    await expectConstraint(
      makeLocation(t.db, { gridRows: 0, gridCols: 2 }),
      "locations_grid_positive",
    );
    await expectConstraint(
      makeLocation(t.db, { rowSpan: 0 }),
      "locations_span_positive",
    );
    await makeLocation(t.db, { gridRows: 4, gridCols: 6 });
  });

  it("keeps a height only on a box, 1 to 30, and none by default", async () => {
    const plain = await makeLocation(t.db);
    expect(plain.heightUnits).toBeNull();
    await expectConstraint(
      makeLocation(t.db, { kind: "drawer", heightUnits: 6 }),
      "locations_height_units_check",
    );
    await expectConstraint(
      makeLocation(t.db, { heightUnits: 0 }),
      "locations_height_units_check",
    );
    await expectConstraint(
      makeLocation(t.db, { heightUnits: 31 }),
      "locations_height_units_check",
    );
    const parent = await makeLocation(t.db, { gridRows: 2, gridCols: 2 });
    await expectConstraint(
      makeLocation(t.db, {
        kind: "compartment",
        parentId: parent.id,
        rowIdx: 0,
        colIdx: 0,
        heightUnits: 6,
      }),
      "locations_height_units_check",
    );
    const bin = await makeLocation(t.db, { heightUnits: 30 });
    expect(bin.heightUnits).toBe(30);
    const low = await makeLocation(t.db, { heightUnits: 1 });
    expect(low.heightUnits).toBe(1);
  });

  it("rejects an unknown kind and restricts deleting a parent", async () => {
    await expectConstraint(
      t.db.execute(
        sql`insert into locations (kind, name) values ('attic', 'x')`,
      ),
      "locations_kind_check",
    );
    const parent = await makeLocation(t.db, { kind: "room", name: "Parent" });
    await makeLocation(t.db, { parentId: parent.id, name: "Child" });
    await expectDbError(
      t.db.delete(locations).where(eq(locations.id, parent.id)),
      /foreign key/,
    );
  });
});

describe("items", () => {
  it("accepts part and tool only, and a non-negative minimum", async () => {
    await makeItem(t.db, { kind: "tool" });
    await expectConstraint(
      t.db.execute(sql`insert into items (kind, name) values ('widget', 'x')`),
      "items_kind_check",
    );
    await expectConstraint(
      makeItem(t.db, { minQty: -1 }),
      "items_min_qty_check",
    );
    const item = await makeItem(t.db, { minQty: 0 });
    expect(item.unit).toBe("pcs");
    expect(item.tags).toEqual([]);
  });

  it("generates spec_norm and a search vector", async () => {
    const item = await makeItem(t.db, {
      name: "Socket head screw",
      spec: "M3 × 5 x 4",
      material: "A2 stainless",
      brand: "Acme",
      tags: ["fastener", "hex-key"],
    });
    expect(item.specNorm).toBe("m3x5x4");
    const hits = async (query: string) =>
      rowsOf<{ id: string }>(
        await t.db.execute(
          sql`select id from items where search @@ plainto_tsquery('simple', ${query}) and id = ${item.id}`,
        ),
      ).length;
    expect(await hits("m3x5x4")).toBe(1);
    expect(await hits("stainless")).toBe(1);
    expect(await hits("hex-key")).toBe(1);
    expect(await hits("acme")).toBe(1);
    expect(await hits("brass")).toBe(0);
  });

  it("finds a misspelt name by trigram similarity", async () => {
    const item = await makeItem(t.db, { name: "Countersunk washer" });
    const found = rowsOf<{ id: string }>(
      await t.db.execute(
        sql`select id from items where name % 'countersnk washr' and id = ${item.id}`,
      ),
    );
    expect(found).toHaveLength(1);
  });

  it("refuses to write a generated column", async () => {
    const item = await makeItem(t.db);
    await expectDbError(
      t.db.execute(sql`update items set spec_norm = 'x' where id = ${item.id}`),
      /spec_norm/,
    );
  });
});

describe("supplier_links", () => {
  it("allows one primary link per item, and any number of others", async () => {
    const item = await makeItem(t.db);
    const other = await makeItem(t.db);
    const link = (itemId: string, url: string, isPrimary: boolean) =>
      t.db.insert(supplierLinks).values({ itemId, url, isPrimary });
    await link(item.id, "https://store.example.com/a", true);
    await expectConstraint(
      link(item.id, "https://store.example.com/b", true),
      "supplier_links_one_primary_uq",
    );
    await link(item.id, "https://store.example.com/c", false);
    await link(item.id, "https://store.example.com/d", false);
    // Another item has its own primary.
    await link(other.id, "https://store.example.com/e", true);
  });

  it("has defaults and a positive pack size", async () => {
    const item = await makeItem(t.db);
    const [row] = await t.db
      .insert(supplierLinks)
      .values({ itemId: item.id, url: "https://store.example.com/x" })
      .returning();
    expect(row?.supplier).toBe("Bambu Lab");
    // Not primary by default, so a second link can be added without a collision.
    expect(row?.isPrimary).toBe(false);
    await t.db
      .insert(supplierLinks)
      .values({ itemId: item.id, url: "https://store.example.com/x2" });
    await expectConstraint(
      t.db
        .insert(supplierLinks)
        .values({ itemId: item.id, url: "u", isPrimary: false, packQty: 0 }),
      "supplier_links_pack_qty_check",
    );
  });

  it("is deleted with its item", async () => {
    const item = await makeItem(t.db);
    await t.db
      .insert(supplierLinks)
      .values({ itemId: item.id, url: "https://store.example.com/y" });
    await t.db.delete(items).where(eq(items.id, item.id));
    expect(
      await t.db
        .select()
        .from(supplierLinks)
        .where(eq(supplierLinks.itemId, item.id)),
    ).toEqual([]);
  });
});

describe("stock_checks", () => {
  it("allows one open check per scope", async () => {
    const a = await makeLocation(t.db);
    const b = await makeLocation(t.db);
    const open = (scope: string) =>
      t.db.insert(stockChecks).values({ scopeLocationId: scope }).returning();
    const [first] = await open(a.id);
    await expectConstraint(open(a.id), "stock_checks_one_open_per_scope_uq");
    // A different scope is independent.
    await open(b.id);
    // Once committed or abandoned, a new check can open.
    await t.db
      .update(stockChecks)
      .set({ status: "committed", committedAt: new Date() })
      .where(eq(stockChecks.id, first?.id as string));
    const [second] = await open(a.id);
    await t.db
      .update(stockChecks)
      .set({ status: "abandoned" })
      .where(eq(stockChecks.id, second?.id as string));
    await open(a.id);
  });

  it("rejects an unknown status", async () => {
    const a = await makeLocation(t.db);
    await expectConstraint(
      t.db.execute(
        sql`insert into stock_checks (scope_location_id, status) values (${a.id}, 'paused')`,
      ),
      "stock_checks_status_check",
    );
  });

  it("has unique lines per cell, cascades, and non-negative counts", async () => {
    const place = await makeLocation(t.db);
    const item = await makeItem(t.db);
    const [check] = await t.db
      .insert(stockChecks)
      .values({ scopeLocationId: place.id })
      .returning();
    const line = {
      checkId: check?.id as string,
      itemId: item.id,
      locationId: place.id,
      expectedQty: 3,
    };
    await t.db.insert(stockCheckLines).values(line);
    await expectConstraint(
      t.db.insert(stockCheckLines).values(line),
      "stock_check_lines_cell_uq",
    );
    const other = await makeItem(t.db);
    await expectConstraint(
      t.db
        .insert(stockCheckLines)
        .values({ ...line, itemId: other.id, countedQty: -1 }),
      "stock_check_lines_counted_check",
    );
    await t.db
      .delete(stockChecks)
      .where(eq(stockChecks.id, check?.id as string));
    expect(
      await t.db
        .select()
        .from(stockCheckLines)
        .where(eq(stockCheckLines.checkId, check?.id as string)),
    ).toEqual([]);
  });
});

describe("public_codes", () => {
  it("accepts exactly six Crockford characters", async () => {
    const item = await makeItem(t.db);
    await t.db.insert(publicCodes).values({ code: "0123AB", itemId: item.id });
    const place = await makeLocation(t.db);
    for (const bad of [
      "abcdef",
      "ABCDE",
      "ABCDEFG",
      "ABCDEI",
      "ABCDEL",
      "ABCDEO",
      "ABCDEU",
      "ABC-DE",
      " ABCDE",
    ]) {
      await expectConstraint(
        t.db.insert(publicCodes).values({ code: bad, locationId: place.id }),
        "public_codes_format",
      );
    }
  });

  it("points at exactly one of item or location", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await expectConstraint(
      t.db.insert(publicCodes).values({ code: "AAAAAA" }),
      "public_codes_one_target",
    );
    await expectConstraint(
      t.db
        .insert(publicCodes)
        .values({ code: "AAAAAB", itemId: item.id, locationId: place.id }),
      "public_codes_one_target",
    );
  });

  it("gives a target at most one code and a code at most one target", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await t.db.insert(publicCodes).values({ code: "BBBBBB", itemId: item.id });
    await expectConstraint(
      t.db.insert(publicCodes).values({ code: "BBBBBC", itemId: item.id }),
      "public_codes_item_id_key",
    );
    await expectConstraint(
      t.db.insert(publicCodes).values({ code: "BBBBBB", locationId: place.id }),
      "public_codes_pkey",
    );
    await t.db
      .insert(publicCodes)
      .values({ code: "BBBBBD", locationId: place.id });
    await expectConstraint(
      t.db.insert(publicCodes).values({ code: "BBBBBE", locationId: place.id }),
      "public_codes_location_id_key",
    );
  });

  it("is deleted with its item or location", async () => {
    const item = await makeItem(t.db);
    await t.db.insert(publicCodes).values({ code: "CCCCCC", itemId: item.id });
    await t.db.delete(items).where(eq(items.id, item.id));
    expect(
      await t.db
        .select()
        .from(publicCodes)
        .where(eq(publicCodes.code, "CCCCCC")),
    ).toEqual([]);
  });
});

describe("printing tables", () => {
  const printer = (name: string, isDefault: boolean) =>
    t.db
      .insert(printers)
      .values({ name, host: "192.0.2.10", isDefault })
      .returning();

  it("allows at most one default printer", async () => {
    const [first] = await printer("A", true);
    await expectConstraint(printer("B", true), "printers_one_default_uq");
    await printer("B", false);
    await printer("C", false);
    expect(first?.port).toBe(9100);
    expect(first?.glyphWidthRatio).toBe("0.560");
    expect(first?.mediaTracking).toBe("gap");
  });

  it("limits darkness and media tracking", async () => {
    await expectConstraint(
      t.db
        .insert(printers)
        .values({ name: "D", host: "192.0.2.11", darkness: 31 }),
      "printers_darkness_check",
    );
    await t.db
      .insert(printers)
      .values({ name: "E", host: "192.0.2.12", darkness: 30 });
    await expectConstraint(
      t.db.execute(
        sql`insert into printers (name, host, media_tracking) values ('F', 'h', 'laser')`,
      ),
      "printers_media_tracking_check",
    );
  });

  it("keeps print jobs when a printer goes, and limits copies and status", async () => {
    const [p] = await printer("G", false);
    const [job] = await t.db
      .insert(labelPrintJobs)
      .values({ printerId: p?.id, template: "item-35x15", status: "pending" })
      .returning();
    await t.db.delete(printers).where(eq(printers.id, p?.id as string));
    const [after] = await t.db
      .select()
      .from(labelPrintJobs)
      .where(eq(labelPrintJobs.id, job?.id as number));
    expect(after?.printerId).toBeNull();
    expect(after?.copies).toBe(1);
    await expectConstraint(
      t.db
        .insert(labelPrintJobs)
        .values({ template: "x", status: "browser", copies: 101 }),
      "label_print_jobs_copies_check",
    );
    await expectConstraint(
      t.db.execute(
        sql`insert into label_print_jobs (template, status) values ('x', 'lost')`,
      ),
      "label_print_jobs_status_check",
    );
  });
});

describe("translating constraint errors", () => {
  it("turns a unique violation into a conflict", async () => {
    await makeLocation(t.db, { kind: "room", name: "Translate me" });
    const error = await makeLocation(t.db, {
      kind: "room",
      name: "translate ME",
    }).catch((e: unknown) => e);
    const translated = translateDbError(error);
    expect(translated).toBeInstanceOf(ConflictError);
    expect((translated as ConflictError).details).toEqual({
      constraint: "locations_root_name_uq",
    });
  });
});
