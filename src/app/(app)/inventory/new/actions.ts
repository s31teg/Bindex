"use server";

import type { Route } from "next";
import { redirect } from "next/navigation";
import { SCAN_PUT_AWAY_HREF } from "@/components/intake/place-links";
import {
  errorState,
  type ItemFormState,
  readForm,
} from "@/components/inventory/form-state";
import { runAction } from "@/server/actions";
import {
  createItemHandler,
  itemFormSchema,
  looseLineFromForm,
} from "../item-form";

/** Saves a new item, then opens its page. A failure comes back as the form's state. */
export async function createItemAction(
  _previous: ItemFormState,
  formData: FormData,
): Promise<ItemFormState> {
  const values = readForm(formData);
  const looseLine = looseLineFromForm(formData);
  const result = await runAction(itemFormSchema, values, (data, context) =>
    createItemHandler(data, context, looseLine ? { looseLine } : {}),
  );
  if (!result.ok) return errorState(result.error, values);
  // Added from Put away's "Add it to Bindex": back to the scanner, to put the next packet away.
  if (formData.get("back") === "scan") redirect(SCAN_PUT_AWAY_HREF as Route);
  const address = result.data.code ?? result.data.id;
  // Added from a place's page: the item page's Back returns there, and it
  // offers to add another (see SavedToast).
  const from = formData.get("fromPlace");
  const place = typeof from === "string" ? from.trim() : "";
  if (/^[A-Za-z0-9]{4,16}$/.test(place)) {
    redirect(
      `/i/${address}?from=${encodeURIComponent(`/places/${place}`)}&added=1` as Route,
    );
  }
  redirect(`/i/${address}` as Route);
}
