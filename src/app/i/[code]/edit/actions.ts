"use server";

import type { Route } from "next";
import { refresh } from "next/cache";
import { RedirectType, redirect } from "next/navigation";
import {
  itemFormSchema,
  updateItemHandler,
} from "@/app/(app)/inventory/item-form";
import {
  errorState,
  type ItemFormState,
  readForm,
} from "@/components/inventory/form-state";
import { runAction } from "@/server/actions";
import { returnFor } from "./return-for";

/**
 * Saves the changes. The form posts `after=back` when the page Cancel names is
 * the entry before this one: the action then refreshes what the visitor will
 * see (the item, the list) and answers `saved`, and the form goes back to it
 * (no entry is added, and the form is not left in the history). Otherwise, and
 * for a post without a script, it redirects to the item replacing this entry.
 * A failure comes back as the form's state.
 */
export async function updateItemAction(
  _previous: ItemFormState,
  formData: FormData,
): Promise<ItemFormState> {
  const values = readForm(formData);
  const result = await runAction(itemFormSchema, values, updateItemHandler);
  if (!result.ok) return errorState(result.error, values);
  if (formData.get("after") === "back") {
    refresh();
    return { status: "saved" };
  }
  redirect(
    returnFor(formData.get("return"), result.data) as Route,
    RedirectType.replace,
  );
}
