import { parseCategoryParam } from "@/lib/category";
import { parseCode } from "@/lib/codes";
import type { ItemKind } from "@/lib/domain";
import { parseThreadSize } from "@/lib/spec";

/** How many rows one "page" of the list holds. */
export const PAGE_SIZE = 30;
/** The most pages one request loads, so a link cannot ask for the whole table. */
export const MAX_PAGES = 20;

export const FILTERS = ["all", "parts", "tools", "low", "out"] as const;
export type Filter = (typeof FILTERS)[number];

export type InventoryQuery = {
  /** What was typed in the search field. */
  q: string;
  filter: Filter;
  /**
   * The chosen category: a key ("machine-screw", a typed one such as
   * "adhesive"), "_none" for the items with none, or null for every category.
   */
  category: string | null;
  /** The chosen thread size ("M3", "M2.5"), or null for every size. */
  size: string | null;
  /** How many pages are showing: "Load more" asks for one more. */
  pages: number;
  /** The code of the item whose detail panel is open (desktop). */
  item: string | null;
};

type SearchParams = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined): string =>
  (Array.isArray(value) ? value[0] : value) ?? "";

/** Reads the address's query string; anything unexpected falls back to the default. */
export function parseInventoryQuery(params: SearchParams): InventoryQuery {
  const filter = first(params.filter);
  const pages = Number.parseInt(first(params.pages), 10);
  return {
    q: first(params.q).trim().slice(0, 200),
    filter: (FILTERS as readonly string[]).includes(filter)
      ? (filter as Filter)
      : "all",
    category: parseCategoryParam(first(params.category)),
    size: parseThreadSize(first(params.size)),
    pages: Number.isInteger(pages)
      ? Math.min(Math.max(pages, 1), MAX_PAGES)
      : 1,
    item: parseCode(first(params.item)),
  };
}

/** The address of the list with some of its query changed; the defaults are left out. */
export function inventoryHref(
  query: InventoryQuery,
  change: Partial<InventoryQuery> = {},
): string {
  const next = { ...query, ...change };
  const search = new URLSearchParams();
  if (next.q) search.set("q", next.q);
  if (next.filter !== "all") search.set("filter", next.filter);
  if (next.category) search.set("category", next.category);
  if (next.size) search.set("size", next.size);
  if (next.pages > 1) search.set("pages", String(next.pages));
  if (next.item) search.set("item", next.item);
  const text = search.toString();
  return text ? `/inventory?${text}` : "/inventory";
}

/** What the filter chip asks the search for. */
export function filterToSearch(filter: Filter): {
  kind?: ItemKind;
  state?: "low" | "out";
} {
  switch (filter) {
    case "parts":
      return { kind: "part" };
    case "tools":
      return { kind: "tool" };
    case "low":
      return { state: "low" };
    case "out":
      return { state: "out" };
    default:
      return {};
  }
}
