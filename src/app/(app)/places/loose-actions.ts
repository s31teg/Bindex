"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, runAction } from "@/server/actions";
import {
  dismissSuggestionHandler,
  placeOnlySchema,
  removeLooseLineHandler,
  removeLooseLineSchema,
  removePlacePhotoHandler,
  saveLooseListHandler,
  saveLooseListSchema,
} from "./loose-handlers";

/**
 * Server actions of the Loose contents card. Each is runAction(schema, input,
 * handler) and, when it changed something, refreshes the places pages and
 * Inventory (which finds a place by its list). Uploading the photo and reading
 * it are not here: they are calls to the REST routes.
 */

function changed<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) {
    revalidatePath("/places", "layout");
    revalidatePath("/inventory", "layout");
  }
  return result;
}

export async function saveLooseListAction(input: unknown) {
  return changed(
    await runAction(saveLooseListSchema, input, saveLooseListHandler),
  );
}

export async function removeLooseLineAction(input: unknown) {
  return changed(
    await runAction(removeLooseLineSchema, input, removeLooseLineHandler),
  );
}

export async function dismissSuggestionAction(input: unknown) {
  return changed(
    await runAction(placeOnlySchema, input, dismissSuggestionHandler),
  );
}

export async function removePlacePhotoAction(input: unknown) {
  return changed(
    await runAction(placeOnlySchema, input, removePlacePhotoHandler),
  );
}
