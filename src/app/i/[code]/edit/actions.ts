"use server";

import type { Route } from "next";
import { redirect } from "next/navigation";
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

/** Saves the changes, then opens the item's page. A failure comes back as the form's state. */
export async function updateItemAction(
  _previous: ItemFormState,
  formData: FormData,
): Promise<ItemFormState> {
  const values = readForm(formData);
  const result = await runAction(itemFormSchema, values, updateItemHandler);
  if (!result.ok) return errorState(result.error, values);
  redirect(`/i/${result.data.code ?? result.data.id}` as Route);
}
