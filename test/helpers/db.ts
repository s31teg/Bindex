import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { sql } from "drizzle-orm";
import { drizzle as drizzleNodePg } from "drizzle-orm/node-postgres";
import { migrate as migrateNodePg } from "drizzle-orm/node-postgres/migrator";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { Client, Pool } from "pg";
import { afterAll, afterEach, beforeAll, inject } from "vitest";
import * as schema from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { PG_DEADLOCK_DETECTED, pgErrorInfo } from "@/server/errors";

/**
 * Isolated database for a test file, with every migration applied.
 *
 * - By default an in-memory PGlite instance (WASM Postgres) with pg_trgm.
 * - When TEST_DATABASE_URL is set, a fresh database on that server, created
 *   per test file from a template that global-setup.ts migrated once, and
 *   dropped afterwards.
 *
 * Both are exposed as the same `Database` type the services take.
 */

export const MIGRATIONS_FOLDER = fileURLToPath(
  new URL("../../drizzle", import.meta.url),
);

export type TestDb = {
  db: Database;
  kind: "pglite" | "postgres";
  close(): Promise<void>;
};

declare module "vitest" {
  export interface ProvidedContext {
    /** Name of the migrated template database (real-server mode only). */
    bindexTemplateDb: string | null;
  }
}

/** Connection string for another database on the same server as `url`. */
export function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

const quote = (identifier: string) => `"${identifier.replace(/"/g, '""')}"`;

async function createPglite(): Promise<TestDb> {
  const client = new PGlite({ extensions: { pg_trgm } });
  const db = drizzlePglite(client, { schema });
  await migratePglite(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return {
    db,
    kind: "pglite",
    close: () => client.close(),
  };
}

async function createOnServer(
  adminUrl: string,
  template: string,
): Promise<TestDb> {
  const name = `bindex_t_${randomBytes(6).toString("hex")}`;
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    // Concurrent copies of one template can briefly contend; retry.
    for (let attempt = 1; ; attempt++) {
      try {
        await admin.query(
          `CREATE DATABASE ${quote(name)} TEMPLATE ${quote(template)}`,
        );
        break;
      } catch (error) {
        if (attempt >= 5) throw error;
        await new Promise((done) => setTimeout(done, 100 * attempt));
      }
    }
  } finally {
    await admin.end();
  }

  const pool = new Pool({
    connectionString: withDatabase(adminUrl, name),
    max: 4,
  });
  pool.on("error", () => {});
  const db = drizzleNodePg(pool, { schema });
  return {
    db,
    kind: "postgres",
    async close() {
      await pool.end();
      const cleanup = new Client({ connectionString: adminUrl });
      await cleanup.connect();
      try {
        await cleanup.query(
          `DROP DATABASE IF EXISTS ${quote(name)} WITH (FORCE)`,
        );
      } finally {
        await cleanup.end();
      }
    },
  };
}

/** Creates a migrated, isolated database. Close it when the test file ends. */
export async function createTestDb(): Promise<TestDb> {
  const adminUrl = process.env.TEST_DATABASE_URL?.trim();
  if (!adminUrl) return createPglite();
  const template = inject("bindexTemplateDb");
  if (!template) {
    throw new Error(
      "TEST_DATABASE_URL is set but the template database was not prepared; is test/helpers/global-setup.ts listed in vitest.config.mts?",
    );
  }
  return createOnServer(adminUrl, template);
}

/** Applies all migrations to a database on a real server (used by global setup). */
export async function migrateServerDatabase(url: string): Promise<void> {
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await migrateNodePg(drizzleNodePg(pool), {
      migrationsFolder: MIGRATIONS_FOLDER,
    });
  } finally {
    await pool.end();
  }
}

/**
 * Registers beforeAll/afterAll hooks that give the calling test file its own
 * database, and (unless `checkDrift` is false) an afterEach hook asserting the
 * stock_drift view is empty. Returns an object whose `db` is valid inside tests.
 *
 *   const t = setupTestDb();
 *   it("...", async () => { await t.db.insert(items)... });
 */
