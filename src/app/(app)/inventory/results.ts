import "server-only";
import type { Database } from "@/server/db/types";
import {
  countsByState,
  type ItemSummary,
  type StateCounts,
  searchItems,
  stockPlacesFor,
} from "@/server/services/items";
import { filterToSearch, type InventoryQuery, PAGE_SIZE } from "./query";

export type InventoryResults = {
  items: ItemSummary[];
  /** Every match, however many pages are showing. */
  total: number;
  /** There is a next page to load. */
  hasMore: boolean;
};

/**
 * The rows for the list: `query.pages` pages of PAGE_SIZE, read by following
 * the search's cursor (a request of one page is one query).
 */
export async function loadResults(
  db: Database,
  query: InventoryQuery,
): Promise<InventoryResults> {
  const wanted = PAGE_SIZE * query.pages;
  const items: ItemSummary[] = [];
  let cursor: string | undefined;
  let total = 0;
  let hasMore = false;
  while (items.length < wanted) {
    const page = await searchItems(db, {
      query: query.q || undefined,
      ...filterToSearch(query.filter),
      limit: Math.min(100, wanted - items.length),
      cursor,
    });
    items.push(...page.items);
    total = page.total;
    hasMore = page.nextCursor !== null;
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return { items, total, hasMore };
}

/**
 * The numbers on the Low and Out chips. With a search typed in they count the
 * matches only, so "Low 3" beside "10 results" means 3 of those 10; with none
 * they count the whole inventory.
 */
export async function loadChipCounts(
  db: Database,
  query: Pick<InventoryQuery, "q">,
): Promise<StateCounts> {
  const totals = await countsByState(db);
  if (!query.q) return totals;
  const matches = (state: "low" | "out") =>
    searchItems(db, { query: query.q, state, limit: 1 }).then(
      (page) => page.total,
    );
  const [low, out] = await Promise.all([matches("low"), matches("out")]);
  return { ...totals, low, out };
}

/**
 * How many places hold each of the listed items (a row at 0 counts: "lives
 * here, empty"), so a row with stock in two places can say so.
 */
export async function loadPlaceCounts(
  db: Database,
  itemIds: readonly string[],
): Promise<Map<string, number>> {
  const places = await stockPlacesFor(db, itemIds);
  return new Map([...places].map(([id, rows]) => [id, rows.length]));
}
