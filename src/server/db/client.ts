import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getEnv } from "@/server/env";
import * as schema from "./schema";
import type { Database } from "./types";

export type { Database } from "./types";

type Connection = {
  pool: Pool;
  db: NodePgDatabase<typeof schema> & { $client: Pool };
};

// In development the module graph is re-evaluated on hot reload, which would
// leak a new pool each time. Keeping the connection on globalThis avoids that.
const globalForDb = globalThis as typeof globalThis & {
  __bindexDb?: Connection;
};

let connection: Connection | undefined;

function create(): Connection {
  const pool = new Pool({
    connectionString: getEnv().DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  // An idle client dropping (database restart) must not crash the process.
  pool.on("error", (error) => {
    console.error("[db] idle client error:", error.message);
  });
  const db = drizzle(pool, { schema });
  return { pool, db };
}

function connect(): Connection {
  if (process.env.NODE_ENV !== "production") {
    globalForDb.__bindexDb ??= create();
    return globalForDb.__bindexDb;
  }
  connection ??= create();
  return connection;
}

/** The shared drizzle instance. Created on first use, never at import time. */
export function getDb(): Database {
  return connect().db;
}

/** The underlying pg pool, for health checks and raw SQL. */
export function getPool(): Pool {
  return connect().pool;
}

/**
 * Runs `fn` in a transaction; commits when it resolves and rolls back when it
 * throws. Pass `database` to run on a different driver (tests use PGlite).
 */
export function transaction<T>(
  fn: (tx: Database) => Promise<T>,
  database: Database = getDb(),
): Promise<T> {
  return database.transaction((tx) => fn(tx));
}

/** Closes the pool. Used by tests and graceful shutdown. */
export async function closeDb(): Promise<void> {
  const current = globalForDb.__bindexDb ?? connection;
  globalForDb.__bindexDb = undefined;
  connection = undefined;
  await current?.pool.end();
}
