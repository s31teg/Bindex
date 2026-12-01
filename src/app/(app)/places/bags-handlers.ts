import "server-only";
import { z } from "zod";
import { ADD_BAGS_MAX, bagsAddedWords, DESCRIPTION_MAX } from "@/lib/bags";
import type { ActionContext } from "@/server/actions";
import { addBags, undoAddBags } from "@/server/services/bags";

/**
 * The work behind the two server actions of "Add bags" (design-spec amendment
 * 44): zod schemas and handlers of the form (data, context) -> plain result,
 * like handlers.ts. Nothing here checks the session or refreshes a page.
 */

const id = z.string().min(1).max(100);

const COUNT = `Add 1 to ${ADD_BAGS_MAX} bags at a time.`;

export const addBagsSchema = z.strictObject({
  boxId: id,
  /** One entry per bag, in order; null or empty for a bag with no description. */
  descriptions: z
    .array(
      z
        .string()
        .max(
          DESCRIPTION_MAX,
          `A description can be at most ${DESCRIPTION_MAX} characters.`,
        )
        .nullable(),
    )
    .min(1, COUNT)
    .max(ADD_BAGS_MAX, COUNT),
});

/** What the sheet needs back: the toast's words from the names the server made, and what an Undo sends. */
export type BagsAdded = {
  box: { id: string; code: string | null; name: string };
  /** The names the server gave, in order: they can differ from the field labels when another device added bags meanwhile. */
  names: string[];
  /** "Added Bags 9 to 16 to Box 07." */
  words: string;
  undo: { bagIds: string[] };
};

export async function addBagsHandler(
  data: z.output<typeof addBagsSchema>,
  { db }: ActionContext,
): Promise<BagsAdded> {
  const result = await addBags(
    db,
    data.boxId,
    data.descriptions.map((description) => ({ description })),
  );
  const names = result.bags.map((bag) => bag.name);
  return {
    box: result.box,
    names,
    words: bagsAddedWords(names, result.box.name),
    undo: result.undo,
  };
}

export const undoAddBagsSchema = z.strictObject({
  boxId: id,
  bagIds: z.array(id).min(1, COUNT).max(ADD_BAGS_MAX, COUNT),
});

export async function undoAddBagsHandler(
  data: z.output<typeof undoAddBagsSchema>,
  { db }: ActionContext,
): Promise<{ removed: number }> {
  return undoAddBags(db, data.boxId, data.bagIds);
}
