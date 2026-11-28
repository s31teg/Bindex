import "server-only";
import type { z } from "zod";
import type { FoundItem } from "@/components/stock-check/types";
import type { ActionContext } from "@/server/actions";
import { searchItems } from "@/server/services/items";
import {
  abandonCheck,
  addFoundItem,
  type CommitSummary,
  type CountedLine,
  clearCount,
  commitCheck,
  countLine,
  markMatches,
} from "@/server/services/stock-checks";
import type {
  checkSchema,
  commitSchema,
  countSchema,
  lineSchema,
  searchSchema,
} from "./schemas";

/**
 * What the stock-check screens ask of the server. Each takes validated input
 * and the action context, so tests can call it with a test database.
 */

type Context = Pick<ActionContext, "db" | "actor">;

export async function countHandler(
  { checkId, itemId, locationId, countedQty }: z.output<typeof countSchema>,
  { db }: Context,
): Promise<CountedLine> {
  return countLine(db, checkId, { itemId, locationId, countedQty });
}

export async function matchesHandler(
  { checkId, itemId, locationId }: z.output<typeof lineSchema>,
  { db }: Context,
): Promise<CountedLine> {
  return markMatches(db, checkId, { itemId, locationId });
}

export async function clearHandler(
  { checkId, itemId, locationId }: z.output<typeof lineSchema>,
  { db }: Context,
): Promise<CountedLine> {
  return clearCount(db, checkId, { itemId, locationId });
}

export async function foundHandler(
  { checkId, itemId, locationId, countedQty }: z.output<typeof countSchema>,
  { db }: Context,
): Promise<CountedLine> {
  return addFoundItem(db, checkId, { itemId, locationId, countedQty });
}

/** Items to choose from for "Found something else here". */
export async function searchFoundHandler(
  { query }: z.output<typeof searchSchema>,
  { db }: Context,
): Promise<FoundItem[]> {
  const { items } = await searchItems(db, { query, limit: 8 });
  return items.map((item) => ({
    id: item.id,
    name: item.name,
    spec: item.spec,
    kind: item.kind,
    unit: item.unit,
    code: item.code,
  }));
}

export async function commitHandler(
  { checkId, treatUncountedAsZero }: z.output<typeof commitSchema>,
  { db, actor }: Context,
): Promise<CommitSummary> {
  return commitCheck(db, checkId, { treatUncountedAsZero }, actor);
}

export async function abandonHandler(
  { checkId }: z.output<typeof checkSchema>,
  { db }: Context,
): Promise<{ id: string }> {
  const header = await abandonCheck(db, checkId);
  return { id: header.id };
}
