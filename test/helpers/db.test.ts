import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { items } from "@/server/db/schema";
import { assertNoDrift, resetData, rowsOf, setupTestDb } from "./db";
import { makeItem } from "./factories";

const t = setupTestDb();

describe("test database", () => {
  it("uses PGlite unless TEST_DATABASE_URL is set", () => {
    expect(t.kind).toBe(
      process.env.TEST_DATABASE_URL?.trim() ? "postgres" : "pglite",
    );
  });

  it("has the migrations, extension, trigger and view applied", async () => {
    const names = async (query: ReturnType<typeof sql>) =>
      rowsOf<{ name: string }>(await t.db.execute(query)).map(
        (row) => row.name,
      );
    expect(
      await names(sql`select extname as name from pg_extension`),
    ).toContain("pg_trgm");
    expect(
      await names(
        sql`select tgname as name from pg_trigger where not tgisinternal`,
      ),
    ).toEqual(
      expect.arrayContaining([
        "stock_movements_apply",
        "stock_movements_no_update",
        "stock_movements_no_delete",
        "stock_movements_no_truncate",
      ]),
    );
    expect(
      await names(
        sql`select viewname as name from pg_views where schemaname = 'public'`,
      ),
    ).toContain("stock_drift");
    const tables = await names(
      sql`select tablename as name from pg_tables where schemaname = 'public'`,
    );
    expect(tables).toHaveLength(18);
  });

  it("starts each test file empty and can be reset", async () => {
    await makeItem(t.db);
    expect((await t.db.select().from(items)).length).toBeGreaterThan(0);
    await resetData(t.db);
    expect(await t.db.select().from(items)).toEqual([]);
    await assertNoDrift(t.db);
  });
});