export function setupTestDb(options: { checkDrift?: boolean } = {}): {
  readonly db: Database;
  readonly kind: TestDb["kind"];
} {
  let current: TestDb | undefined;
  beforeAll(async () => {
    current = await createTestDb();
  }, 120_000);
  afterAll(async () => {
    await current?.close();
    current = undefined;
  }, 60_000);
  if (options.checkDrift !== false) {
    afterEach(async () => {
      if (current) await assertNoDrift(current.db);
    });
  }
  return {
    get db() {
      if (!current)
        throw new Error(
          "test database is not ready; use it inside a test or hook",
        );
      return current.db;
    },
    get kind() {
      if (!current)
        throw new Error(
          "test database is not ready; use it inside a test or hook",
        );
      return current.kind;
    },
  };
}

/**
 * Opens every connection of the pool before a race is sent. A pool that opens
 * connections one at a time lets the second of two calls sent together wait
 * for a new connection while the first commits, so the two never overlap and
 * a missing row lock goes unseen. With all four open, calls sent together
 * really run together. PGlite is one connection and needs nothing.
 */
export async function warmPool(db: Database): Promise<void> {
  if (!process.env.TEST_DATABASE_URL?.trim()) return;
  await Promise.all(
    [1, 2, 3, 4].map(() => db.execute(sql`select pg_sleep(0.05)`)),
  );
}

/** Rows of a raw `db.execute()` result, whichever driver produced it. */
export function rowsOf<T = Record<string, unknown>>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? (rows as T[]) : [];
}

/**
 * Asserts a database statement fails with a PostgreSQL error whose message
 * matches `pattern`. Drizzle wraps driver errors, so the wrapper's own message
 * ("Failed query: ...") is not what to match; the original is in `cause`.
 */
export async function expectDbError(
  promise: PromiseLike<unknown>,
  pattern: RegExp,
): Promise<void> {
  let error: unknown;
  try {
    await promise;
  } catch (caught) {
    error = caught;
  }
  if (error === undefined)
    throw new Error("expected the statement to fail, but it succeeded");
  const message =
    pgErrorInfo(error)?.message ??
    (error instanceof Error ? error.message : String(error));
  if (!pattern.test(message)) {
    throw new Error(`database error did not match ${pattern}: ${message}`);
  }
}

/** Fails if any stock row disagrees with its ledger (the stock_drift view must be empty). */
export async function assertNoDrift(db: Database): Promise<void> {
  const rows = await db.select().from(schema.stockDrift);
  if (rows.length > 0) {
    throw new Error(
      `stock_drift is not empty:\n${JSON.stringify(rows, null, 2)}`,
    );
  }
}

/** How often resetData tries when its TRUNCATE loses a deadlock. */
const RESET_ATTEMPTS = 5;

/**
 * Empties every application table (not the migrations bookkeeping) and resets
 * identity counters, for a clean slate between tests in one file.
 *
 * On a real server a query that the test before left running (a rejected
 * Promise.all does not wait for its other queries) can deadlock with the
 * TRUNCATE: a SELECT over two tables holds one and waits for the other, the
 * TRUNCATE the other way round. PostgreSQL ends one of the two. When it ends
 * the TRUNCATE, this tries again; the query has finished by then.
 */
export async function resetData(db: Database): Promise<void> {
  const result = await db.execute(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  );
  const tables = rowsOf<{ tablename: string }>(result).map((row) =>
    quote(row.tablename),
  );
  if (tables.length === 0) return;
  for (let attempt = 1; ; attempt++) {
    try {
      // The ledger refuses TRUNCATE (stock_movements_no_truncate). Switch that
      // guard off for this one transaction only; ALTER TABLE is transactional,
      // so the guard is back on whether or not the truncate succeeds.
      await db.transaction(async (tx) => {
        await tx.execute(
          sql`alter table stock_movements disable trigger stock_movements_no_truncate`,
        );
        await tx.execute(
          sql.raw(
            `truncate table ${tables.join(", ")} restart identity cascade`,
          ),
        );
        await tx.execute(
          sql`alter table stock_movements enable trigger stock_movements_no_truncate`,
        );
      });
      return;
    } catch (error) {
      if (
        attempt >= RESET_ATTEMPTS ||
        pgErrorInfo(error)?.code !== PG_DEADLOCK_DETECTED
      ) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 20 * attempt));
    }
  }
}
