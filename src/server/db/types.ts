import "server-only";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema";

/**
 * The database type services depend on.
 *
 * It is the driver-agnostic base class of both `drizzle-orm/node-postgres`
 * (production) and `drizzle-orm/pglite` (tests), so a service written against
 * `Database` runs unchanged on either. A transaction handle is also a
 * `Database`, so services can be composed inside one transaction.
 */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;
