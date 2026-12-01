/**
 * What the "Add bags" sheet decides, as pure functions (design-spec amendment
 * 44): the labels of its fields, which descriptions it sends, and the words of
 * its button. Nothing here touches the database or the DOM.
 */

import { ADD_BAGS_MAX, bagNames } from "@/lib/bags";

/** The count the sheet keeps: a whole number from 1 to 30. */
export function clampBagCount(count: number): number {
  if (!Number.isFinite(count)) return 1;
  return Math.min(ADD_BAGS_MAX, Math.max(1, Math.trunc(count)));
}

/** The names the fields carry before the press: "Bag 9", "Bag 10" ... from the next number the server read. */
export function bagFieldLabels(nextNumber: number, count: number): string[] {
  return bagNames(nextNumber, clampBagCount(count));
}

/**
 * The typed descriptions with one changed. The list keeps what was typed in
 * every field, also those the count has hidden, so lowering the count and
 * raising it again brings it back.
 */
export function withDescription(
  typed: readonly string[],
  index: number,
  text: string,
): string[] {
  const next = Array.from(
    { length: Math.max(typed.length, index + 1) },
    (_, i) => typed[i] ?? "",
  );
  next[index] = text;
  return next;
}

/** What one press sends: one entry for each field shown, none for the hidden ones; a blank field is null. */
export function descriptionsToSend(
  typed: readonly string[],
  count: number,
): (string | null)[] {
  return Array.from({ length: clampBagCount(count) }, (_, i) => {
    const text = (typed[i] ?? "").trim();
    return text === "" ? null : text;
  });
}

/** The primary button: "Add 1 bag", "Add 8 bags". */
export function addBagsButtonLabel(count: number): string {
  const n = clampBagCount(count);
  return `Add ${n} ${n === 1 ? "bag" : "bags"}`;
}

/** The name of the description field at `index` (the form's own field name). */
export function fieldName(index: number): string {
  return `description-${index}`;
}

/**
 * What Enter does in a description field: in every field but the last it moves
 * to the next field (the phone's keyboard calls that key "next"), and only in
 * the last ("done") does it send the sheet. A key that is part of typing with
 * an input method (composing) is left alone.
 */
export function enterGoesTo(
  key: string,
  composing: boolean,
  index: number,
  count: number,
): { next: string } | null {
  if (key !== "Enter" || composing) return null;
  const last = clampBagCount(count) - 1;
  return index < last ? { next: fieldName(index + 1) } : null;
}
