import type { ItemKind } from "@/lib/domain";
import { FORM_FIELDS, type FormValues } from "./form-state";

/** A blank form: a tool starts with one, a part with none. */
export function emptyForm(kind: ItemKind): FormValues {
  const values = Object.fromEntries(
    FORM_FIELDS.map((field) => [field, ""]),
  ) as FormValues;
  values.kind = kind;
  values.quantity = kind === "tool" ? "1" : "0";
  return values;
}

/** What the form starts with when editing an item. */
export function formFromItem(item: {
  id: string;
  kind: ItemKind;
  name: string;
  spec: string | null;
  material: string | null;
  category: string | null;
  minQty: number | null;
  notes: string | null;
  labelQty: number | null;
  /** The one place it lives in, when there is exactly one. */
  locationId: string | null;
  link: {
    url: string;
    supplier: string;
    productName: string | null;
    productCode: string | null;
    packQty: number | null;
  } | null;
}): FormValues {
  const values = emptyForm(item.kind);
  values.itemId = item.id;
  values.name = item.name;
  values.spec = item.spec ?? "";
  values.material = item.material ?? "";
  values.category = item.category ?? "";
  values.minQty = item.minQty === null ? "" : String(item.minQty);
  values.notes = item.notes ?? "";
  values.locationId = item.locationId ?? "";
  values.quantity = "0";
  values.bagged = item.labelQty === null ? "" : "on";
  values.labelQty = item.labelQty === null ? "" : String(item.labelQty);
  if (item.link) {
    values.supplierUrl = item.link.url;
    values.supplierName = item.link.supplier;
    values.productName = item.link.productName ?? "";
    values.productCode = item.link.productCode ?? "";
    values.packQty =
      item.link.packQty === null ? "" : String(item.link.packQty);
  }
  return values;
}
