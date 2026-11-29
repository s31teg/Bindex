"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/actions";
import { createRunHandler, runGridHandler } from "./handlers";
import { runActionSchema, runGridSchema } from "./schemas";

/**
 * Server actions of the run. `createRunAction` writes, and refreshes the
 * Inventory and the places pages as the place actions do. `loadRunGrid` is a
 * read action: it writes nothing and refreshes nothing.
 */

export async function createRunAction(input: unknown) {
  const result = await runAction(runActionSchema, input, createRunHandler);
  if (result.ok) {
    revalidatePath("/inventory", "layout");
    revalidatePath("/places", "layout");
  }
  return result;
}

export async function loadRunGrid(input: unknown) {
  return runAction(runGridSchema, input, runGridHandler);
}
