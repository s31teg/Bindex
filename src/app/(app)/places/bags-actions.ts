"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, runAction } from "@/server/actions";
import {
  addBagsHandler,
  addBagsSchema,
  undoAddBagsHandler,
  undoAddBagsSchema,
} from "./bags-handlers";

/**
 * Server actions of "Add bags". Each is runAction(schema, input, handler) and,
 * when it changed something, refreshes the places pages.
 */

function changed<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) revalidatePath("/places", "layout");
  return result;
}

export async function addBagsAction(input: unknown) {
  return changed(await runAction(addBagsSchema, input, addBagsHandler));
}

export async function undoAddBagsAction(input: unknown) {
  return changed(await runAction(undoAddBagsSchema, input, undoAddBagsHandler));
}
