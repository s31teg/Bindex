"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, runAction } from "@/server/actions";
import {
  addGridHandler,
  addGridSchema,
  arrangeHandler,
  arrangeSchema,
  placeIdSchema,
  putInBinHandler,
  putInBinSchema,
  removeGridHandler,
  resizeGridHandler,
  resizeGridSchema,
  setHeightHandler,
  setHeightSchema,
  undoPutHandler,
  undoPutSchema,
} from "./bin-handlers";

/**
 * Server actions of the Gridfinity screens. Each is runAction(schema, input,
 * handler) and, when it changed something, refreshes the places pages (and the
 * inventory, which shows where things are).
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

/** Changes the bins of a grid (add, move, swap, resize, lift out, put back, remove); also what an Undo sends. */
export async function arrangeBinsOn(input: unknown) {
  return changed(await runAction(arrangeSchema, input, arrangeHandler));
}

/** A bin's height, from its Height card or the height field. */
export async function setBinHeight(input: unknown) {
  return changed(await runAction(setHeightSchema, input, setHeightHandler));
}

export async function addBinGrid(input: unknown) {
  return changed(await runAction(addGridSchema, input, addGridHandler));
}

export async function removeBinGrid(input: unknown) {
  return changed(await runAction(placeIdSchema, input, removeGridHandler));
}

export async function resizeBinGrid(input: unknown) {
  return changed(await runAction(resizeGridSchema, input, resizeGridHandler));
}

export async function putInBin(input: unknown) {
  return changed(await runAction(putInBinSchema, input, putInBinHandler), true);
}

export async function undoPutInBin(input: unknown) {
  return changed(await runAction(undoPutSchema, input, undoPutHandler), true);
}
