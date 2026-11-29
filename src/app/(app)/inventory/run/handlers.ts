import "server-only";
import type { z } from "zod";
import type { ActionContext } from "@/server/actions";
import { createRun, type RunGrid, runGrid } from "@/server/services/item-runs";
import type { runActionSchema, runGridSchema } from "./schemas";

/**
 * What the run's actions do, apart from the "use server" file that exposes
 * them. Each takes validated input and the action context, so tests call it
 * with a test database. Nothing here prints a label.
 */

type Context = Pick<ActionContext, "db" | "actor">;

/** The codes of what a run made and of what was already there. */
export type RunDone = {
  /** Short codes of the items the run created, in line order. */
  added: string[];
  /** Short codes of the items that were already there, in line order. */
  had: string[];
};

export async function createRunHandler(
  data: z.output<typeof runActionSchema>,
  { db, actor }: Context,
): Promise<RunDone> {
  const { lines } = await createRun(db, data, actor);
  const codes = (status: "created" | "existing") =>
    lines.flatMap((line) =>
      line.status === status && line.item.code ? [line.item.code] : [],
    );
  return { added: codes("created"), had: codes("existing") };
}

export async function runGridHandler(
  data: z.output<typeof runGridSchema>,
  { db }: Pick<ActionContext, "db">,
): Promise<RunGrid> {
  return runGrid(db, {
    kind: data.kind,
    split: data.split,
    placeId: data.placeId,
  });
}
