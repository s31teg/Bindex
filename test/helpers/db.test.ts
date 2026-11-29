import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { items } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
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

describe("resetData when its truncate loses a deadlock", () => {
  // A stand-in database: one table, and a transaction that fails as the
  // driver reports it (the server's error is the cause of the query error).
  function standIn(fail: (call: number) => Error | null) {
    const seen = { calls: 0 };
    const db = {
      execute: async () => ({ rows: [{ tablename: "items" }] }),
      transaction: async () => {
        seen.calls += 1;
        const error = fail(seen.calls);
        if (error) throw error;
      },
    } as unknown as Database;
    return { db, seen };
  }
  const deadlock = () =>
    new Error("Failed query: truncate table", {
      cause: Object.assign(new Error("deadlock detected"), { code: "40P01" }),
    });

  it("tries again, since the query that was in its way has finished by then", async () => {
    const { db, seen } = standIn((call) => (call < 3 ? deadlock() : null));
    await expect(resetData(db)).resolves.toBeUndefined();
    expect(seen.calls).toBe(3);
  });

  it("gives up after five tries", async () => {
    const { db, seen } = standIn(() => deadlock());
    await expect(resetData(db)).rejects.toThrow("Failed query");
    expect(seen.calls).toBe(5);
  });

  it("lets any other error through at once", async () => {
    const { db, seen } = standIn(() =>
      Object.assign(new Error("relation does not exist"), { code: "42P01" }),
    );
    await expect(resetData(db)).rejects.toThrow("relation does not exist");
    expect(seen.calls).toBe(1);
  });
});
