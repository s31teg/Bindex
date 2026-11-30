import { type CategoryChip, chipText } from "@/lib/category-chips";
import type { VariantTable } from "@/lib/variant-table";
import type { SizeCount, StateCounts } from "@/server/services/items";
import { type Filter, type InventoryQuery, inventoryHref } from "./query";

/**
 * The count under the search: "3 results". The places of the "Loose contents"
 * block count with the items: 1 place and 2 items is "3 results".
 */
export function resultsText(items: number, places = 0): string {
  const total = items + places;
  return `${total} ${total === 1 ? "result" : "results"}`;
}

/** The line that stands in for the list when places matched and no counted item did. */
export function noCountedItemsLine(q: string): string {
  return `No counted items match \u201c${q}\u201d.`;
}

export function chipItems(
  query: InventoryQuery,
  counts: Pick<StateCounts, "low" | "out"> & Partial<StateCounts>,
) {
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
 * The Category row: "All categories", then each chip with its count. A label
 * longer than 24 characters is cut in the string (`chipText`); its spoken name
 * stays whole. Every link starts again at the first page with no item open and
 * keeps the search, the tab and the size.
 */
export function categoryItems(
  query: InventoryQuery,
  chips: readonly CategoryChip[],
) {
  return [
    {
      value: "all",
      label: "All categories",
      href: inventoryHref(query, { category: null, pages: 1, item: null }),
    },
    ...chips.map((chip) => ({
      value: chip.key,
      label: chipText(chip.label),
      spokenLabel: chip.label,
      detail: String(chip.count),
      detailLabel: `${chip.count} ${chip.count === 1 ? "item" : "items"}`,
      href: inventoryHref(query, {
        category: chip.key,
        pages: 1,
        item: null,
      }),
    })),
  ];
}

/**
 * The line that says a category view is narrowed (a search, or the Low or Out
 * tab), or null when it is not.
 */
export function narrowingLine(
  query: Pick<InventoryQuery, "q" | "filter">,
): string | null {
  const { q, filter } = query;
  if (filter === "low") {
    return q
      ? `Only low items that match \u201c${q}\u201d.`
      : "Only low items.";
  }
  if (filter === "out") {
    return q
      ? `Only items that are out and match \u201c${q}\u201d.`
      : "Only items that are out.";
  }
  return q ? `Only items that match \u201c${q}\u201d.` : null;
}

/**
 * The line over a view with more table members than can be drawn. It asks for
 * a size or a search only when one is not already there.
 */
export function tooManyLine(
  count: number,
  label: string,
  query: Pick<InventoryQuery, "q" | "size">,
): string {
  const head = `${count} items in ${label}: too many to show as tables.`;
  if (query.size && query.q) return head;
  if (query.size) return `${head} Search to see fewer.`;
  if (query.q) return `${head} Choose a size to see fewer.`;
  return `${head} Choose a size or search to see fewer.`;
}

/**
 * The lines that explain the dashes and dots of the tables, once per page:
 * each under the first table that has that kind. One list of lines per table.
 */
export function tableLegends(tables: readonly VariantTable[]): string[][] {
  const seen = new Set<string>();
  return tables.map((table) => {
    const lines: string[] = [];
    const add = (id: string, line: string) => {
      if (seen.has(id)) return;
      seen.add(id);
      lines.push(line);
    };
    const cells = table.cells.flat();
    if (cells.some((cell) => cell.type === "none")) {
      add("none", "\u2013 means none in this table.");
    }
    if (cells.some((c) => c.type === "hidden" && c.why === "filtered")) {
      add("filtered", "\u00b7 means none among these results.");
    }
    if (cells.some((c) => c.type === "hidden" && c.why === "elsewhere")) {
      add("elsewhere", "\u00b7 means you have it, under another category.");
    }
    return lines;
  });
}

/**
 * What the list says when nothing matches: the search first (its title names
 * the category and the size), then a category with a size, a tab or nothing,
 * then a size alone, then the tab alone. Each way out keeps what is not being
 * cleared. `categoryLabel` is the chosen category's label.
 */
export function noResultsFor(
  query: InventoryQuery,
  categoryLabel?: string | null,
): {
  title: string;
  body: string;
  actionLabel: string;
  actionHref: string;
} {
  const category = query.category ? (categoryLabel ?? query.category) : null;
  if (query.q) {
    const where = category ? ` in ${category}` : "";
    const size = query.size
      ? category
        ? `, ${query.size}`
        : ` in ${query.size}`
      : "";
    return {
      title: `No results for \u201c${query.q}\u201d${where}${size}`,
      body: "Check the spelling, or search by size, code or supplier code.",
      actionLabel: "Clear search",
      actionHref: inventoryHref(query, { q: "", pages: 1, item: null }),
    };
  }
  if (category && query.size) {
    return {
      title: "Nothing here",
      body: `No ${query.size} item in ${category} matches this filter.`,
      actionLabel: "Show all sizes",
      actionHref: inventoryHref(query, { size: null, pages: 1, item: null }),
    };
  }
  if (category && query.filter !== "all") {
    return {
      title: "Nothing here",
      body: `No item in ${category} matches this filter.`,
      actionLabel: "Show everything",
      actionHref: inventoryHref(query, { filter: "all", pages: 1, item: null }),
    };
  }
  if (category) {
    return {
      title: "Nothing here",
      body: `No item is in ${category} now.`,
      actionLabel: "Show all categories",
      actionHref: inventoryHref(query, {
        category: null,
        pages: 1,
        item: null,
      }),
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
