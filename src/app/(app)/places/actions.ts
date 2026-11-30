"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, runAction } from "@/server/actions";
import {
  addCompartmentHandler,
  addCompartmentSchema,
  archivePlaceHandler,
  assignHomeHandler,
  assignHomeSchema,
  boxMapHandler,
  boxMapSchema,
  createBoxHandler,
  createBoxSchema,
  createPlaceHandler,
  createPlaceSchema,
  deletePlaceHandler,
  mergeHandler,
  mergeSchema,
  movePlaceHandler,
  movePlaceSchema,
  placeIdSchema,
  removalStateHandler,
  resizeBoxHandler,
  resizeBoxSchema,
  resizePlanHandler,
  resizePlanSchema,
  searchItemsHandler,
  searchItemsSchema,
  splitHandler,
  splitPlanHandler,
  splitPlanSchema,
  splitSchema,
  takeOutHandler,
  takeOutSchema,
  unarchivePlaceHandler,
  undoHandler,
  undoSchema,
  updatePlaceHandler,
  updatePlaceSchema,
} from "./handlers";

/**
 * Server actions of the places screens. Each is runAction(schema, input,
 * handler) and, when it changed something, refreshes the places pages (and the
 * inventory, which shows where things are). Reads that change nothing skip it.
 */

function changed<T>(
  result: ActionResult<T>,
  stockToo = false,
): ActionResult<T> {
  if (result.ok) {
    revalidatePath("/places", "layout");
    if (stockToo) revalidatePath("/inventory", "layout");
  }
  return result;
}

export async function createPlace(input: unknown) {
  return changed(await runAction(createPlaceSchema, input, createPlaceHandler));
}

export async function createBox(input: unknown) {
  return changed(await runAction(createBoxSchema, input, createBoxHandler));
}

export async function updatePlace(input: unknown) {
  return changed(
    await runAction(updatePlaceSchema, input, updatePlaceHandler),
    true,
  );
}

export async function movePlace(input: unknown) {
  return changed(
    await runAction(movePlaceSchema, input, movePlaceHandler),
    true,
  );
}

export async function archivePlace(input: unknown) {
  return changed(
    await runAction(placeIdSchema, input, archivePlaceHandler),
    true,
  );
}

/**
 * What archiving or deleting the place would do right now (getRemovalState):
 * a read, so nothing is refreshed. A press of Archive or Delete asks it, so
 * the card acts on what is true now and not on what the page loaded with.
 */
export async function loadRemovalState(input: unknown) {
  return runAction(placeIdSchema, input, removalStateHandler);
}

export async function unarchivePlace(input: unknown) {
  return changed(
    await runAction(placeIdSchema, input, unarchivePlaceHandler),
    true,
  );
}

export async function deletePlace(input: unknown) {
  return changed(
    await runAction(placeIdSchema, input, deletePlaceHandler),
    true,
  );
}

export async function resizeBox(input: unknown) {
  return changed(await runAction(resizeBoxSchema, input, resizeBoxHandler));
}

/** What a resize would remove and add: a read, so nothing is refreshed. */
export async function resizePlan(input: unknown) {
  return runAction(resizePlanSchema, input, resizePlanHandler);
}

export async function addCompartment(input: unknown) {
  return changed(
    await runAction(addCompartmentSchema, input, addCompartmentHandler),
  );
}

export async function mergeCompartments(input: unknown) {
  return changed(await runAction(mergeSchema, input, mergeHandler));
}

export async function splitCompartment(input: unknown) {
  return changed(await runAction(splitSchema, input, splitHandler));
}

/** What a split would do and where each part would go: a read, so nothing is refreshed. */
export async function splitPlan(input: unknown) {
  return runAction(splitPlanSchema, input, splitPlanHandler);
}

export async function takeOut(input: unknown) {
  return changed(await runAction(takeOutSchema, input, takeOutHandler), true);
}

export async function undoTakeOut(input: unknown) {
  return changed(await runAction(undoSchema, input, undoHandler), true);
}

export async function searchItemsToPlace(input: unknown) {
  return runAction(searchItemsSchema, input, searchItemsHandler);
}

export async function giveItemThisHome(input: unknown) {
  return changed(
    await runAction(assignHomeSchema, input, assignHomeHandler),
    true,
  );
}

export async function loadBoxMap(input: unknown) {
  return runAction(boxMapSchema, input, boxMapHandler);
}
