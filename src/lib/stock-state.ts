/**
 * How much of an item is on hand, as a state the UI and API both use.
 *
 * - "out": nothing left (quantity 0), whatever the minimum.
 * - "low": a minimum is in force and the quantity is above 0 but at or below it.
 * - "ok": anything else.
 *
 * The minimum in force (`minimumInForce`) is the item's own minimum when it has
 * one (0 included: never low); otherwise, for a part, the default minimum when
 * one is set; otherwise none. Pure and shared by server and client. The SQL
 * twin is `minQtyInForceSql` in src/server/services/minimum.ts;
 * src/server/services/minimum.test.ts checks every reader agrees with this file.
 */

export const STOCK_STATES = ["out", "low", "ok"] as const;
export type StockState = (typeof STOCK_STATES)[number];

export function stockState(
  quantity: number,
  minQty: number | null | undefined,
): StockState {
  if (quantity <= 0) return "out";
  if (minQty !== null && minQty !== undefined && quantity <= minQty) {
    return "low";
  }
  return "ok";
}

/** The minimum an item is judged on. A tool never takes the default. */
export function minimumInForce(
  item: { kind: "part" | "tool"; minQty: number | null },
  defaultMinQty: number | null,
): number | null {
  if (item.minQty !== null) return item.minQty;
  return item.kind === "part" ? defaultMinQty : null;
}

/** Whether the minimum in force is the default: the item has none of its own, yet one is in force. */
export function isDefaultMinimum(item: {
  minQty: number | null;
  minQtyInForce: number | null;
}): boolean {
  return item.minQty === null && item.minQtyInForce !== null;
}

/** Low, and only because of the default minimum: the item page's Reorder card says so (section 8.5). */
export function isLowByDefault(item: {
  state: StockState;
  minQty: number | null;
  minQtyInForce: number | null;
}): boolean {
  return item.state === "low" && isDefaultMinimum(item);
}

/** "minimum 20", "default minimum 10", or null when no minimum is in force. */
export function minimumPhrase(item: {
  minQty: number | null;
  minQtyInForce: number | null;
}): string | null {
  if (item.minQtyInForce === null) return null;
  return isDefaultMinimum(item)
    ? `default minimum ${item.minQtyInForce}`
    : `minimum ${item.minQtyInForce}`;
}
