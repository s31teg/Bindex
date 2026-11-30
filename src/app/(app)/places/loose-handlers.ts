import "server-only";
import { z } from "zod";
import { LOOSE_LINES_MAX } from "@/lib/loose";
import type { ActionContext } from "@/server/actions";
import {
  dismissSuggestion,
  type LooseContents,
  removeLooseLine,
  removePlacePhoto,
  saveLooseLines,
} from "@/server/services/loose-contents";

/**
 * The work behind the four server actions of the Loose contents card
 * (design-spec amendment 42): zod schemas and handlers of the form
 * (data, context) -> plain result, like handlers.ts. The upload of a place's
 * photo and the reading go to the REST routes, not here. Nothing here checks
 * the session or refreshes a page.
 */

const placeId = z.string().min(1).max(100);

/** The same bounds as the REST route: the service then cleans and enforces 80 and 50 after cleaning. */
const LINE_INPUT_MAX = 200;

export const saveLooseListSchema = z.strictObject({
  placeId,
  lines: z.array(z.string().max(LINE_INPUT_MAX)).max(LOOSE_LINES_MAX),
  rev: z.number().int().min(0),
  /** The `at` of the suggestion the list was made from. */
  reviewed: z.iso.datetime({ offset: true }).optional(),
});

export const removeLooseLineSchema = z.strictObject({
  placeId,
  line: z.string().min(1).max(LINE_INPUT_MAX),
});

export const placeOnlySchema = z.strictObject({ placeId });

/** Replaces the list; a stale `rev` is a ConflictError that carries the current list. */
export async function saveLooseListHandler(
  data: z.output<typeof saveLooseListSchema>,
  { db }: ActionContext,
): Promise<LooseContents> {
  return saveLooseLines(db, data.placeId, {
    lines: data.lines,
    rev: data.rev,
    ...(data.reviewed === undefined ? {} : { reviewed: data.reviewed }),
  });
}

/** Takes one line off the list; the answer holds the list as it is now, for Undo. */
export async function removeLooseLineHandler(
  data: z.output<typeof removeLooseLineSchema>,
  { db }: ActionContext,
): Promise<{ removed: boolean; contents: LooseContents }> {
  return removeLooseLine(db, data.placeId, data.line);
}

export async function dismissSuggestionHandler(
  data: z.output<typeof placeOnlySchema>,
  { db }: ActionContext,
): Promise<LooseContents> {
  return dismissSuggestion(db, data.placeId);
}

/** Removes the place's photo; the list stays. */
export async function removePlacePhotoHandler(
  data: z.output<typeof placeOnlySchema>,
  { db }: ActionContext,
): Promise<{ removedPhotoId: string | null }> {
  return removePlacePhoto(db, data.placeId);
}
