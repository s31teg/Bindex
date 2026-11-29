import "server-only";
import { sql } from "drizzle-orm";
import type { Database } from "@/server/db/types";

/** The compartment that covers a hidden one: the one the owner sees on the map. */
export type CoveringCompartment = {
  id: string;
  code: string | null;
  name: string;
};

type HiddenCell = {
  parentId: string | null;
  rowIdx: number | null;
  colIdx: number | null;
};

/**
 * The active compartment of the same box whose span covers a hidden
 * compartment's top-left cell, or null when none does (which no merge leaves
 * behind). A merge hides compartments instead of deleting them, so a label
 * stuck on a hidden cell keeps opening the compartment that took its place.
 *
 * Kept apart from the location service so the stock service can word its
 * refusal of stock into a hidden cell without importing it.
 */
export async function coveringCompartment(
  db: Database,
  hidden: HiddenCell,
): Promise<CoveringCompartment | null> {
  if (hidden.parentId === null || hidden.rowIdx === null) return null;
  if (hidden.colIdx === null) return null;
  const result = await db.execute(sql`
    select l.id, l.name, c.code
      from locations l
      left join public_codes c on c.location_id = l.id
     where l.parent_id = ${hidden.parentId}
       and l.kind = 'compartment'
       and l.archived_at is null
       and l.row_idx <= ${hidden.rowIdx}
       and ${hidden.rowIdx} < l.row_idx + l.row_span
       and l.col_idx <= ${hidden.colIdx}
       and ${hidden.colIdx} < l.col_idx + l.col_span
     limit 1
  `);
  const rows = (
    Array.isArray(result)
      ? result
      : ((result as { rows?: unknown[] }).rows ?? [])
  ) as { id: string; name: string; code: string | null }[];
  const row = rows[0];
  return row ? { id: row.id, name: row.name, code: row.code ?? null } : null;
}
