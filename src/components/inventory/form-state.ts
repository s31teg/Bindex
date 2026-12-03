/**
 * What the add and edit form sends and gets back. No server code: the form
 * (a Client Component) and the server actions both import it.
 */

import { nameAndSpecToFill } from "@/lib/product-code";
import { formatSpec } from "@/lib/spec";

/** Every field the form posts. A field the browser leaves out is read as empty. */
export const FORM_FIELDS = [
  "itemId",
  "kind",
  "name",
  "spec",
  "material",
  "category",
  "minQty",
  "notes",
  "locationId",
  "quantity",
  "bagged",
  "labelQty",
  "supplierUrl",
  "supplierName",
  "productName",
  "productCode",
  "packQty",
  /** From Put away's "Add it to Bindex": the packet's barcode, remembered for the new item when it is saved. */
  "barcode",
  /**
   * The picture the owner chose (design-spec amendment 48): "" when the picture
   * was not touched in this visit (what is stored stays), "automatic" for Bindex
   * decides, otherwise the choice as JSON. See `encodeFormPicture`.
   */
  "picture",
] as const;
export type FormField = (typeof FORM_FIELDS)[number];

export type FormValues = Record<FormField, string>;

/** The form's fields as strings, every one present. */
export function readForm(formData: FormData): FormValues {
  const values = {} as FormValues;
  for (const field of FORM_FIELDS) {
    const value = formData.get(field);
    values[field] = typeof value === "string" ? value : "";
  }
  return values;
}

/** What a failed save hands back: where to show each message, and what was typed. */
export type ItemFormState =
  | { status: "idle" }
  /**
   * The item is saved and the form has nothing to show: the form goes back to
   * the page Cancel names (it was posted `after=back`), once for this result.
   * Without a script the action redirects instead and this is never seen.
   */
  | { status: "saved" }
  | {
      status: "error";
      /** A message for the whole form, when it belongs to no field. */
      message: string | null;
      fields: Partial<Record<FormField, string>>;
      values: FormValues;
    };

export const IDLE: ItemFormState = { status: "idle" };

/** Turns a failed action into the form's state. */
export function errorState(
  error: { message: string; fields?: Record<string, string> },
  values: FormValues,
): ItemFormState {
  const fields: Partial<Record<FormField, string>> = {};
  for (const [key, message] of Object.entries(error.fields ?? {})) {
    if ((FORM_FIELDS as readonly string[]).includes(key)) {
      fields[key as FormField] = message;
    }
  }
  const placed = Object.keys(fields).length > 0;
  return {
    status: "error",
    message: placed ? null : error.message,
    fields,
    values,
  };
}

/**
 * What "Quantity printed on the label" holds after the bag switch or the
 * starting quantity changes. A bag usually holds what is being added, so the
 * field follows the starting quantity until the person types a number of their
 * own; from then on it is theirs. Zero or nothing leaves it empty (a label
 * states a quantity of at least one).
 */
export function bagLabelQty(
  current: string,
  typedByPerson: boolean,
  startingQuantity: number,
): string {
  if (typedByPerson) return current;
  return startingQuantity > 0 ? String(startingQuantity) : "";
}

/** The name and size the last store match wrote into the form, as written. */
export type MatchFilled = { name?: string; spec?: string };

const sameText = (a: string, b: string | undefined) =>
  b !== undefined && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The spec as the field shows it, so "M4x10" and "M4×10" are one. */
const sameSpec = (a: string, b: string | undefined) =>
  b !== undefined && formatSpec(a.trim()) === formatSpec(b.trim());

/**
 * What a store match found with Find puts in the Name and Spec fields: the
 * name and size of the matched variant's wording, for a field that is empty
 * now, or that still holds what the last match put there (`filled`: a second
 * Find for another product replaces it). Text the owner typed is never
 * replaced. The spec is written the way the field shows it on blur (M4x10 as
 * M4×10). `line` is the Product name the match filled in.
 */
export function fillFromMatch(
  current: { name: string; spec: string; material: string },
  line: string,
  filled: MatchFilled = {},
): { name?: string; spec?: string } {
  const fill = nameAndSpecToFill(
    {
      name: sameText(current.name, filled.name) ? "" : current.name,
      spec: sameSpec(current.spec, filled.spec) ? "" : current.spec,
      material: current.material,
    },
    line,
  );
  return {
    ...(fill.name ? { name: fill.name } : {}),
    ...(fill.spec ? { spec: formatSpec(fill.spec) } : {}),
  };
}

/**
 * What the match now owns after it wrote `fill`: the fields it wrote, and a
 * field it wrote before that nobody has changed since. A field the owner
 * typed in is not listed, so the next match leaves it alone.
 */
export function matchFilledAfter(
  current: { name: string; spec: string },
  fill: { name?: string; spec?: string },
  filled: MatchFilled,
): MatchFilled {
  const out: MatchFilled = {};
  const name =
    fill.name ??
    (sameText(current.name, filled.name) ? filled.name : undefined);
  const spec =
    fill.spec ??
    (sameSpec(current.spec, filled.spec) ? filled.spec : undefined);
  if (name !== undefined) out.name = name;
  if (spec !== undefined) out.spec = spec;
  return out;
}

/** The most a pack size may start the quantity at: the form's own limit. */
const MAX_START = 1_000_000;

/**
 * The starting quantity after a match gave a pack size: the pack size, when
 * nothing has been counted yet (the quantity is 0), as the draft's Find does.
 * A quantity the person set is kept. Null leaves it alone.
 */
export function startQuantityFromMatch(
  current: number,
  packQty: string,
): number | null {
  if (current > 0 || !/^\d{1,7}$/.test(packQty.trim())) return null;
  const pack = Number(packQty);
  return pack >= 1 && pack <= MAX_START ? pack : null;
}
