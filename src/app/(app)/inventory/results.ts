import "server-only";
import type { Database } from "@/server/db/types";
import {
  countsBySize,
  countsByState,
  type ItemSummary,
  type SizeCount,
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
      ...(query.size ? { size: query.size } : {}),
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
  query: Pick<InventoryQuery, "q"> & { size?: string | null },
): Promise<StateCounts> {
  const totals = await countsByState(db);
  if (!query.q && !query.size) return totals;
  const matches = (state: "low" | "out") =>
    searchItems(db, {
      query: query.q || undefined,
      ...(query.size ? { size: query.size } : {}),
      state,
      limit: 1,
    }).then((page) => page.total);
  const [low, out] = await Promise.all([matches("low"), matches("out")]);
  return { ...totals, low, out };
}

/**
 * The size chips: every thread size among the items the search and the tab
 * find, smallest first, with how many each has. The chosen size is always
 * there, with 0 when nothing has it (a link from before), so it can be seen
 * and cleared.
 */
export async function loadSizeCounts(
  db: Database,
  query: Pick<InventoryQuery, "q" | "filter" | "size">,
): Promise<SizeCount[]> {
  const sizes = await countsBySize(db, {
    query: query.q || undefined,
    ...filterToSearch(query.filter),
  });
  if (query.size && !sizes.some((s) => s.size === query.size)) {
    const value = (s: string) => Number(s.slice(1));
    return [...sizes, { size: query.size, count: 0 }].sort(
      (a, b) => value(a.size) - value(b.size),
    );
  }
  return sizes;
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
