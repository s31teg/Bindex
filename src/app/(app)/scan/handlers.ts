import "server-only";
import type { z } from "zod";
import { quickAmounts } from "@/components/inventory/stock-model";
import { shortPlace } from "@/components/scan/place-label";
import type {
  AdjustedItem,
  CodeName,
  ScanItem,
  ScanLookup,
  ScanPlace,
  StartPlace,
  TakenOut,
} from "@/components/scan/types";
import { extractCode } from "@/lib/codes";
import type { ActionContext } from "@/server/actions";
import type { Database } from "@/server/db/types";
import { resolveCode } from "@/server/services/codes";
import {
  getItem,
  type ItemDetail,
  type ItemSummary,
  searchItems,
} from "@/server/services/items";
import {
  getLocation,
  getPaths,
  type LocationDetail,
} from "@/server/services/locations";
import { adjustStock, undoMovement } from "@/server/services/stock";
import { getCheck, listChecks } from "@/server/services/stock-checks";
import type {
  adjustSchema,
  lookupSchema,
  namesSchema,
  takeOutSchema,
  undoSchema,
} from "./schemas";

/**
 * What the scan screen asks of the server. Each handler takes validated input
 * and the action context, so tests can call it with a test database. The
 * server actions in actions.ts are thin wrappers around them.
 */

type Context = Pick<ActionContext, "db" | "actor">;

