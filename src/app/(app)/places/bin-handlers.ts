import "server-only";
import { z } from "zod";
import {
  type BinChange,
  HEIGHT_LIMITS,
  HEIGHT_MESSAGE,
  toCells,
} from "@/lib/bin-grid";
import type { ActionContext } from "@/server/actions";
import { NotFoundError, ValidationError } from "@/server/errors";
import {
  type AddGridResult,
  type ArrangeResult,
  addGrid,
  arrangeBins,
  type GridInfo,
  type GridUndo,
  type RemoveGridResult,
  type ResizeGridResult,
  removeGrid,
  resizeGrid,
  type SetHeightResult,
  setHeight,
} from "@/server/services/bins";
import { getItem } from "@/server/services/items";
import {
  assignLocation,
  moveStock,
  unassignLocation,
  undoMovement,
} from "@/server/services/stock";

/**
 * The work behind the Gridfinity server actions of the places screens: zod
 * schemas and handlers of the form (data, context) -> plain result, like
 * handlers.ts. The screens work in cells of 21 mm, the services' own language,
 * except for the size of a grid, which the owner types in units (whole or half)
 * and these handlers turn into cells. Nothing here checks the session or
 * refreshes a page.
 */

const id = z.string().min(1).max(100);

/** A rectangle of cells. */
const rect = z.strictObject({
  rowIdx: z.number().int().min(0).max(1000),
  colIdx: z.number().int().min(0).max(1000),
  rowSpan: z.number().int().min(1).max(1000),
  colSpan: z.number().int().min(1).max(1000),
});

/** A footprint in cells. */
const spans = z.strictObject({
  rowSpan: z.number().int().min(1).max(1000),
  colSpan: z.number().int().min(1).max(1000),
});

/** A height: a whole number from 1 to 30, or null; every refusal says the sentence. */
export const heightSchema = z
  .number()
  .int(HEIGHT_MESSAGE)
  .min(HEIGHT_LIMITS.min, HEIGHT_MESSAGE)
  .max(HEIGHT_LIMITS.max, HEIGHT_MESSAGE)
  .nullable();

/** One change to the bins of a grid, in cells (`BinChange`). Strict: a misspelt field is refused. */
const change = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("add"),
    rect,
    name: z.string().max(120).optional(),
    heightUnits: heightSchema.optional(),
  }),
  z.strictObject({ op: z.literal("place"), binId: id, rect }),
  z.strictObject({
    op: z.literal("moveTo"),
    binId: id,
    parentId: id.nullable(),
    rect: rect.optional(),
    spans: spans.optional(),
  }),
  z.strictObject({
    op: z.literal("liftOut"),
    binId: id,
    spans: spans.optional(),
  }),
  z.strictObject({
    op: z.literal("remove"),
    binId: id,
    spans: spans.optional(),
  }),
  z.strictObject({
    op: z.literal("restore"),
    binId: id,
    rect: rect.optional(),
    ifTaken: z.enum(["offGrid", "refuse"]).optional(),
    spans: spans.optional(),
  }),
  z.strictObject({ op: z.literal("delete"), binId: id }),
  z.strictObject({
    op: z.literal("setHeight"),
    binId: id,
    heightUnits: heightSchema,
  }),
]);

// --- The bins ---------------------------------------------------------------------------

export const arrangeSchema = z.object({
  gridId: id,
  changes: z.array(change).max(500),
});

/** Applies changes to a grid's bins; the answer's `undo` goes back with the same schema. */
export async function arrangeHandler(
  data: z.output<typeof arrangeSchema>,
  { db }: ActionContext,
): Promise<ArrangeResult> {
  // Optional fields left out stay left out: the service reads `undefined` as absent.
  return arrangeBins(db, data.gridId, data.changes as BinChange[]);
}

export const setHeightSchema = z.object({
  binId: id,
  heightUnits: heightSchema,
});

export async function setHeightHandler(
  data: z.output<typeof setHeightSchema>,
  { db }: ActionContext,
): Promise<SetHeightResult> {
  return setHeight(db, data.binId, data.heightUnits);
}

