import { minimumPhrase, type StockState } from "@/lib/stock-state";

/** One line of the reorder list, as plain data. */
export type ReorderEntry = {
  itemId: string;
  code: string | null;
  name: string;
  spec: string | null;
  unit: string;
  quantity: number;
  /** The item's own minimum. */
  minQty: number | null;
  /** The minimum the state is judged on: the own minimum, or for a part with none the default minimum. */
  minQtyInForce: number | null;
  state: StockState;
  supplier: {
    supplier: string;
    productName: string | null;
    productCode: string | null;
    url: string;
    packQty: number | null;
  } | null;
  packQty: number | null;
  /** Null when the pack size is not known; 0 when nothing needs buying. */
  packsToBuy: number | null;
};

const NO_STORE = "No store link yet";

/**
 * How many to buy, in words: "Buy 2 packs of 10 (20 pcs)", or "Not needed now"
 * above the minimum in force. Null when the pack size is not known.
 */
export function buyText(entry: ReorderEntry): string | null {
  if (entry.packsToBuy === null) return null;
  if (entry.packsToBuy === 0) return "Not needed now";
  const packs = `${entry.packsToBuy} ${entry.packsToBuy === 1 ? "pack" : "packs"}`;
  if (!entry.packQty) return `Buy ${packs}`;
  return `Buy ${packs} of ${entry.packQty} (${entry.packsToBuy * entry.packQty} ${entry.unit})`;
}

function itemLabel(entry: ReorderEntry): string {
  return entry.spec ? `${entry.name} ${entry.spec}` : entry.name;
}

function lineText(entry: ReorderEntry): string {
  const product = entry.supplier?.productName;
  const title = product ?? itemLabel(entry);
  const code = entry.supplier?.productCode
    ? ` (${entry.supplier.productCode})`
    : "";
  const count =
    entry.packsToBuy && entry.packsToBuy > 0 ? `${entry.packsToBuy} × ` : "";
  const pack = entry.packQty ? `, pack of ${entry.packQty}` : "";
  const what =
    product && product !== itemLabel(entry) ? ` — ${itemLabel(entry)}` : "";
  const phrase = minimumPhrase(entry);
  const left = entry.supplier
    ? ""
    : `: ${entry.quantity} left${phrase === null ? "" : `, ${phrase}`}`;
  const lines = [`- ${count}${title}${code}${pack}${what}${left}`];
  if (entry.supplier) lines.push(`  ${entry.supplier.url}`);
  return lines.join("\n");
}

/**
 * The plain-text shopping list that "Copy list" puts on the clipboard: the
 * lines grouped by supplier, each with how many packs, the product code and
 * the store address, and last the items that have no store link yet.
 */
export function shoppingList(entries: readonly ReorderEntry[]): string {
  if (entries.length === 0) return "";
  const groups = new Map<string, ReorderEntry[]>();
  for (const entry of entries) {
    const key = entry.supplier?.supplier || NO_STORE;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  const names = [...groups.keys()].sort((a, b) =>
    a === NO_STORE ? 1 : b === NO_STORE ? -1 : a.localeCompare(b, "en"),
  );
  const blocks = names.map(
    (name) => `${name}\n${(groups.get(name) ?? []).map(lineText).join("\n")}`,
  );
  return `Shopping list\n\n${blocks.join("\n\n")}\n`;
}
