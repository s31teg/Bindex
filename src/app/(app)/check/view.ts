import "server-only";
import { shortPlace } from "@/components/scan/place-label";
import { lineKey } from "@/components/stock-check/logic";
import type {
  CheckBoxView,
  CheckChange,
  CheckLineView,
  CheckView,
} from "@/components/stock-check/types";
import type { Database } from "@/server/db/types";
import { getItemSummaries } from "@/server/services/items";
import { getBoxGrid, getPaths } from "@/server/services/locations";
import { getCheck, getCheckChanges } from "@/server/services/stock-checks";

const lastStep = (path: string) => path.split(" / ").pop() ?? path;

/**
 * A check as the screens need it: lines in check order with their place and
 * photo, and the organiser boxes (with every compartment, counted or not) for
 * the map.
 */
export async function loadCheckView(
  db: Database,
  id: string,
): Promise<CheckView> {
  const check = await getCheck(db, id);

  const itemIds = [
    ...new Set(check.groups.flatMap((g) => g.lines.map((l) => l.itemId))),
  ];
  const summaries = await getItemSummaries(db, itemIds);
  const summaryOf = new Map(summaries.map((s) => [s.id, s]));
  const photoOf = new Map(
    summaries.map((s) => [
      s.id,
      s.primaryPhotoId ? `/media/${s.primaryPhotoId}/thumb.webp` : null,
    ]),
  );

  const lines: CheckLineView[] = check.groups.flatMap((group) =>
    group.lines.map((line) => ({
      key: lineKey(group.locationId, line.itemId),
      itemId: line.itemId,
      locationId: group.locationId,
      itemName: line.itemName,
      itemSpec: line.itemSpec,
      itemCode: line.itemCode,
      unit: line.unit,
      place: shortPlace(group.path),
      placeName: group.grid?.name ?? lastStep(group.path),
      expectedQty: line.expectedQty,
      countedQty: line.countedQty,
      currentQty: line.currentQty,
      movedSinceCount: line.movedSinceCount,
      commitQty: line.commitQty,
      photoSrc: photoOf.get(line.itemId) ?? null,
      itemMaterial: summaryOf.get(line.itemId)?.material ?? null,
      itemKind: summaryOf.get(line.itemId)?.kind,
    })),
  );

  // Compartments belong to a box: find it from each compartment's path.
  const cellIds = check.groups.filter((g) => g.grid).map((g) => g.locationId);
  const paths = await getPaths(db, cellIds);
  const boxOfCell: Record<string, string> = {};
  const boxIds = new Set<string>();
  for (const cellId of cellIds) {
    const path = paths.get(cellId) ?? [];
    const parent = path[path.length - 2];
    if (parent?.kind === "box") {
      boxOfCell[cellId] = parent.id;
      boxIds.add(parent.id);
    }
  }
  const boxes: CheckBoxView[] = [];
  for (const boxId of boxIds) {
    const grid = await getBoxGrid(db, boxId);
    boxes.push({
      id: grid.id,
      name: grid.name,
      rows: grid.rows,
      cols: grid.cols,
      cells: grid.compartments.map((c) => ({
        id: c.id,
        rowIdx: c.rowIdx,
        colIdx: c.colIdx,
        rowSpan: c.rowSpan,
        colSpan: c.colSpan,
        name: c.name,
      })),
    });
  }

  // A finished check lists what it really wrote: the movements it made, read
  // back from the ledger by the check's id.
  const changes =
    check.status === "committed"
      ? await committedChanges(db, check.id, lines)
      : [];

  return {
    id: check.id,
    status: check.status,
    scopePath: check.scopePath,
    scopeName: lastStep(check.scopePath),
    scopeLocationId: check.scopeLocationId,
    startedAt: check.startedAt.toISOString(),
    committedAt: check.committedAt?.toISOString() ?? null,
    lines,
    boxes,
    boxOfCell,
    result: check.result,
    changes,
  };
}

async function committedChanges(
  db: Database,
  checkId: string,
  lines: readonly CheckLineView[],
): Promise<CheckChange[]> {
  const written = new Map(
    (await getCheckChanges(db, checkId)).map((move) => [
      lineKey(move.locationId, move.itemId),
      move,
    ]),
  );
  // Lines come in check order; a line the commit wrote nothing for is not listed.
  return lines.flatMap((line) => {
    const move = written.get(line.key);
    if (!move) return [];
    return [
      {
        key: line.key,
        itemName: line.itemName,
        itemSpec: line.itemSpec,
        place: line.place,
        delta: move.delta,
        from: move.after - move.delta,
        to: move.after,
      },
    ];
  });
}
