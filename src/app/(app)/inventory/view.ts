import type { SizeCount, StateCounts } from "@/server/services/items";
import { type Filter, type InventoryQuery, inventoryHref } from "./query";

export function chipItems(query: InventoryQuery, counts: StateCounts) {
  const items: { value: Filter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "parts", label: "Parts" },
    { value: "tools", label: "Tools" },
    { value: "low", label: `Low ${counts.low}` },
    { value: "out", label: `Out ${counts.out}` },
  ];
  return items.map((item) => ({
    ...item,
    href: inventoryHref(query, { filter: item.value, pages: 1, item: null }),
  }));
}

/** The size chips: "All sizes", then each size with its count, smallest first. */
export function sizeItems(query: InventoryQuery, sizes: readonly SizeCount[]) {
  return [
    {
      value: "all",
      label: "All sizes",
      href: inventoryHref(query, { size: null, pages: 1, item: null }),
    },
    ...sizes.map((s) => ({
      value: s.size,
      label: s.size,
      detail: String(s.count),
      detailLabel: `${s.count} ${s.count === 1 ? "item" : "items"}`,
      href: inventoryHref(query, { size: s.size, pages: 1, item: null }),
    })),
  ];
}

/**
 * What the list says when nothing matches: the search first (its title names
 * the size too), then a size alone, then the tab alone. Each way out keeps what
 * is not being cleared.
 */
export function noResultsFor(query: InventoryQuery): {
  title: string;
  body: string;
  actionLabel: string;
  actionHref: string;
} {
  if (query.q) {
    return {
      title: `No results for “${query.q}”${query.size ? ` in ${query.size}` : ""}`,
      body: "Check the spelling, or search by size, code or supplier code.",
      actionLabel: "Clear search",
      actionHref: inventoryHref(query, { q: "", pages: 1, item: null }),
    };
  }
  if (query.size) {
    return {
      title: "Nothing here",
      body: `No ${query.size} item matches this filter.`,
      actionLabel: "Show all sizes",
      actionHref: inventoryHref(query, { size: null, pages: 1, item: null }),
    };
  }
  return {
    title: "Nothing here",
    body: "No item matches this filter.",
    actionLabel: "Show everything",
    actionHref: inventoryHref(query, { filter: "all", pages: 1, item: null }),
  };
}
