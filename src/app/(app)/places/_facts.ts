import "server-only";
import type { ItemKind } from "@/lib/domain";
import type { Database } from "@/server/db/types";
import { getItemSummaries } from "@/server/services/items";

/** Item ids to their short code, unit and kind, for links, quantities and label titles. */
export async function itemFacts(
  db: Database,
  itemIds: readonly string[],
): Promise<Map<string, { code: string | null; unit: string; kind: ItemKind }>> {
  const found = await getItemSummaries(db, [...new Set(itemIds)]);
  return new Map(
    found.map((item) => [
      item.id,
      { code: item.code, unit: item.unit, kind: item.kind },
    ]),
  );
}
