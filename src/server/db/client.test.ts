import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { integer, pgTable } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { resetEnvCache } from "../env";
import { closeDb, getDb, getPool, transaction } from "./client";
import * as schema from "./schema";
import type { Database } from "./types";

// Proves that the `Database` type used by services accepts a PGlite-backed
// drizzle instance, and that the transaction helper commits and rolls back.
const t = pgTable("t", { n: integer("n").notNull() });

describe("Database on PGlite", () => {
  const pglite = new PGlite();
  const db: Database = drizzle(pglite, { schema });

  beforeAll(async () => {
    await db.execute(sql`create table t (n integer not null)`);
  });
  afterAll(async () => {
    await pglite.close();
  });

  it("commits a transaction", async () => {
    await transaction(async (tx) => {
      await tx.execute(sql`insert into t (n) values (1)`);
    }, db);
    expect(await db.select().from(t)).toEqual([{ n: 1 }]);
  });

  it("rolls back when the callback throws", async () => {
    await expect(
      transaction(async (tx) => {
        await tx.execute(sql`insert into t (n) values (2)`);
        throw new Error("boom");
      }, db),
    ).rejects.toThrow("boom");
    expect(await db.select().from(t)).toEqual([{ n: 1 }]);
  });
});

describe("getDb and getPool", () => {
  const previous = process.env.DATABASE_URL;

  afterEach(async () => {
    await closeDb();
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
    resetEnvCache();
  });

  it("create the pool on first use, not at import, and share it", async () => {
    // Nothing listens on port 1; a pool only connects when it runs a query,
    // so creating one must succeed without a database.
    process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:1/bindex";
    resetEnvCache();
    const pool = getPool();
    expect(getPool()).toBe(pool);
    expect(getDb()).toBe(getDb());
    expect(pool.totalCount).toBe(0);
  });

  it("make a new pool after closeDb", async () => {
    process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:1/bindex";
    resetEnvCache();
    const first = getPool();
    await closeDb();
    expect(getPool()).not.toBe(first);
  });

  it("fail with a readable error when DATABASE_URL is not set", () => {
    delete process.env.DATABASE_URL;
    resetEnvCache();
    expect(() => getPool()).toThrow(/DATABASE_URL/);
    expect(() => getDb()).toThrow(/DATABASE_URL/);
  });
});
