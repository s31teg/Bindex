"use server";

import type { Route } from "next";
import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { type ActionResult, runAction } from "@/server/actions";
import {
  abandonHandler,
  clearHandler,
  commitHandler,
  confirmStartHandler,
  countHandler,
  foundHandler,
  matchesHandler,
  searchFoundHandler,
} from "./handlers";
import {
  checkSchema,
  commitSchema,
  confirmStartSchema,
  countSchema,
  lineSchema,
  searchSchema,
} from "./schemas";

/**
 * Counting runs from the check page itself, so a successful count refreshes
 * that page: the figures on it (progress, map, review link) come back in the
 * same response as the result.
 */
async function refreshed<T>(result: ActionResult<T>): Promise<ActionResult<T>> {
  if (result.ok) refresh();
  return result;
}

export async function countLineAction(input: unknown) {
  return refreshed(await runAction(countSchema, input, countHandler));
}

export async function markMatchesAction(input: unknown) {
  return refreshed(await runAction(lineSchema, input, matchesHandler));
}

export async function clearCountAction(input: unknown) {
  return refreshed(await runAction(lineSchema, input, clearHandler));
}

export async function addFoundItemAction(input: unknown) {
  return refreshed(await runAction(countSchema, input, foundHandler));
}

export async function searchFoundItemsAction(input: unknown) {
  return runAction(searchSchema, input, searchFoundHandler);
}

/** Finishing writes stock movements, so what shows stock anywhere is stale. */
export async function commitCheckAction(input: unknown) {
  const result = await runAction(commitSchema, input, commitHandler);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function abandonCheckAction(input: unknown) {
  const result = await runAction(checkSchema, input, abandonHandler);
  if (result.ok) revalidatePath("/check", "layout");
  return result;
}

/**
 * The confirm page's "Start the check" (a form post). Goes to the check; when
 * the place is not found it goes back to /check/start, which says so.
 */
export async function confirmStartCheckAction(
  formData: FormData,
): Promise<void> {
  const place = formData.get("place");
  const result = await runAction(
    confirmStartSchema,
    { place },
    confirmStartHandler,
  );
  if (result.ok) {
    revalidatePath("/check", "layout");
    redirect(`/check/${result.data.checkId}` as Route);
  }
  const wanted = typeof place === "string" ? place : "";
  redirect(`/check/start?place=${encodeURIComponent(wanted)}` as Route);
}