// --- The grid ---------------------------------------------------------------------------

/** Units across or front to back as the owner types them: a multiple of 0.5. */
const units = z.number().min(0.5).max(24);

export const addGridSchema = z.object({
  placeId: id,
  across: units,
  deep: units,
});

/** Turns units into cells; a quarter is refused with the sentence. */
function cellsOfUnits(across: number, deep: number) {
  try {
    return { rows: toCells(deep), cols: toCells(across) };
  } catch (error) {
    throw new ValidationError(
      error instanceof Error ? error.message : "Check the size of the grid.",
    );
  }
}

export async function addGridHandler(
  data: z.output<typeof addGridSchema>,
  { db }: ActionContext,
): Promise<AddGridResult> {
  const { rows, cols } = cellsOfUnits(data.across, data.deep);
  return addGrid(db, data.placeId, rows, cols);
}

export const placeIdSchema = z.object({ placeId: id });

export async function removeGridHandler(
  data: z.output<typeof placeIdSchema>,
  { db }: ActionContext,
): Promise<RemoveGridResult> {
  return removeGrid(db, data.placeId);
}

export const resizeGridSchema = z.object({
  placeId: id,
  across: units,
  deep: units,
  at: z.strictObject({
    cols: z.enum(["right", "left"]),
    rows: z.enum(["front", "back"]),
  }),
});

export async function resizeGridHandler(
  data: z.output<typeof resizeGridSchema>,
  { db }: ActionContext,
): Promise<ResizeGridResult> {
  const { rows, cols } = cellsOfUnits(data.across, data.deep);
  return resizeGrid(db, data.placeId, { rows, cols }, data.at);
}

export type { GridInfo, GridUndo };

// --- Put in a bin -----------------------------------------------------------------------

export const putInBinSchema = z.object({
  itemId: id,
  fromLocationId: id,
  toLocationId: id,
});

/** What a put in a bin did, and what takes it back. */
export type PutAnswer = {
  /** The movement to undo, or null for an item that lives there at 0 (nothing moved). */
  movementId: number | null;
  moved: number;
};

/**
 * Puts an item kept in a drawer into one of its bins: the whole quantity, one
 * ledger move (or, for an item that lives there at 0, a change of home). The
 * bin keeps its code and the drawer keeps its other rows.
 */
export async function putInBinHandler(
  data: z.output<typeof putInBinSchema>,
  { db, actor }: ActionContext,
): Promise<PutAnswer> {
  const item = await getItem(db, data.itemId);
  const source = item.stock.find(
    (row) => row.locationId === data.fromLocationId,
  );
  if (!source) {
    throw new NotFoundError("That item is not in that place any more.");
  }
  if (source.quantity === 0) {
    // One transaction: a failure of the second step must not leave two homes.
    await db.transaction(async (tx) => {
      await assignLocation(tx, data.itemId, data.toLocationId);
      await unassignLocation(tx, data.itemId, data.fromLocationId);
    });
    return { movementId: null, moved: 0 };
  }
  const result = await moveStock(
    db,
    {
      itemId: data.itemId,
      fromLocationId: data.fromLocationId,
      toLocationId: data.toLocationId,
      quantity: source.quantity,
      removeEmptySource: true,
    },
    actor,
  );
  return { movementId: result.movements[0].id, moved: result.quantity };
}

export const undoPutSchema = z.object({
  itemId: id,
  fromLocationId: id,
  toLocationId: id,
  movementId: z.number().int().min(1).nullable(),
});

/** Takes a put in a bin back: the reverse movement, or the old home for an item at 0. */
export async function undoPutHandler(
  data: z.output<typeof undoPutSchema>,
  { db, actor }: ActionContext,
): Promise<{ undone: boolean }> {
  if (data.movementId === null) {
    await assignLocation(db, data.itemId, data.fromLocationId);
    await unassignLocation(db, data.itemId, data.toLocationId);
    return { undone: true };
  }
  await undoMovement(db, data.movementId, actor);
  return { undone: true };
}
