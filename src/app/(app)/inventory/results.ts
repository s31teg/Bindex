import "server-only";
import { NO_CATEGORY } from "@/lib/category";
import {
  applyChoice,
  type CategoryChip,
  type CategoryFact,
  type CategoryIndex,
  categoryChips,
  sizeCounts,
  sourcesOf,
  stateCounts,
} from "@/lib/category-chips";
import {
  buildTables,
  elsewhereKeys,
  planCategoryView,
  type VariantTable,
} from "@/lib/variant-table";
import type { Database } from "@/server/db/types";
import { tableMembers } from "@/server/services/categories";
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
 * the search's cursor (a request of one page is one query). With `within`
 * only those items are listed (the loose rows of a category view); an empty
 * `within` lists nothing.
 */
export async function loadResults(
  db: Database,
  query: InventoryQuery,
  options: { within?: readonly string[] } = {},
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
      ...(options.within ? { within: options.within } : {}),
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

/** What a category view shows: the chips, the tables of its table members and its other items as rows. */
export type CategoryView = {
  chips: CategoryChip[];
  /** The chosen category; null when none is chosen. `sources` are counted over the items in the view. */
  chosen: {
    key: string;
    label: string;
    sources: { typed: number; read: number };
  } | null;
  /** The items in the view (after the tab and the size), with the Low and Out counts and the size chips of the category. */
  view: { count: number; low: number; out: number; sizes: SizeCount[] };
  tables: VariantTable[];
  /** More than TABLE_MEMBERS_MAX items would be table cells: there are no tables. */
  tooMany: boolean;
  /** The items that are not in a table, paged as the plain list is. */
  results: InventoryResults;
};

const NONE_FOUND: InventoryResults = { items: [], total: 0, hasMore: false };

/**
 * The size chips of a category: the sizes of its items that the search and the
 * tab find, with the chosen size always there (0 when nothing has it).
 */
export function withChosenSize(
  sizes: readonly SizeCount[],
  chosen: string | null,
): SizeCount[] {
  if (!chosen || sizes.some((s) => s.size === chosen)) return [...sizes];
  const value = (s: string) => Number(s.slice(1));
  return [...sizes, { size: chosen, count: 0 }].sort(
    (a, b) => value(a.size) - value(b.size),
  );
}

/**
 * A category view, worked out from the facts of the search (one statement,
 * already loaded): the chosen category's items after the tab and the size are
 * split into table members and the rest; the members are read by id, the rest
 * go through the ordinary paged search with `within`. The totals, Low and Out
 * counts and size chips come from the facts, not from more queries.
 */
export async function loadCategoryView(
  db: Database,
  query: InventoryQuery,
  loaded: {
    facts: CategoryFact[];
    index: CategoryIndex;
    /** The chosen typed category's spelling when the search hid all its items. */
    chosenLabel?: string | null;
  },
): Promise<CategoryView> {
  const { facts, index } = loaded;
  const key = query.category;
  const choice = { filter: query.filter, size: query.size };
  const chips = categoryChips(index, facts, {
    ...choice,
    chosen: key,
    chosenLabel: loaded.chosenLabel,
  });
  const ofCategory = (() => {
    if (key === null) return facts;
    const ids = new Set(index.members(key));
    return facts.filter((fact) => ids.has(fact.id));
  })();
  const view = applyChoice(ofCategory, choice);
  const plan =
    key === NO_CATEGORY
      ? { tableIds: [], looseIds: view.map((f) => f.id), tooMany: false }
      : planCategoryView(view);
  const narrowed =
    query.q !== "" || query.filter === "low" || query.filter === "out";
  const elsewhere = narrowed
    ? new Set<string>()
    : elsewhereKeys(facts, new Set(view.map((fact) => fact.id)));

  const [members, results] = await Promise.all([
    plan.tableIds.length > 0 ? tableMembers(db, plan.tableIds) : [],
    plan.looseIds.length > 0
      ? loadResults(db, query, { within: plan.looseIds })
      : NONE_FOUND,
  ]);

  return {
    chips,
    chosen:
      key === null
        ? null
        : {
            key,
            label:
              key === NO_CATEGORY
                ? "No category"
                : (index.label(key) ?? loaded.chosenLabel ?? key),
            sources: sourcesOf(index, view),
          },
    view: {
      count: view.length,
      ...stateCounts(applyChoice(ofCategory, { ...choice, filter: "all" })),
      sizes: withChosenSize(
        sizeCounts(applyChoice(ofCategory, { ...choice, size: null })),
        query.size,
      ),
    },
    tables: buildTables(members, { narrowed, elsewhere }),
    tooMany: plan.tooMany,
    results,
  };
}
