/**
 * The default minimum, in words and numbers: a part with no minimum of its own
 * is low at or below it. Pure and browser-safe. Every sentence that belongs to
 * the setting lives here, so the Settings card, its handler and the tests share
 * one copy. The rule itself is `minimumInForce` in ./stock-state.
 */

import { minimumInForce, stockState } from "./stock-state";

/** The largest default minimum; also the bound of a part's own minimum. */
export const DEFAULT_MIN_QTY_MAX = 1_000_000_000;

export const DEFAULT_MIN_QTY_ERROR =
  "Enter a whole number from 1 to 1,000,000,000, or leave the field empty.";

export const DEFAULT_MIN_QTY_HELP =
  "Applies to every part with no minimum of its own. A part's own minimum wins; set it to 0 to make that part never low. Tools are not affected. Empty: no default.";

/** The words that open an item page's Reorder card link (section 8.5). */
export const SET_OWN_MINIMUM = "Set its own minimum";

export type ParsedDefaultMinimum = { value: number | null } | { error: string };

/** Reads what the owner typed: empty is "no default", else a whole number from 1 to the maximum. */
export function parseDefaultMinimum(text: string): ParsedDefaultMinimum {
  const trimmed = text.trim();
  if (trimmed === "") return { value: null };
  if (!/^\d{1,10}$/.test(trimmed)) return { error: DEFAULT_MIN_QTY_ERROR };
  const value = Number(trimmed);
  if (value < 1 || value > DEFAULT_MIN_QTY_MAX) {
    return { error: DEFAULT_MIN_QTY_ERROR };
  }
  return { value };
}

/** Whether the text in the field is the number `value` (null: an empty field). */
export function entryIs(text: string, value: number | null): boolean {
  const typed = parseDefaultMinimum(text);
  return "value" in typed && typed.value === value;
}

/**
 * What the server sends so the card can count live: how many items are low by
 * their own minimum, and how many active parts with no own minimum hold each
 * quantity above 0.
 */
export type LowPreview = {
  lowByOwnMinimum: number;
  partsWithNoMinimum: { quantity: number; count: number }[];
};

/** How many items would be low with this default (null: no default). */
export function lowCountWith(
  preview: LowPreview,
  defaultMinQty: number | null,
): number {
  const minimum = minimumInForce({ kind: "part", minQty: null }, defaultMinQty);
  let total = preview.lowByOwnMinimum;
  for (const bucket of preview.partsWithNoMinimum) {
    if (stockState(bucket.quantity, minimum) === "low") total += bucket.count;
  }
  return total;
}

function items(n: number): string {
  return n === 1 ? "1 item" : `${n} items`;
}

/** The line under the field: what the stored number does, or what a typed one would do. */
export function previewSentence(
  preview: LowPreview,
  stored: number | null,
  typed: ParsedDefaultMinimum,
): string {
  if ("error" in typed) return "";
  const now = lowCountWith(preview, stored);
  if (typed.value === stored) {
    if (stored === null) return `${items(now)} low now.`;
    const byDefault = now - lowCountWith(preview, null);
    return `${items(now)} low now, ${byDefault} by the default.`;
  }
  const would = lowCountWith(preview, typed.value);
  const lead = typed.value === null ? "With no default" : `With ${typed.value}`;
  return `${lead}, ${items(would)} would be low, against ${now} now.`;
}

/** The note after a save. */
export function savedSentence(value: number | null): string {
  return value === null
    ? "Saved. No default minimum: a part with no minimum of its own is never low."
    : `Saved. Parts with no minimum of their own are low at or below ${value}.`;
}

/** A Minimum field's help, with what an empty field means while a default is set. */
export function minimumHelp(
  base: string,
  defaultMinQty: number | null,
): string {
  if (defaultMinQty === null) return base;
  return `${base} Empty: the default, ${defaultMinQty}. 0: never low.`;
}

/** The first line of the Reorder card of a part that is low only by the default. */
export function defaultMinimumLine(value: number): string {
  return `Low at or below ${value}, the default minimum.`;
}
