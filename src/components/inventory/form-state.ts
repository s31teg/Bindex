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

/**
 * What a store match found with Find puts in the Name and Spec fields: the
 * name and size of the matched variant's wording, for a field that is empty
 * now. Text the owner typed is never replaced. The spec is written the way the
 * field shows it on blur (M4x10 as M4×10). `line` is the Product name the
 * match filled in.
 */
export function fillFromMatch(
  current: { name: string; spec: string; material: string },
  line: string,
): { name?: string; spec?: string } {
  const fill = nameAndSpecToFill(current, line);
  return {
    ...(fill.name ? { name: fill.name } : {}),
    ...(fill.spec ? { spec: formatSpec(fill.spec) } : {}),
  };
}
