import { minimumPhrase } from "@/lib/stock-state";
import type { ScanItem } from "./types";

/**
 * What the Take out toast says about the stock that is left: "None left.",
 * "6 left.", "6 left. Low, minimum 20." or "6 left. Low, default minimum 10."
 * A minimum of 0 is never low, so it never prints.
 */
export function leftText(
  item: Pick<ScanItem, "quantity" | "state" | "min" | "minByDefault">,
): string {
  if (item.quantity === 0) return "None left.";
  if (item.state === "low") {
    const phrase = item.min
      ? minimumPhrase({
          minQty: item.minByDefault ? null : item.min,
          minQtyInForce: item.min,
        })
      : null;
    return `${item.quantity} left. Low${phrase ? `, ${phrase}` : ""}.`;
  }
  return `${item.quantity} left.`;
}
