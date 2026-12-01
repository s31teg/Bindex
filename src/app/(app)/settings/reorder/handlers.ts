import "server-only";
import type { z } from "zod";
import type { Note } from "@/components/printing/note";
import { savedSentence } from "@/lib/default-minimum";
import type { ActionContext } from "@/server/actions";
import { setDefaultMinQty } from "@/server/services/minimum";
import type { saveDefaultMinimumSchema } from "./schemas";

type Ctx = Pick<ActionContext, "db">;

/**
 * Saves the default minimum, or removes it (null). It opens nothing, so it
 * needs no password while sign-in is off, like the other label settings.
 */
export async function saveDefaultMinimumHandler(
  data: z.output<typeof saveDefaultMinimumSchema>,
  { db }: Ctx,
): Promise<Note> {
  const value = await setDefaultMinQty(db, data.defaultMinQty);
  return {
    tone: "ok",
    text: savedSentence(value),
    ...(value === null
      ? {}
      : { link: { href: "/inventory?filter=low", label: "Show what is low" } }),
  };
}
