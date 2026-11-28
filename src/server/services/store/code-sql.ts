import "server-only";
import { type AnyColumn, type SQL, sql } from "drizzle-orm";

/**
 * The SQL twin of `canonicalProductCode` in `@/lib/product-code`: trimmed and
 * upper case, with a leading single letter and hyphen removed when what follows
 * is itself a code ("B-AB012" is "AB012"). Compare a column through this and a
 * canonical code, and a code stored in either printed form is found.
 */
export function canonicalCodeSql(column: AnyColumn | SQL): SQL<string | null> {
  return sql<
    string | null
  >`regexp_replace(upper(btrim(${column})), '^[A-Z]-(?=[A-Z]{2,3}-?[A-Z0-9]*[0-9]$)', '')`;
}

/** `canonicalCodeSql(column) in (codes)`; false for an empty list. */
export function canonicalCodeIn(
  column: AnyColumn | SQL,
  canonicalCodes: readonly string[],
): SQL {
  if (canonicalCodes.length === 0) return sql`false`;
  return sql`${canonicalCodeSql(column)} in (${sql.join(
    canonicalCodes.map((code) => sql`${code}`),
    sql`, `,
  )})`;
}
