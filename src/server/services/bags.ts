import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  ADD_BAGS_MAX,
  cleanDescription,
  DESCRIPTION_MAX,
  nextBagNumber,
} from "@/lib/bags";
import type { LocationKind } from "@/lib/domain";
import { firstNoteLine } from "@/lib/place-options";
import {
  labelPrintJobs,
  locations,
  looseContents,
  photos,
} from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import {
  assertCanContain,
  cleanName,
  getLocation,
  getTree,
  insertLocation,
  type Location,
  listChildren,
  lockTreeExclusive,
  nextSortIn,
  occupancyOf,
  translateLocationError,
} from "./locations";

/**
 * Bags in a storage box. A "bag" here is a place of kind `bag`: a bag of mixed
 * things with its own label, photo and list. It is never the "bagged part",
 * an item whose label states how many pieces its bag holds.
 *
 * Nothing here writes a stock row, a movement or a stock check.
 */

export type BagInput = { description?: string | null; name?: string | null };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const notAStorageBox = (name: string) =>
  new ValidationError(
    `Bags are added to a storage box; "${name}" is not one.`,
    { details: { field: "boxId" } },
  );

/** The box by id or code; unknown is a 404. */
async function findBox(
  db: Database,
  boxIdOrCode: string,
): Promise<{ id: string; code: string | null; name: string; kind: string }> {
  const found = await getLocation(db, boxIdOrCode);
  if (!found) {
    throw new NotFoundError("Place not found", {
      details: { location: boxIdOrCode },
    });
  }
  return found;
}

/**
 * Adds bags to a storage box in one transaction under the box's row lock, so
 * two presses at once get consecutive numbers and neither sees half of the
 * other. A bag with no name is "Bag <n>", n one more than the highest "Bag n"
 * among the box's places (archived ones included) and the names given to the
 * earlier entries of this request. Gaps are never filled. Each bag's `sort`
 * puts it last, in the order of its number. A name that is taken is today's 409
 * and nothing is made.
 */
export async function addBags(
  db: Database,
  boxIdOrCode: string,
  bags: readonly BagInput[],
): Promise<{
  box: { id: string; code: string | null; name: string };
  bags: (Location & { code: string })[];
  undo: { bagIds: string[] };
}> {
  let writing: string | undefined;
  try {
    return await db.transaction(async (tx) => {
      const found = await findBox(tx, boxIdOrCode);
      await tx
        .select({ id: locations.id })
        .from(locations)
        .where(eq(locations.id, found.id))
        .for("update");
      // Read again under the lock: another press may have changed the box.
      const box = await findBox(tx, found.id);
      if (box.kind !== "storage_box") throw notAStorageBox(box.name);
      await assertCanContain(tx, box.id, "bag");
      if (bags.length < 1 || bags.length > ADD_BAGS_MAX) {
        throw new ValidationError(`Add 1 to ${ADD_BAGS_MAX} bags at a time.`, {
          details: { field: "bags" },
        });
      }
      const descriptions = bags.map((bag, index) => {
        const description = cleanDescription(bag.description ?? "");
        if (description !== null && [...description].length > DESCRIPTION_MAX) {
          throw new ValidationError(
            `A description can be at most ${DESCRIPTION_MAX} characters.`,
            { details: { field: `bags.${index}.description` } },
          );
        }
        return description;
      });

      const taken = (
        await listChildren(tx, box.id, { includeArchived: true })
      ).map((place) => place.name);
      let sort = await nextSortIn(tx, box.id);
      const made: (Location & { code: string })[] = [];
      for (const [index, input] of bags.entries()) {
        const name =
          input.name === undefined || input.name === null
            ? `Bag ${nextBagNumber(taken)}`
            : cleanName(input.name);
        taken.push(name);
        writing = name;
        const row = await insertLocation(tx, {
          parentId: box.id,
          kind: "bag",
          name,
          notes: descriptions[index] ?? null,
          sort,
        });
        sort += 1;
        made.push({ ...row, code: row.code as string });
      }
      return {
        box: { id: box.id, code: box.code, name: box.name },
        bags: made,
        undo: { bagIds: made.map((bag) => bag.id) },
      };
    });
  } catch (error) {
    throw translateLocationError(error, writing);
  }
}

/**
 * The number "Add bags" would give the next unnamed bag: one more than the
 * highest "Bag n" among every place directly in the box, archived ones
 * included. The box's page uses it to label the fields of the sheet, and
 * `addBags` reads the same names under its lock.
 */
export async function nextBagNumberOf(
  db: Database,
  boxId: string,
): Promise<number> {
  const places = await listChildren(db, boxId, { includeArchived: true });
  return nextBagNumber(places.map((place) => place.name));
}

/** Why a bag cannot be removed by an Undo, in the words of the refusal. */
const WHY = {
  moved: "is in another place",
  archived: "is archived",
  "has-place": "has a place inside it",
  "holds-item": "holds an item",
  "has-photo": "has a photo",
  "has-list": "has a list",
  "has-label": "has a label",
} as const;
type Why = keyof typeof WHY;

/**
 * Removes bags that `addBags` made, all or none. Ids that no longer exist are
 * skipped. Each remaining one must still be a bag directly in that box, not
 * archived, with no place inside, no stock row, movement or stock check, no
 * photo, no line on its list and no print job that was not cancelled. The first
 * that fails refuses the whole undo. A rename does not block it.
 */
