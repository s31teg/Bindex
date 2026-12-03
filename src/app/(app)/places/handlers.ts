import "server-only";
import { z } from "zod";
import { toBinMap } from "@/components/places/bin-model";
import {
  PLACE_KINDS,
  placeHref,
  toMapCompartments,
} from "@/components/places/model";
import { cleanDescription, DESCRIPTION_MAX, isBagOrBox } from "@/lib/bags";
import type { LocationKind } from "@/lib/domain";
import { isBinGrid, type Span } from "@/lib/grid";
import type { ActionContext } from "@/server/actions";
import { getBinGrid } from "@/server/services/bins";
import { searchItems } from "@/server/services/items";
import {
  archiveLocation,
  createBox,
  createCompartment,
  createLocation,
  deleteLocation,
  getBoxGrid,
  getLocation,
  getRemovalState,
  getResizePlan,
  getSplitPlan,
  mergeCompartments,
  moveLocation,
  type RemovalState,
  type ResizePlan,
  resizeBox,
  type SplitPlacement,
  type SplitPlan,
  splitCompartment,
  unarchiveLocation,
  updateLocation,
} from "@/server/services/locations";
import {
  adjustStock,
  assignLocation,
  undoMovement,
} from "@/server/services/stock";
import { loadBinView } from "./_data";
import { itemFacts } from "./_facts";

/**
 * The work behind the places server actions: zod schemas and handlers of the
 * form (data, context) -> plain result. The actions in actions.ts wrap them in
 * runAction; tests call them with a test database. Nothing here checks the
 * session or refreshes a page.
 */

const id = z.string().min(1).max(100);
const name = z.string().max(500);
const parentId = id.nullish();

type Made = { id: string; code: string | null; name: string };
const made = (row: Made): Made => ({
  id: row.id,
  code: row.code,
  name: row.name,
});

// --- Create ---------------------------------------------------------------------

export const createPlaceSchema = z.object({
  kind: z.enum(PLACE_KINDS),
  name,
  parentId,
  /** One line, 60 characters: kept only for a storage box or a bag (it prints on their label). */
  description: z
    .string()
    .max(
      DESCRIPTION_MAX,
      `A description can be at most ${DESCRIPTION_MAX} characters.`,
    )
    .optional(),
});

/** What Add place needs back: the place and its kind (a new storage box is opened, any other place is offered). */
export type MadePlace = Made & { kind: LocationKind };

export async function createPlaceHandler(
  data: z.output<typeof createPlaceSchema>,
  { db }: ActionContext,
): Promise<MadePlace> {
  const notes =
    isBagOrBox(data.kind) && data.description !== undefined
      ? cleanDescription(data.description)
      : null;
  const place = await createLocation(db, {
    kind: data.kind,
    name: data.name,
    parentId: data.parentId ?? null,
    ...(notes === null ? {} : { notes }),
  });
  return { ...made(place), kind: place.kind };
}

export const createBoxSchema = z.object({
  name,
  parentId,
  rows: z.number().int(),
  cols: z.number().int(),
});

export async function createBoxHandler(
  data: z.output<typeof createBoxSchema>,
  { db }: ActionContext,
): Promise<Made & { compartments: number }> {
  const { box, compartments } = await createBox(db, {
    name: data.name,
    parentId: data.parentId ?? null,
    rows: data.rows,
    cols: data.cols,
  });
  return { ...made(box), compartments: compartments.length };
}

// --- Edit a place ------------------------------------------------------------------

export const updatePlaceSchema = z.object({
  id,
  name: name.optional(),
  /** An empty string clears the notes. */
  notes: z.string().max(5000).optional(),
});

export async function updatePlaceHandler(
  data: z.output<typeof updatePlaceSchema>,
  { db }: ActionContext,
): Promise<Made> {
  return made(
    await updateLocation(db, data.id, {
      ...(data.name === undefined ? {} : { name: data.name }),
      ...(data.notes === undefined ? {} : { notes: data.notes }),
    }),
  );
}

export const movePlaceSchema = z.object({ id, parentId });

export async function movePlaceHandler(
  data: z.output<typeof movePlaceSchema>,
  { db }: ActionContext,
): Promise<Made> {
  return made(await moveLocation(db, data.id, data.parentId ?? null));
}

export const placeIdSchema = z.object({ id });

/** What archiving or deleting the place would do right now: a read. */
export async function removalStateHandler(
  data: z.output<typeof placeIdSchema>,
  { db }: ActionContext,
): Promise<RemovalState> {
  return getRemovalState(db, data.id);
}

export async function archivePlaceHandler(
  data: z.output<typeof placeIdSchema>,
  { db }: ActionContext,
): Promise<Made> {
  return made(await archiveLocation(db, data.id));
}

