/**
 * How much of an item is on hand, as a state the UI and API both use.
 *
 * - "out": nothing left (quantity 0), whether or not a minimum is set.
 * - "low": a minimum is set and the quantity is above 0 but at or below it.
 * - "ok": anything else.
 *
 * Pure and shared by server and client. The SQL used by the item search
 * repeats these rules; src/server/services/items.test.ts checks they agree.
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