export async function undoAddBags(
  db: Database,
  boxIdOrCode: string,
  bagIds: readonly string[],
): Promise<{ removed: number }> {
  if (bagIds.length > ADD_BAGS_MAX) {
    throw new ValidationError(`Undo at most ${ADD_BAGS_MAX} bags at a time.`, {
      details: { field: "bagIds" },
    });
  }
  return db.transaction(async (tx) => {
    const box = await findBox(tx, boxIdOrCode);
    await lockTreeExclusive(tx);
    const wanted = [...new Set(bagIds.filter((id) => UUID_PATTERN.test(id)))];
    if (wanted.length === 0) return { removed: 0 };
    const rows = await tx
      .select({
        id: locations.id,
        name: locations.name,
        kind: locations.kind,
        parentId: locations.parentId,
        archivedAt: locations.archivedAt,
        photoId: locations.photoId,
      })
      .from(locations)
      .where(inArray(locations.id, wanted));
    const byId = new Map(rows.map((row) => [row.id, row]));
    const present = wanted.flatMap((id) => {
      const row = byId.get(id);
      return row ? [row] : [];
    });
    if (present.length === 0) return { removed: 0 };
    const ids = present.map((row) => row.id);

    const [inside, occupied, listed, labelled, photoRows] = await Promise.all([
      tx
        .selectDistinct({ id: locations.parentId })
        .from(locations)
        .where(inArray(locations.parentId, ids)),
      occupancyOf(tx, ids),
      tx
        .select({ id: looseContents.locationId })
        .from(looseContents)
        .where(
          and(
            inArray(looseContents.locationId, ids),
            sql`cardinality(${looseContents.lines}) > 0`,
          ),
        ),
      tx
        .selectDistinct({ id: labelPrintJobs.locationId })
        .from(labelPrintJobs)
        .where(
          and(
            inArray(labelPrintJobs.locationId, ids),
            sql`${labelPrintJobs.status} <> 'cancelled'`,
          ),
        ),
      tx
        .selectDistinct({ id: photos.locationId })
        .from(photos)
        .where(inArray(photos.locationId, ids)),
    ]);
    const hasPlace = new Set(inside.map((r) => r.id));
    const hasList = new Set(listed.map((r) => r.id));
    const hasLabel = new Set(labelled.map((r) => r.id));
    const photoOf = new Set(photoRows.map((r) => r.id));

    for (const row of present) {
      if (row.kind !== "bag") {
        throw new ValidationError(
          `"${row.name}" is not a bag; only bags that Add bags made can be undone.`,
          { details: { field: "bagIds", locationId: row.id } },
        );
      }
      let why: Why | null = null;
      if (row.parentId !== box.id) why = "moved";
      else if (row.archivedAt !== null) why = "archived";
      else if (hasPlace.has(row.id)) why = "has-place";
      else if (occupied.has(row.id)) why = "holds-item";
      else if (row.photoId !== null || photoOf.has(row.id)) why = "has-photo";
      else if (hasList.has(row.id)) why = "has-list";
      else if (hasLabel.has(row.id)) why = "has-label";
      if (why) {
        throw new ConflictError(
          `Not undone: ${row.name} ${WHY[why]} now. Remove the bags you do not want from their own pages.`,
          { details: { locationId: row.id, reason: why } },
        );
      }
    }
    // The public codes and any emptied list row go by the foreign keys' cascade.
    await tx.delete(locations).where(inArray(locations.id, ids));
    return { removed: ids.length };
  });
}

export type BagRow = {
  id: string;
  code: string | null;
  name: string;
  kind: LocationKind;
  description: string | null;
  photo: { thumbUrl: string } | null;
  /** The place's own list, in order. */
  lines: string[];
  /** Counted items in the place and below it, how many of them are low (not out), and how many are out. */
  itemCount: number;
  lowCount: number;
  outCount: number;
};

/**
 * Every live place directly in a storage box, of any kind, in sibling order
 * (`sort`, then name), for the box's page. A place that is not a storage box
 * is refused. The box itself may be archived, or inside an archived place: its
 * bags are listed all the same (a bag archived by itself is not).
 */
export async function listBags(
  db: Database,
  boxIdOrCode: string,
): Promise<BagRow[]> {
  const box = await findBox(db, boxIdOrCode);
  if (box.kind !== "storage_box") throw notAStorageBox(box.name);
  // The tree of live places leaves out an archived place and everything under it, so a box that is archived, or
  // inside an archived place, is not in it: its bags are then read from the whole tree, minus any archived by themselves.
  const children = (
    findNode(await getTree(db), box.id) ??
    findNode(await getTree(db, { includeArchived: true }), box.id)
  )?.children.filter((child) => !child.archived);
  if (!children || children.length === 0) return [];
  const extras = await db
    .select({
      id: locations.id,
      photoId: locations.photoId,
      lines: looseContents.lines,
    })
    .from(locations)
    .leftJoin(looseContents, eq(looseContents.locationId, locations.id))
    .where(
      inArray(
        locations.id,
        children.map((child) => child.id),
      ),
    );
  const extra = new Map(extras.map((row) => [row.id, row]));
  return children.map((child) => {
    const more = extra.get(child.id);
    return {
      id: child.id,
      code: child.code,
      name: child.name,
      kind: child.kind,
      description: firstNoteLine(child.notes),
      photo: more?.photoId
        ? { thumbUrl: `/media/${more.photoId}/thumb.webp` }
        : null,
      lines: more?.lines ?? [],
      itemCount: child.itemCount,
      lowCount: Math.max(0, child.lowOrOutCount - child.outCount),
      outCount: child.outCount,
    };
  });
}

type Node = Awaited<ReturnType<typeof getTree>>[number];

function findNode(nodes: readonly Node[], id: string): Node | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const inside = findNode(node.children, id);
    if (inside) return inside;
  }
  return undefined;
}