export async function unarchivePlaceHandler(
  data: z.output<typeof placeIdSchema>,
  { db }: ActionContext,
): Promise<Made> {
  return made(await unarchiveLocation(db, data.id));
}

export async function deletePlaceHandler(
  data: z.output<typeof placeIdSchema>,
  { db }: ActionContext,
): Promise<{ deleted: number }> {
  return deleteLocation(db, data.id);
}

// --- Edit a box -----------------------------------------------------------------------

export const resizeBoxSchema = z.object({
  id,
  rows: z.number().int(),
  cols: z.number().int(),
  /** The compartments the owner was shown by a plan: the resize refuses when others would go. */
  expectRemoved: z.array(id).max(500).optional(),
});

export async function resizeBoxHandler(
  data: z.output<typeof resizeBoxSchema>,
  { db }: ActionContext,
): Promise<{
  added: number;
  removed: number;
  addedIds: string[];
  /** The size the box had just before: an Undo of a grow goes back to this, not to what the page showed. */
  before: { rows: number; cols: number };
}> {
  const result = await resizeBox(
    db,
    data.id,
    { rows: data.rows, cols: data.cols },
    data.expectRemoved ? { expectRemoved: data.expectRemoved } : {},
  );
  return {
    added: result.added.length,
    removed: result.removed.length,
    // The compartments a grow added: the page's Undo expects exactly these to go.
    addedIds: result.added.map((c) => c.id),
    before: result.before,
  };
}

export const resizePlanSchema = z.object({
  id,
  rows: z.number().int(),
  cols: z.number().int(),
});

/** What a resize would remove and add, for the sheet that asks first. Changes nothing. */
export async function resizePlanHandler(
  data: z.output<typeof resizePlanSchema>,
  { db }: ActionContext,
): Promise<ResizePlan> {
  return getResizePlan(db, data.id, { rows: data.rows, cols: data.cols });
}

export const addCompartmentSchema = z.object({
  boxId: id,
  rowIdx: z.number().int(),
  colIdx: z.number().int(),
});

/** A compartment for a cell the box has none for (one was deleted through the API). */
export async function addCompartmentHandler(
  data: z.output<typeof addCompartmentSchema>,
  { db }: ActionContext,
): Promise<Made> {
  const { boxId, ...cell } = data;
  return made(await createCompartment(db, boxId, cell));
}

export const mergeSchema = z.object({
  boxId: id,
  rowIdx: z.number().int(),
  colIdx: z.number().int(),
  rowSpan: z.number().int(),
  colSpan: z.number().int(),
});

/** What the screen needs of a merge: the compartment it made, what it hid, and its undo. */
export type MergeAnswer = Made & {
  rowIdx: number;
  colIdx: number;
  rowSpan: number;
  colSpan: number;
  hidden: Made[];
  undo: { split: { compartmentId: string; placements: SplitPlacement[] } };
};

export async function mergeHandler(
  data: z.output<typeof mergeSchema>,
  { db, actor }: ActionContext,
): Promise<MergeAnswer> {
  const { boxId, ...rect } = data;
  const result = await mergeCompartments(db, boxId, rect, actor);
  const c = result.compartment;
  return {
    ...made(c),
    rowIdx: c.rowIdx ?? rect.rowIdx,
    colIdx: c.colIdx ?? rect.colIdx,
    rowSpan: c.rowSpan,
    colSpan: c.colSpan,
    hidden: result.hidden.map(made),
    undo: result.undo,
  };
}

const placementSchema = z.object({
  itemId: id,
  cellId: id,
  qty: z.number().int().min(0),
});

export const splitSchema = z.object({
  compartmentId: id,
  /** Where each part goes; left out, each goes whole to the cell it mostly came from. */
  placements: z.array(placementSchema).max(500).optional(),
});

export type SplitAnswer = {
  /** Compartments after the split: the one split, the cells brought back and the new ones. */
  cells: Made[];
  restored: Made[];
  created: Made[];
  moved: SplitPlacement[];
  undo: { merge: Span };
};

export async function splitHandler(
  data: z.output<typeof splitSchema>,
  { db, actor }: ActionContext,
): Promise<SplitAnswer> {
  const result = await splitCompartment(db, data.compartmentId, {
    ...(data.placements ? { placements: data.placements } : {}),
    actor,
  });
  // The compartment itself first, then the cells that came back (down each
  // column, left to right) and the new ones row by row: how the toast names them.
  const restoredIds = new Set(result.restored.map((r) => r.id));
  const createdIds = new Set(result.created.map((c) => c.id));
  const self = result.compartments.filter((c) => c.id === data.compartmentId);
  const back = result.compartments
    .filter((c) => restoredIds.has(c.id))
    .sort(
      (a, b) =>
        (a.colIdx ?? 0) - (b.colIdx ?? 0) || (a.rowIdx ?? 0) - (b.rowIdx ?? 0),
    );
  const fresh = result.compartments.filter((c) => createdIds.has(c.id));
  return {
    cells: [...self, ...back, ...fresh].map(made),
    restored: result.restored.map(made),
    created: result.created.map(made),
    moved: result.moved,
    undo: result.undo,
  };
}

