import "server-only";
import { z } from "zod";
import {
  type BinChange,
  changeToCells,
  changeToUnits,
  HEIGHT_LIMITS,
  HEIGHT_MESSAGE,
  StepError,
  toCells,
  toUnits,
  type UnitBinChange,
} from "@/lib/bin-grid";
import { ValidationError } from "@/server/errors";
import type { GridInfo, GridUndo } from "@/server/services/bins";

/**
 * What the REST routes of bin grids share. The API speaks units of 42 mm in
 * steps of 0.5 (a drawer is "9 x 6", a bin "col 0, row 0, 1 across, 5 deep");
 * the services keep cells of 21 mm. A number that is not a multiple of 0.5 is a
 * 400 with the sentence of `STEP_MESSAGE`.
 */

/** Units to cells; a quarter is a ValidationError with the sentence. */
export function cellsOf(units: number): number {
  try {
    return toCells(units);
  } catch (error) {
    if (error instanceof StepError) throw new ValidationError(error.message);
    throw error;
  }
}

/** A height: a whole number from 1 to 30, or null, with the sentence on every refusal. */
export const heightSchema = z
  .number()
  .int(HEIGHT_MESSAGE)
  .min(HEIGHT_LIMITS.min, HEIGHT_MESSAGE)
  .max(HEIGHT_LIMITS.max, HEIGHT_MESSAGE)
  .nullable();

/** A size or position in units: any number here, steps of 0.5 are checked by `cellsOf`. */
const unitsNumber = z.number();

/** A position counts from the back-left corner, so it is 0 or more; the answer speaks units. */
const POSITION_MESSAGE = "A position is 0 units or more, in units of 42 mm.";
const SIZE_MESSAGE = "A size is more than 0 units, in units of 42 mm.";
const position = z.number().min(0, POSITION_MESSAGE);
const size = z.number().gt(0, SIZE_MESSAGE);

export const unitRectSchema = z.object({
  col: position,
  row: position,
  across: size,
  deep: size,
});

export const unitSizeSchema = z.object({
  across: size,
  deep: size,
});

/** A grid's size in units, as `POST /grid` and `POST /grid/resize` take it. */
export const gridSizeSchema = z.object({
  across: unitsNumber,
  deep: unitsNumber,
});

export const gridSideSchema = z
  .object({
    cols: z.enum(["right", "left"]).optional(),
    rows: z.enum(["front", "back"]).optional(),
  })
  .optional();

/** A grid's size in units to cells (rows from deep, columns from across). */
export function gridCells(size: { across: number; deep: number }): {
  rows: number;
  cols: number;
} {
  return { rows: cellsOf(size.deep), cols: cellsOf(size.across) };
}

/** The fields each `op` takes, besides `op` itself. */
const FIELDS_OF: Record<string, readonly string[]> = {
  add: ["rect", "name", "heightUnits"],
  place: ["binId", "rect"],
  moveTo: ["binId", "parentId", "rect", "size"],
  liftOut: ["binId", "size"],
  remove: ["binId", "size"],
  restore: ["binId", "rect", "ifTaken", "size"],
  delete: ["binId"],
  setHeight: ["binId", "heightUnits"],
};

/** The fields each `op` cannot do without. */
const NEEDS: Record<string, readonly string[]> = {
  add: ["rect"],
  place: ["binId", "rect"],
  moveTo: ["binId", "parentId"],
  liftOut: ["binId"],
  remove: ["binId"],
  restore: ["binId"],
  delete: ["binId"],
  setHeight: ["binId", "heightUnits"],
};

/**
 * One change, flat: a strict object is never a union, so a misspelt field is
 * refused. A field that does not belong to the `op` is refused too, and one
 * the `op` needs is required.
 */
export const binChangeSchema = z
  .object({
    op: z.enum([
      "add",
      "place",
      "moveTo",
      "liftOut",
      "remove",
      "restore",
      "delete",
      "setHeight",
    ]),
    binId: z.string().min(1).max(64).optional(),
    parentId: z.string().min(1).max(64).nullable().optional(),
    rect: unitRectSchema.optional(),
    size: unitSizeSchema.optional(),
    name: z.string().max(200).optional(),
    heightUnits: heightSchema.optional(),
    ifTaken: z.enum(["offGrid", "refuse"]).optional(),
  })
  .superRefine((change, ctx) => {
    const allowed = FIELDS_OF[change.op] ?? [];
    for (const [key, value] of Object.entries(change)) {
      if (key === "op" || value === undefined) continue;
      if (!allowed.includes(key)) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `${change.op} does not take ${key}`,
        });
      }
    }
    if (
      change.op === "moveTo" &&
      change.rect !== undefined &&
      change.size !== undefined
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["size"],
        message: "moveTo takes a rect or a size, not both",
      });
    }
    for (const field of NEEDS[change.op] ?? []) {
      if ((change as Record<string, unknown>)[field] === undefined) {
        ctx.addIssue({
          code: "custom",
          path: [field],
          message: `${change.op} needs ${field}`,
        });
      }
    }
  });

type FlatChange = z.output<typeof binChangeSchema>;

/** The body's changes, in cells for the service. */
export function bodyChangesToCells(
  changes: readonly FlatChange[],
): BinChange[] {
  return changes.map((change) => {
    const defined = Object.fromEntries(
      Object.entries(change).filter(([, value]) => value !== undefined),
    ) as UnitBinChange;
    try {
      return changeToCells(defined);
    } catch (error) {
      if (error instanceof StepError) throw new ValidationError(error.message);
      throw error;
    }
  });
}

/** The undo of an answer, in units, ready to send back as the body's `changes`. */
export function undoToUnits(undo: readonly BinChange[]): UnitBinChange[] {
  return undo.map(changeToUnits);
}

/** A place with a grid as the grid routes answer it: cells and units. */
export function gridAnswer(info: GridInfo) {
  return { ...info };
}

/** A grid-level undo in units. */
export function gridUndoToUnits(undo: GridUndo | null) {
  if (undo === null) return null;
  if ("removeGrid" in undo) return { removeGrid: true as const };
  if ("addGrid" in undo) {
    return {
      addGrid: {
        across: toUnits(undo.addGrid.cols),
        deep: toUnits(undo.addGrid.rows),
      },
    };
  }
  return {
    resizeGrid: {
      across: toUnits(undo.resizeGrid.cols),
      deep: toUnits(undo.resizeGrid.rows),
      at: undo.resizeGrid.at,
    },
  };
}
