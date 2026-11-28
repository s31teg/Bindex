import { eq } from "drizzle-orm";
import { hashPassword } from "@/server/auth/passwords";
import {
  items,
  locations,
  printers,
  stockMovements,
  users,
} from "@/server/db/schema";
import type { Database } from "@/server/db/types";

/** Minimal rows for tests. Override any column; names are unique per call. */

let counter = 0;
const next = () => {
  counter += 1;
  return counter;
};

export async function makeItem(
  db: Database,
  overrides: Partial<typeof items.$inferInsert> = {},
) {
  const [row] = await db
    .insert(items)
    .values({ kind: "part", name: `Item ${next()}`, ...overrides })
    .returning();
  if (!row) throw new Error("insert returned no row");
  return row;
}

export async function makeLocation(
  db: Database,
  overrides: Partial<typeof locations.$inferInsert> = {},
) {
  const [row] = await db
    .insert(locations)
    .values({ kind: "box", name: `Place ${next()}`, ...overrides })
    .returning();
  if (!row) throw new Error("insert returned no row");
  return row;
}

/** Inserts a ledger row; the trigger updates stock. */
export async function makeMovement(
  db: Database,
  itemId: string,
  locationId: string,
  delta: number,
  overrides: Partial<typeof stockMovements.$inferInsert> = {},
) {
  const [row] = await db
    .insert(stockMovements)
    .values({
      itemId,
      locationId,
      delta,
      reason: delta > 0 ? "receive" : "consume",
      actor: "user:test",
      ...overrides,
    })
    .returning();
  if (!row) throw new Error("insert returned no row");
  return row;
}

export const TEST_PASSWORD = "correct horse battery";

let defaultPasswordHash: Promise<string> | undefined;

/**
 * A user whose password is `TEST_PASSWORD` unless `password` or `passwordHash`
 * says otherwise. The default hash is computed once per test file.
 */
export async function makeUser(
  db: Database,
  overrides: Partial<typeof users.$inferInsert> & { password?: string } = {},
) {
  const { password, ...columns } = overrides;
  defaultPasswordHash ??= hashPassword(TEST_PASSWORD);
  const passwordHash =
    columns.passwordHash ??
    (password === undefined
      ? await defaultPasswordHash
      : await hashPassword(password));
  const [row] = await db
    .insert(users)
    .values({ username: `user${next()}`, ...columns, passwordHash })
    .returning();
  if (!row) throw new Error("insert returned no row");
  return row;
}

/**
 * A printer row pointing at 127.0.0.1; pass the fake printer's port. The first
 * printer made becomes the default, as createPrinter does.
 */
export async function makePrinter(
  db: Database,
  overrides: Partial<typeof printers.$inferInsert> = {},
) {
  const [existing] = await db
    .select({ id: printers.id })
    .from(printers)
    .where(eq(printers.isDefault, true));
  const [row] = await db
    .insert(printers)
    .values({
      name: `Printer ${next()}`,
      host: "127.0.0.1",
      port: 9100,
      isDefault: existing === undefined,
      ...overrides,
    })
    .returning();
  if (!row) throw new Error("insert returned no row");
  return row;
}