export const splitPlanSchema = z.object({ compartmentId: id });

/** What the split sheet shows before anything is changed. */
export async function splitPlanHandler(
  data: z.output<typeof splitPlanSchema>,
  { db }: ActionContext,
): Promise<SplitPlan> {
  return getSplitPlan(db, data.compartmentId);
}

// --- A compartment's stock ------------------------------------------------------------------

export const takeOutSchema = z.object({
  itemId: id,
  locationId: id,
  amount: z.number().int().min(1).max(1_000_000),
});

export async function takeOutHandler(
  data: z.output<typeof takeOutSchema>,
  { db, actor }: ActionContext,
): Promise<{ movementId: number; quantity: number }> {
  const result = await adjustStock(
    db,
    {
      itemId: data.itemId,
      locationId: data.locationId,
      delta: -data.amount,
      reason: "consume",
    },
    actor,
  );
  return { movementId: result.movement.id, quantity: result.quantity };
}

export const undoSchema = z.object({ movementId: z.number().int().min(1) });

export async function undoHandler(
  data: z.output<typeof undoSchema>,
  { db, actor }: ActionContext,
): Promise<{ undone: number }> {
  const result = await undoMovement(db, data.movementId, actor);
  return { undone: result.undone.length };
}

export const searchItemsSchema = z.object({ query: z.string().max(200) });

export type FoundItem = {
  id: string;
  code: string | null;
  name: string;
  spec: string | null;
  material: string | null;
  quantity: number;
  /** Where most of it is kept now, or null when it has no home yet. */
  homePath: string | null;
};

export async function searchItemsHandler(
  data: z.output<typeof searchItemsSchema>,
  { db }: ActionContext,
): Promise<FoundItem[]> {
  if (data.query.trim().length === 0) return [];
  const { items } = await searchItems(db, { query: data.query, limit: 8 });
  return items.map((item) => ({
    id: item.id,
    code: item.code,
    name: item.name,
    spec: item.spec,
    material: item.material,
    quantity: item.quantity,
    homePath: item.locationPath,
  }));
}

export const assignHomeSchema = z.object({ itemId: id, locationId: id });

export async function assignHomeHandler(
  data: z.output<typeof assignHomeSchema>,
  { db }: ActionContext,
): Promise<{ created: boolean; quantity: number }> {
  const placement = await assignLocation(db, data.itemId, data.locationId);
  return { created: placement.created, quantity: placement.quantity };
}

// --- The picker's map -----------------------------------------------------------------------------

export const boxMapSchema = z.object({ boxId: id });

/**
 * The map a picker or a run draws for a place: an organiser box's compartments,
 * or a drawer's (shelf's, other place's) bins, in cells of 21 mm with
 * `gridKind: "bins"` so the screen draws them with their half units.
 */
export async function boxMapHandler(
  data: z.output<typeof boxMapSchema>,
  { db }: ActionContext,
) {
  const place = await getLocation(db, data.boxId);
  if (place && isBinGrid(place)) {
    const view = await loadBinView(
      db,
      await getBinGrid(db, place.id),
      placeHref(place),
    );
    return {
      gridKind: "bins" as const,
      rows: view.data.rows,
      cols: view.data.cols,
      compartments: toBinMap(view.data.bins),
    };
  }
  const grid = await getBoxGrid(db, data.boxId);
  // The cells draw a picture of the one part they hold; the material, the kind
  // and the owner's choice decide which picture (a black part is black, a tool
  // has none).
  const facts = await itemFacts(
    db,
    grid.compartments.flatMap((c) => c.items.map((item) => item.itemId)),
  );
  return {
    gridKind: "organiser" as const,
    rows: grid.rows,
    cols: grid.cols,
    compartments: toMapCompartments(
      grid.compartments.map((c) => ({
        ...c,
        items: c.items.map((item) => ({
          ...item,
          material: facts.get(item.itemId)?.material ?? null,
          pictureChoice: facts.get(item.itemId)?.pictureChoice ?? null,
          unit: "",
          kind: facts.get(item.itemId)?.kind ?? ("part" as const),
          href: "",
        })),
      })),
    ),
  };
}
