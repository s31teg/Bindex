"use server";

import type { Route } from "next";
import { refresh } from "next/cache";
import { RedirectType, redirect } from "next/navigation";
import { SCAN_PUT_AWAY_HREF } from "@/components/intake/place-links";
import {
  errorState,
  type ItemFormState,
  readForm,
} from "@/components/inventory/form-state";
import { withFrom } from "@/lib/navigation/from";
import { runAction } from "@/server/actions";
import {
  createItemHandler,
  itemFormSchema,
  looseLineFromForm,
} from "../item-form";

/**
 * Saves a new item, then opens its page, replacing the form's entry so the
 * browser's back never shows the blank form again. A failure comes back as the
 * form's state. Added from Put away's "Add it to Bindex" it goes back to the
 * scanner instead: the form posts `after=back` when the scanner is the entry
 * before this one (the action answers `saved` and the form goes back to it),
 * else the action redirects there, replacing.
 */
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
  if (formData.get("back") === "scan") {
    if (formData.get("after") === "back") {
      refresh();
      return { status: "saved" };
    }
    redirect(SCAN_PUT_AWAY_HREF as Route, RedirectType.replace);
  }
  const address = result.data.code ?? result.data.id;
  // Added from a place's page: the item page's Back returns there, and it
  // offers to add another (see SavedToast).
  const from = formData.get("fromPlace");
  const place = typeof from === "string" ? from.trim() : "";
  if (/^[A-Za-z0-9]{4,16}$/.test(place)) {
    const href = withFrom(`/i/${address}`, `/places/${place}`);
    redirect(
      `${href}${href.includes("?") ? "&" : "?"}added=1` as Route,
      RedirectType.replace,
    );
  }
  redirect(`/i/${address}` as Route, RedirectType.replace);
}
