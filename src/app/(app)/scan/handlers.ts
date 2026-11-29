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
import { transaction } from "@/server/db/client";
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
import {
  adjustStock,
  findMovementByKey,
  undoMovement,
} from "@/server/services/stock";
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

/** How many matches a lookup lists, and how many it fetches to tell whether a barcode is carried by several parts. */
const MATCHES_SHOWN = 5;
const SEARCH_LIMIT = 20;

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
  const covering = place.mergedInto;
  if (place.kind === "compartment" && place.archivedAt && covering) {
    // The label of a cell a merge hid still opens its box, at the compartment
    // that covers it: that is the place named. The scanner goes to `href`, and
    // the box page says why the compartment is chosen (frame A7).
    const above = place.path.slice(0, -1).map((node) => node.name);
    return {
      id: place.id,
      name: covering.name,
      path: [...above, covering.name].join(" / "),
      code: place.code,
      href: placeHref(place),
    };
  }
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
  | {
      kind: "item";
      itemId: string;
      /**
       * Whether the text is the item's identity: a Bindex code, or a product
       * code that exactly one item carries. A text that only resembles one
       * item (its name, its size, a shop address that holds its name) is not.
       */
      exact: boolean;
      /** The item as a search found it, for a text that is not its identity. */
      summary: ItemSummary | null;
    }
  | { kind: "place"; place: LocationDetail }
  | { kind: "matches"; query: string; items: ItemSummary[]; total: number }
  | { kind: "unknown-label"; code: string };

/**
 * A Bindex label (its link, in any case and on any host, or a bare six-character
 * code) finds an item or a place. Anything else, such as a shop barcode or a
 * product code, searches the inventory; a code that more than one item carries
 * is never resolved to one of them. A find is `exact` only for an identity (a
 * Bindex code, a product code one item carries); one item that merely matches
 * the text is found but not exact, and Take out never takes it by itself.
 */
async function resolveText(db: Database, text: string): Promise<Found> {
  const code = extractCode(text);
  if (code) {
    const resolved = await resolveCode(db, code);
    if (resolved?.type === "item") {
      return {
        kind: "item",
        itemId: resolved.itemId,
        exact: true,
        summary: null,
      };
    }
    if (resolved?.type === "location") {
      const place = await getLocation(db, resolved.locationId);
      if (place) return { kind: "place", place };
    }
    if (LABEL_LINK.test(text.trim())) return { kind: "unknown-label", code };
  }
  const found = await searchItems(db, { query: text, limit: SEARCH_LIMIT });
  const first = found.items[0];
  if (first?.match === "product_code") {
    // A product code that several parts carry (the same supplier product on two items) names none of
    // them: never resolve it to the first. The scan answers with the matches to choose from.
    const carriers = found.items.filter(
      (item) => item.match === "product_code",
    );
    if (carriers.length > 1) {
      return {
        kind: "matches",
        query: text,
        items: carriers.slice(0, MATCHES_SHOWN),
        total: carriers.length < SEARCH_LIMIT ? carriers.length : found.total,
      };
    }
  }
  if (first && (first.match === "code" || first.match === "product_code")) {
    return { kind: "item", itemId: first.id, exact: true, summary: first };
  }
  if (found.items.length === 1 && first) {
    return { kind: "item", itemId: first.id, exact: false, summary: first };
  }
  // Looks like a Bindex code (typed, or read from a label) and matches nothing at all.
  if (code && found.items.length === 0) return { kind: "unknown-label", code };
  return {
    kind: "matches",
    query: text,
    items: found.items.slice(0, MATCHES_SHOWN),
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
        matches: 1,
      });
    } else if (found.kind === "place") {
      names.push({
        text,
        name: found.place.name,
        kind: "place",
        matches: 1,
      });
    } else if (found.kind === "matches" && found.total > 0) {
      // A product barcode that several parts carry: say how many, never pick one.
      const [only] = found.items;
      if (found.total === 1 && only) {
        const { name, spec } = only;
        names.push({
          text,
          name: spec ? `${name} ${spec}` : name,
          kind: "item",
          matches: 1,
        });
      } else {
        names.push({ text, name: null, kind: "matches", matches: found.total });
      }
    } else {
      names.push({ text, name: null, kind: null, matches: 0 });
    }
  }
  return { names };
}

export type TakeOutResult =
  | ({ kind: "taken" } & TakenOut)
  | { kind: "other"; lookup: ScanLookup };

/**
 * Take out mode: a label removes one from the place holding the most, and so
 * does a product code that exactly one item carries. Nothing else is ever
 * taken by itself: a text that only resembles an item (its name, its size, a
 * shop address) answers with the matches to choose from, and anything that is
 * not an item is looked up as usual.
 *
 * The take is one transaction: the look-up of an earlier take by its key, the
 * removal and what the answer shows. An error answer therefore means nothing
 * was removed, so a retry with a new key cannot remove a second part, and a
 * repeated key is answered like the first (see `adjustStock`).
 */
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
  if (!found.exact) {
    return {
      kind: "other",
      lookup: {
        kind: "matches",
        query: text,
        items: found.summary ? [summaryToScanItem(found.summary)] : [],
        total: found.summary ? 1 : 0,
      },
    };
  }
  const itemId = found.itemId;
  const idempotencyKey = `scan-take.${key}`;
  return transaction(async (tx) => {
    const before = await getItem(tx, itemId);
    // A repeated key is a replay of a take that may already have been done: it names the place of the
    // first one, even when the place holding the most is a different one by now.
    const replayed = await findMovementByKey(tx, idempotencyKey);
    const result = await adjustStock(
      tx,
      {
        itemId: before.id,
        locationId: replayed?.locationId ?? before.stock[0]?.locationId,
        delta: -1,
        reason: "consume",
        idempotencyKey,
      },
      actor,
    );
    return {
      kind: "taken",
      item: await loadItem(tx, before.id),
      movementId: result.movement.id,
      removed: 1,
      left: result.quantity,
    } satisfies TakeOutResult;
  }, db);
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
