"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/actions";
import { saveDefaultMinimumHandler } from "./handlers";
import { saveDefaultMinimumSchema } from "./schemas";

/**
 * "Parts are low at or below": the default minimum, an instance-wide setting.
 * Every page that judges low or out depends on it, so a save draws every page
 * visited before again, not only this one.
 */
export async function saveDefaultMinimumAction(input: unknown) {
  const result = await runAction(
    saveDefaultMinimumSchema,
    input,
    saveDefaultMinimumHandler,
  );
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
