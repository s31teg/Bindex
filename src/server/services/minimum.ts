import "server-only";
import { type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { DEFAULT_MIN_QTY_MAX, type LowPreview } from "@/lib/default-minimum";
import type { Database } from "@/server/db/types";
import { clearSetting, type SettingKey, setSetting } from "./settings";

/**
 * The minimum in force: the one number every reader judges LOW and OUT on.
 * In TypeScript it is `minimumInForce` (src/lib/stock-state.ts); this file is
 * its SQL twin and the default minimum's reader and writer. The rule: an
 * item's own minimum when it has one (0 included: never low); otherwise, for a
 * part, the default minimum when one is set; otherwise none. A tool never
 * takes the default. `minimum.test.ts` checks every reader against the
 * TypeScript rule.
 */

/**
 * The stored default minimum as an int, or null. One scalar sub-select on
 * app_settings, with getSetting's tolerance: a value that is not a whole
 * number from 1 to 1,000,000,000 reads as null. CASE evaluates its branches in
 * order, so no cast runs on a value an earlier branch refused.
 */
export const defaultMinQtySql = sql`(select case
    when jsonb_typeof(dm.value) <> 'number' then null
    when (dm.value)::numeric <> trunc((dm.value)::numeric) then null
    when (dm.value)::numeric < 1 or (dm.value)::numeric > ${DEFAULT_MIN_QTY_MAX} then null
    else (dm.value)::numeric::int
  end from app_settings dm where dm.key = ${"defaultMinQty" satisfies SettingKey})`;

/**
 * The minimum in force of an item, from its kind and its own minimum: the SQL
 * twin of `minimumInForce` (src/lib/stock-state.ts). `defaultMin` is the
 * stored default unless a statement passes another (a joined column).
 */
export function minQtyInForceSql(
  kind: SQLWrapper,
  minQty: SQLWrapper,
  defaultMin: SQLWrapper = defaultMinQtySql,
): SQL {
  return sql`coalesce(${minQty}, case when ${kind} = 'part' then ${defaultMin} end)`;
}

/** LOW: a minimum in force, above 0, at or below it. The SQL twin of stockState's "low". */
export function isLowSql(qty: SQLWrapper, minInForce: SQLWrapper): SQL {
  return sql`(${minInForce} is not null and ${qty} > 0 and ${qty} <= ${minInForce})`;
}

/**
 * The stored default minimum, or null when none is set. It is read through the
 * same SQL ladder every list, count and chip uses (`defaultMinQtySql`), so a
 * value only a database row can hold (a JSON string "10", a number with more
 * decimals than a double keeps) reads as unset here exactly as there: one
 * reader, no place that disagrees.
 */
export async function getDefaultMinQty(db: Database): Promise<number | null> {
  const [row] = rowsOf<{ d: string | number | null }>(
    await db.execute(sql`select ${defaultMinQtySql} as d`),
  );
  return row?.d === null || row?.d === undefined ? null : Number(row.d);
}

/**
 * Stores the default minimum (a whole number from 1 to 1,000,000,000;
 * `ValidationError` otherwise) or, with null, removes it. Returns what is
 * stored now.
 */
export async function setDefaultMinQty(
  db: Database,
  value: number | null,
): Promise<number | null> {
  if (value === null) {
    await clearSetting(db, "defaultMinQty");
    return null;
  }
  return setSetting(db, "defaultMinQty", value);
}

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? (rows as T[]) : [];
}

/**
 * What the Reorder settings card counts a typed number against, in one
 * statement over the active items: how many are low by their own minimum, and
 * how many parts with no own minimum hold each quantity above 0 (an item's
 * quantity is its total over every place). `lowCountWith`
 * (src/lib/default-minimum.ts) works the rest out with the one rule.
 */
export async function lowStockPreview(db: Database): Promise<LowPreview> {
  const rows = rowsOf<{ quantity: string | number | null; n: string | number }>(
    await db.execute(sql`
      with x as (
        select i.kind, i.min_qty, coalesce(sum(s.qty), 0)::bigint as qty
        from items i left join stock s on s.item_id = i.id
        where i.archived_at is null
        group by i.id
      )
      select null::bigint as quantity,
             count(*) filter (where ${isLowSql(sql`qty`, sql`min_qty`)}) as n
        from x
      union all
      select qty, count(*) from x
       where kind = 'part' and min_qty is null and qty > 0
       group by qty
      order by quantity nulls first
    `),
  );
  const preview: LowPreview = { lowByOwnMinimum: 0, partsWithNoMinimum: [] };
  for (const row of rows) {
    if (row.quantity === null) {
      preview.lowByOwnMinimum = Number(row.n);
    } else {
      preview.partsWithNoMinimum.push({
        quantity: Number(row.quantity),
        count: Number(row.n),
      });
    }
  }
  return preview;
}