/** A label link in the form a QR code carries, as opposed to a bare typed code. */
const LABEL_LINK = /\/i\/[^/?#\s]+\/?(?:[?#].*)?$/i;

/** The item page answers to a short code or an id; the place page to a short code. */
export const itemHref = (item: { id: string; code: string | null }) =>
  `/i/${item.code ?? item.id}`;
export const placeHref = (place: { id: string; code: string | null }) =>
  `/places/${place.code ?? place.id}`;
export const checkLineHref = (
  checkId: string,
  locationId: string,
  itemId: string,
) => `/check/${checkId}?line=${locationId}.${itemId}`;

// --- Building what the screen shows ------------------------------------------------------

/** The same quick amounts, in the same order, as the item page (smallest take-out first). */
function amountsFor(item: ItemDetail): number[] {
  return quickAmounts(item.kind, item.supplierLinks[0]?.packQty ?? null);
}

function photoSrc(photoId: string | null | undefined): string | null {
  return photoId ? `/media/${photoId}/thumb.webp` : null;
}

export function toScanItem(item: ItemDetail): ScanItem {
  const primary = item.stock[0] ?? null;
  return {
    id: item.id,
    name: item.name,
    spec: item.spec,
    material: item.material,
    kind: item.kind,
    unit: item.unit,
    quantity: item.quantity,
    min: item.minQty,
    state: item.state,
    locationId: primary?.locationId ?? null,
    location: primary ? shortPlace(primary.path) : "No place yet",
    otherPlaces: Math.max(0, item.stock.length - 1),
    photoSrc: photoSrc(item.primaryPhotoId ?? item.photos[0]),
    amounts: amountsFor(item),
    href: itemHref(item),
  };
}

function summaryToScanItem(item: ItemSummary): ScanItem {
  return {
    id: item.id,
    name: item.name,
    spec: item.spec,
    material: item.material,
    kind: item.kind,
    unit: item.unit,
    quantity: item.quantity,
    min: item.minQty,
    state: item.state,
    locationId: item.locationId,
    location: item.locationPath
      ? shortPlace(item.locationPath)
      : "No place yet",
    otherPlaces: 0,
    photoSrc: photoSrc(item.primaryPhotoId),
    amounts: [],
    href: itemHref(item),
  };
}

function toScanPlace(place: LocationDetail): ScanPlace {
  return {
    id: place.id,
    name: place.name,
    path: place.pathText,
    code: place.code,
    href: placeHref(place),
  };
}

// --- Resolving text ------------------------------------------------------------------------

type Found =
  | { kind: "item"; itemId: string }
  | { kind: "place"; place: LocationDetail }
  | { kind: "matches"; query: string; items: ItemSummary[]; total: number }
  | { kind: "unknown-label"; code: string };

/**
 * A Bindex label (its link, in any case and on any host, or a bare six-character
 * code) finds an item or a place. Anything else, such as a shop barcode or a
 * product code, searches the inventory.
 */
async function resolveText(db: Database, text: string): Promise<Found> {
  const code = extractCode(text);
  if (code) {
    const resolved = await resolveCode(db, code);
    if (resolved?.type === "item") {
      return { kind: "item", itemId: resolved.itemId };
    }
    if (resolved?.type === "location") {
      const place = await getLocation(db, resolved.locationId);
      if (place) return { kind: "place", place };
    }
    if (LABEL_LINK.test(text.trim())) return { kind: "unknown-label", code };
  }
  const found = await searchItems(db, { query: text, limit: 5 });
  const first = found.items[0];
  if (first && (first.match === "code" || first.match === "product_code")) {
    return { kind: "item", itemId: first.id };
  }
  if (found.items.length === 1 && first) {
    return { kind: "item", itemId: first.id };
  }
  // Looks like a Bindex code (typed, or read from a label) and matches nothing at all.
  if (code && found.items.length === 0) return { kind: "unknown-label", code };
  return {
    kind: "matches",
    query: text,
    items: found.items,
    total: found.total,
  };
}

async function loadItem(db: Database, itemId: string): Promise<ScanItem> {
  return toScanItem(await getItem(db, itemId));
}

// --- Count mode ------------------------------------------------------------------------------

/** Where a check could be started so that this place is counted: a compartment is counted as its box. */
async function startPlaceFor(
  db: Database,
  locationId: string,
): Promise<StartPlace | null> {
  const place = await getLocation(db, locationId);
  if (!place) return null;
  const target =
    place.kind === "compartment" && place.ancestors.length > 0
      ? place.ancestors[place.ancestors.length - 1]
      : place;
  if (!target?.code) return null;
  return { code: target.code, name: target.name };
}

async function openChecks(db: Database) {
  return (await listChecks(db, { status: "open", limit: 100 })).checks;
}

async function countLookupForItem(
  db: Database,
  item: ScanItem,
  detail: ItemDetail,
): Promise<ScanLookup> {
  const stockIds = detail.stock.map((row) => row.locationId);
  const paths = await getPaths(db, stockIds);
  const reachable = new Set(
    [...paths.values()].flatMap((path) => path.map((node) => node.id)),
  );
  for (const check of await openChecks(db)) {
    if (!reachable.has(check.scopeLocationId)) continue;
    const full = await getCheck(db, check.id);
    const lines = full.groups
      .flatMap((group) => group.lines)
      .filter((line) => line.itemId === item.id);
    const line = lines.find((l) => l.countedQty === null) ?? lines[0];
    if (line) {
      return {
        kind: "count-line",
        href: checkLineHref(check.id, line.locationId, line.itemId),
        label: `${item.name} · ${check.scopePath}`,
      };
    }
  }
  return {
    kind: "no-check",
    subject: item.spec ? `${item.name} ${item.spec}` : item.name,
    start: item.locationId ? await startPlaceFor(db, item.locationId) : null,
  };
}

async function countLookupForPlace(
  db: Database,
  place: LocationDetail,
): Promise<ScanLookup> {
  const here = new Set(place.path.map((node) => node.id));
  for (const check of await openChecks(db)) {
    if (!here.has(check.scopeLocationId)) continue;
    return {
      kind: "count-line",
      href: `/check/${check.id}?place=${place.id}`,
      label: `${place.name} · ${check.scopePath}`,
    };
  }
  return {
    kind: "no-check",
    subject: place.name,
    start: await startPlaceFor(db, place.id),
  };
}

// --- Handlers ------------------------------------------------------------------------------------

export async function lookupHandler(
  { text, mode }: z.output<typeof lookupSchema>,
  { db }: Context,
): Promise<ScanLookup> {
  const found = await resolveText(db, text);
  switch (found.kind) {
    case "item": {
      const detail = await getItem(db, found.itemId);
      const item = toScanItem(detail);
      if (mode === "count") return countLookupForItem(db, item, detail);
      return { kind: "item", item };
    }
    case "place":
      if (mode === "count") return countLookupForPlace(db, found.place);
      return { kind: "place", place: toScanPlace(found.place) };
    case "matches":
      return {
        kind: "matches",
        query: found.query,
        items: found.items.map(summaryToScanItem),
        total: found.total,
      };
    case "unknown-label":
      return found;
  }
}

/**
 * What each code of a photo is called, so the person can tell the labels apart
 * when the photo holds several. It is the same lookup a scan does, one code at
 * a time (at most twelve), and it changes nothing.
 */
export async function namesHandler(
  { texts }: z.output<typeof namesSchema>,
  { db, actor }: Context,
): Promise<{ names: CodeName[] }> {
  const names: CodeName[] = [];
  for (const text of texts) {
    const found = await lookupHandler({ text, mode: "look" }, { db, actor });
    if (found.kind === "item") {
      const { name, spec } = found.item;
      names.push({
        text,
        name: spec ? `${name} ${spec}` : name,
        kind: "item",
      });
    } else if (found.kind === "place") {
      names.push({ text, name: found.place.name, kind: "place" });
    } else {
      names.push({ text, name: null, kind: null });
    }
  }
  return { names };
}

export type TakeOutResult =
  | ({ kind: "taken" } & TakenOut)
  | { kind: "other"; lookup: ScanLookup };

/** Take out mode: a label removes one from the place holding the most. Anything else is looked up as usual. */
export async function takeOutHandler(
  { text, key }: z.output<typeof takeOutSchema>,
  { db, actor }: Context,
): Promise<TakeOutResult> {
  const found = await resolveText(db, text);
  if (found.kind !== "item") {
    return {
      kind: "other",
      lookup: await lookupHandler({ text, mode: "look" }, { db, actor }),
    };
  }
  const before = await getItem(db, found.itemId);
  const result = await adjustStock(
    db,
    {
      itemId: before.id,
      locationId: before.stock[0]?.locationId,
      delta: -1,
      reason: "consume",
      idempotencyKey: `scan-take.${key}`,
    },
    actor,
  );
  return {
    kind: "taken",
    item: await loadItem(db, before.id),
    movementId: result.movement.id,
    removed: 1,
    left: result.quantity,
  };
}

/** A quick amount from the result sheet. */
export async function adjustHandler(
  { itemId, locationId, delta, key }: z.output<typeof adjustSchema>,
  { db, actor }: Context,
): Promise<AdjustedItem> {
  const result = await adjustStock(
    db,
    {
      itemId,
      locationId: locationId ?? undefined,
      delta,
      reason: delta < 0 ? "consume" : "receive",
      idempotencyKey: `scan-adjust.${key}`,
    },
    actor,
  );
  return {
    item: await loadItem(db, itemId),
    movementId: result.movement.id,
    delta,
    left: result.quantity,
  };
}

/** Undo for the toast and the sheet: reverses the movement and returns the item as it is now. */
export async function undoHandler(
  { movementId, itemId }: z.output<typeof undoSchema>,
  { db, actor }: Context,
): Promise<{ item: ScanItem }> {
  await undoMovement(db, movementId, actor);
  return { item: await loadItem(db, itemId) };
}
