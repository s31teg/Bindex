import "server-only";
import type { z } from "zod";
import { quickAmounts } from "@/components/inventory/stock-model";
import { shortPlace } from "@/components/scan/place-label";
import type {
  AdjustedItem,
  CodeName,
  FoundBy,
  Paired,
  PairedByLabel,
  PutAdded,
  PutAwayView,
  ScanItem,
  ScanLookup,
  ScanPlace,
  StartPlace,
  TakeOutDone,
  TakeOutView,
} from "@/components/scan/types";
import { barcodeKey } from "@/lib/barcode";
import { extractCode } from "@/lib/codes";
import { withFrom } from "@/lib/navigation/from";
import { flattenPlaces, type PlaceOption } from "@/lib/place-options";
import { isDefaultMinimum } from "@/lib/stock-state";
import type { ActionContext } from "@/server/actions";
import { transaction } from "@/server/db/client";
import type { Database } from "@/server/db/types";
import { ConflictError, NotFoundError } from "@/server/errors";
import {
  forgetBarcode,
  itemsWithBarcodeInPhotos,
  rememberBarcode,
} from "@/server/services/barcodes";
import { resolveCode } from "@/server/services/codes";
import {
  getItem,
  getItemSummaries,
  type ItemDetail,
  type ItemSummary,
  searchItems,
} from "@/server/services/items";
import {
  findPlaceForNewItem,
  getContents,
  getLocation,
  getPaths,
  getTree,
  type LocationDetail,
} from "@/server/services/locations";
import {
  adjustStock,
  findMovementByKey,
  movementWasUndone,
  undoMovement,
} from "@/server/services/stock";
import { getCheck, listChecks } from "@/server/services/stock-checks";
import { putAwayView } from "./put-away-view";
import type {
  adjustSchema,
  findToPairSchema,
  forgetPairingSchema,
  lookupSchema,
  namesSchema,
  pairByLabelSchema,
  pairSchema,
  putPlacesSchema,
  putStockSchema,
  putViewSchema,
  takeStockSchema,
  takeViewSchema,
  undoSchema,
} from "./schemas";
import { PLACE_GONE, takeOutView } from "./take-out-view";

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

/**
 * The item page answers to a short code or an id; the place page to a short
 * code. An item opened from the scanner says so: its Back comes back to /scan.
 */
export const itemHref = (item: { id: string; code: string | null }) =>
  withFrom(`/i/${item.code ?? item.id}`, "/scan");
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
    pictureChoice: item.pictureChoice,
    kind: item.kind,
    unit: item.unit,
    quantity: item.quantity,
    min: item.minQtyInForce,
    minByDefault: isDefaultMinimum(item),
    state: item.state,
    locationId: primary?.locationId ?? null,
    location: primary ? shortPlace(primary.path) : "No place yet",
    otherPlaces: Math.max(0, item.stock.length - 1),
    photoSrc: photoSrc(item.primaryPhotoId ?? item.photos[0]),
    amounts: amountsFor(item),
    href: itemHref(item),
  };
}

export function summaryToScanItem(item: ItemSummary): ScanItem {
  return {
    id: item.id,
    name: item.name,
    spec: item.spec,
    material: item.material,
    pictureChoice: item.pictureChoice,
    kind: item.kind,
    unit: item.unit,
    quantity: item.quantity,
    min: item.minQtyInForce,
    minByDefault: isDefaultMinimum(item),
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
       * Whether the text is the item's identity: a Bindex code, or a store
       * code or a remembered barcode that exactly one item carries. A text that
       * only resembles one item (its name, its size, a shop address that holds
       * its name) is not.
       */
      exact: boolean;
      /** How the text found it: a Bindex label, a store code, a remembered barcode, or only its name. */
      via: FoundBy["by"];
      /** The item as a search found it, for a text that is not its identity. */
      summary: ItemSummary | null;
    }
  | { kind: "place"; place: LocationDetail }
  | {
      kind: "matches";
      query: string;
      items: ItemSummary[];
      total: number;
      /** Every one of these carries the text (a store code or a barcode that several items carry). */
      carried: boolean;
    }
  | { kind: "unknown-label"; code: string };

/**
 * A Bindex label (its link, in any case and on any host, or a bare six-character
 * code) finds an item or a place. Anything else, such as a shop barcode or a
 * product code, searches the inventory; a code that more than one item carries
 * is never resolved to one of them. A find is `exact` only for an identity (a
 * Bindex code, a store code or a remembered barcode that exactly one item
 * carries); one item that merely matches the text is found but not exact, and
 * Take out never takes it by itself.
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
        via: "label",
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
  if (first?.match === "product_code" || first?.match === "barcode") {
    // A store code or a barcode that several parts carry (the same supplier product on two items, one
    // packet used for two sizes) names none of them: never resolve it to the first. The scan answers
    // with the matches to choose from.
    const carriers = found.items.filter(
      (item) => item.match === "product_code" || item.match === "barcode",
    );
    if (carriers.length > 1) {
      return {
        kind: "matches",
        query: text,
        items: carriers.slice(0, MATCHES_SHOWN),
        total: carriers.length < SEARCH_LIMIT ? carriers.length : found.total,
        carried: true,
      };
    }
  }
  if (
    first &&
    (first.match === "code" ||
      first.match === "product_code" ||
      first.match === "barcode")
  ) {
    return {
      kind: "item",
      itemId: first.id,
      exact: true,
      via:
        first.match === "code"
          ? "label"
          : first.match === "barcode"
            ? "barcode"
            : "store-code",
      summary: first,
    };
  }
  if (found.items.length === 1 && first) {
    return {
      kind: "item",
      itemId: first.id,
      exact: false,
      via: "name",
      summary: first,
    };
  }
  // Looks like a Bindex code (typed, or read from a label) and matches nothing at all.
  if (code && found.items.length === 0) return { kind: "unknown-label", code };
  return {
    kind: "matches",
    query: text,
    items: found.items.slice(0, MATCHES_SHOWN),
    total: found.total,
    carried: false,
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
  if (mode === "put") return putLookup(db, text, found);
  if (mode === "take" && found.kind === "item") {
    // An identity opens the Take out sheet and takes nothing; a text that only resembles an item is listed.
    if (found.exact) {
      return { kind: "take-item", view: await takeOutView(db, found.itemId) };
    }
    return {
      kind: "matches",
      query: text,
      items: found.summary ? [summaryToScanItem(found.summary)] : [],
      total: found.summary ? 1 : 0,
    };
  }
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

// --- Put away: what a scan answers ----------------------------------------------------------

/** How the screen found the item, for the sheet's "Found by ..." line. */
function foundByFor(
  via: FoundBy["by"],
  text: string,
): NonNullable<PutAwayView["foundBy"]> {
  switch (via) {
    case "label":
      return { by: "label", text: extractCode(text) ?? text };
    case "barcode":
      return { by: "barcode", text };
    case "store-code":
      return { by: "store-code", text };
    case "name":
      return { by: "name" };
  }
}

/**
 * A barcode nothing carries: "Which item is this?". The items whose own photos
 * show it come first, then the search's loose hits, five of them together at
 * most. Nothing is remembered here.
 */
async function putUnknown(
  db: Database,
  text: string,
  hits: readonly ItemSummary[],
): Promise<ScanLookup> {
  const parsed = barcodeKey(text);
  const photoIds = parsed.ok
    ? await itemsWithBarcodeInPhotos(db, parsed.key, { limit: MATCHES_SHOWN })
    : [];
  const byId = new Map(
    (await getItemSummaries(db, photoIds)).map((item) => [item.id, item]),
  );
  const inPhotos = photoIds.flatMap((id) => {
    const summary = byId.get(id);
    return summary ? [summaryToScanItem(summary)] : [];
  });
  const mightBe = hits
    .filter((hit) => !photoIds.includes(hit.id))
    .slice(0, MATCHES_SHOWN - inPhotos.length)
    .map(summaryToScanItem);
  return { kind: "put-unknown", text, inPhotos, mightBe, rememberable: true };
}

/** Put away's answers to what resolveText found (design-spec amendment 45, section 6.2). */
async function putLookup(
  db: Database,
  text: string,
  found: Found,
): Promise<ScanLookup> {
  const isBarcode = barcodeKey(text).ok;
  switch (found.kind) {
    case "item": {
      if (!found.exact && isBarcode && found.summary) {
        return putUnknown(db, text, [found.summary]);
      }
      return {
        kind: "put-item",
        view: await putAwayView(db, found.itemId, {
          foundBy: foundByFor(found.exact ? found.via : "name", text),
        }),
      };
    }
    case "place":
      return { kind: "place", place: toScanPlace(found.place) };
    case "matches":
      if (found.carried) {
        return {
          kind: "put-choose",
          text,
          carried: true,
          items: found.items.map(summaryToScanItem),
          total: found.total,
        };
      }
      if (isBarcode) return putUnknown(db, text, found.items);
      if (found.items.length === 0) {
        return { kind: "matches", query: found.query, items: [], total: 0 };
      }
      return {
        kind: "put-choose",
        text,
        carried: false,
        items: found.items.map(summaryToScanItem),
        total: found.total,
      };
    case "unknown-label":
      // A label link nothing carries is "Label not found". A bare code that reads as a Bindex code is a
      // packet's own code, perhaps: it cannot be remembered, so the sheet offers its search only.
      if (LABEL_LINK.test(text.trim())) return found;
      return {
        kind: "put-unknown",
        text,
        inPhotos: [],
        mightBe: [],
        rememberable: false,
      };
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

// --- Take out: the sheet and its press ------------------------------------------------------

/** The Take out sheet for an item, at a place when one is asked for. Reads only. */
export async function takeViewHandler(
  { itemId, locationId }: z.output<typeof takeViewSchema>,
  { db }: Context,
): Promise<{ view: TakeOutView }> {
  return { view: await takeOutView(db, itemId, { locationId }) };
}

/**
 * One press of Take out: one `consume` of `amount` at the chosen place with the
 * key `scan-take.<key>`, in one transaction. An error answer means nothing was
 * removed, and a repeated key is answered like the first press (a key reused
 * for another place or number is refused by `adjustStock`). Four refusals come
 * first, in this order, unless the key already made its movement: the part is
 * archived, the place is gone, the place is archived (or inside an archived
 * place), the place does not hold the part. Then `adjustStock` refuses more
 * than the place holds, under the row's lock. A key whose movement was put
 * back since (by any undo) is refused as a conflict, in words, and writes
 * nothing: nothing was taken, so it is not answered as taken.
 */
export async function takeStockHandler(
  { itemId, locationId, amount, key }: z.output<typeof takeStockSchema>,
  { db, actor }: Context,
): Promise<TakeOutDone> {
  const idempotencyKey = `scan-take.${key}`;
  return transaction(async (tx) => {
    const before = await getItem(tx, itemId);
    const name = before.spec ? `${before.name} ${before.spec}` : before.name;
    // A key that already made its movement is answered as the first press was, whatever the part or the
    // place has become since (a place that holds a movement cannot be deleted).
    const replayed = await findMovementByKey(tx, idempotencyKey);
    // ...unless that movement was put back since (by the pop-up's Undo, the part's page or the API): nothing was
    // taken then, so the press is refused, and the next press is a new take with a new key.
    if (
      replayed &&
      replayed.itemId === itemId &&
      replayed.locationId === locationId &&
      replayed.delta === -amount &&
      (await movementWasUndone(tx, replayed))
    ) {
      throw new ConflictError(
        "Those were put back since. Press Take out again to take them.",
        { details: { locationId } },
      );
    }
    if (!replayed) {
      if (before.archivedAt) {
        throw new ConflictError(
          `${name} is archived. Restore it from its page to take stock out.`,
          { details: { item: itemId } },
        );
      }
      const steps = (await getPaths(tx, [locationId])).get(locationId);
      if (!steps) {
        throw new NotFoundError(PLACE_GONE, { details: { locationId } });
      }
      const short = shortPlace(steps.map((step) => step.name).join(" / "));
      if (!(await findPlaceForNewItem(tx, locationId))) {
        throw new ConflictError(
          `${short} is archived or inside an archived place, so nothing can be taken out of it.`,
          { details: { locationId } },
        );
      }
      if (!before.stock.some((row) => row.locationId === locationId)) {
        throw new ConflictError(
          `${name} is not kept in ${short}. Close this and scan the label again.`,
          { details: { locationId } },
        );
      }
    }
    try {
      const result = await adjustStock(
        tx,
        {
          itemId,
          locationId,
          delta: -amount,
          reason: "consume",
          idempotencyKey,
        },
        actor,
      );
      return {
        item: await loadItem(tx, itemId),
        movementId: result.movement.id,
        removed: amount,
        left: result.quantity,
      } satisfies TakeOutDone;
    } catch (error) {
      // Deleted by another request after the check above: the same sentence.
      if (
        error instanceof NotFoundError &&
        error.details?.locationId === locationId
      ) {
        throw new NotFoundError(PLACE_GONE, {
          details: { locationId },
          cause: error,
        });
      }
      throw error;
    }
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

// --- Put away ----------------------------------------------------------------------------------

/** The Put away sheet for an item, at a place when one is asked for. Reads only. */
export async function putViewHandler(
  { itemId, locationId, foundBy }: z.output<typeof putViewSchema>,
  { db }: Context,
): Promise<{ view: PutAwayView }> {
  return { view: await putAwayView(db, itemId, { locationId, foundBy }) };
}

/**
 * One press of Add: one `receive` at the chosen place with the key
 * `scan-put.<key>`. One transaction, as Take out's: an error answer means
 * nothing was added, and a repeated key is answered like the first press (a
 * key reused for another amount or place is refused by `adjustStock`), unless
 * that movement was taken back since: then it is refused in words and writes
 * nothing. A scan never reaches this: only the sheet's Add button does.
 */
export async function putAwayHandler(
  { itemId, locationId, amount, key }: z.output<typeof putStockSchema>,
  { db, actor }: Context,
): Promise<PutAdded> {
  const idempotencyKey = `scan-put.${key}`;
  return transaction(async (tx) => {
    const before = await getItem(tx, itemId);
    // A key that already made its movement is answered as the first press was, whatever the item has become
    // since (an item archived after a press whose answer was lost is not refused for the press that did add).
    const replayed = await findMovementByKey(tx, idempotencyKey);
    // ...unless that movement was taken back since (by the pop-up's Undo, the item's page or the API): nothing was
    // added then, so the press is refused, and the next press is a new add with a new key.
    if (
      replayed &&
      replayed.itemId === itemId &&
      replayed.locationId === locationId &&
      replayed.delta === amount &&
      (await movementWasUndone(tx, replayed))
    ) {
      throw new ConflictError(
        "Those were taken back since. Press Add again to add them.",
        { details: { locationId } },
      );
    }
    if (before.archivedAt && !replayed) {
      throw new ConflictError(
        `${before.spec ? `${before.name} ${before.spec}` : before.name} is archived. Restore it from its page to put stock away.`,
        { details: { item: itemId } },
      );
    }
    try {
      const result = await adjustStock(
        tx,
        {
          itemId,
          locationId,
          delta: amount,
          reason: "receive",
          idempotencyKey,
        },
        actor,
      );
      const view = await putAwayView(tx, itemId, { locationId });
      return {
        view,
        movementId: result.movement.id,
        added: amount,
        there: result.quantity,
        place: view.target?.short ?? "",
      } satisfies PutAdded;
    } catch (error) {
      // A place deleted between the scan and the press: a sentence the owner can act on.
      if (
        error instanceof NotFoundError &&
        error.details?.locationId === locationId
      ) {
        throw new NotFoundError("That place is gone. Choose another.", {
          details: { locationId },
          cause: error,
        });
      }
      throw error;
    }
  }, db);
}

/** The owner chose an item for a barcode: remember it (source scan), and show the item's sheet. */
export async function pairHandler(
  { itemId, text }: z.output<typeof pairSchema>,
  { db }: Context,
): Promise<Paired> {
  return transaction(async (tx) => {
    const { barcode, added } = await rememberBarcode(tx, {
      itemId,
      text,
      source: "scan",
    });
    const view = await putAwayView(tx, itemId, {
      foundBy: { by: "barcode", text },
    });
    return { view, remembered: { id: barcode.id, text: barcode.text, added } };
  }, db);
}

/**
 * Bindex waits for an item's label to pair a barcode with. An item's own label
 * pairs it. A place's label only narrows the choice: the items kept there are
 * listed, one included, and the owner chooses (a choice goes to `pairHandler`).
 * Nothing is remembered by any other answer.
 */
export async function pairByLabelHandler(
  { text, label }: z.output<typeof pairByLabelSchema>,
  ctx: Context,
): Promise<PairedByLabel> {
  const { db } = ctx;
  const code = extractCode(label);
  if (!code) return { kind: "not-a-label" };
  const resolved = await resolveCode(db, code);
  if (resolved?.type === "item") {
    return {
      kind: "paired",
      ...(await pairHandler({ itemId: resolved.itemId, text }, ctx)),
    };
  }
  if (resolved?.type === "location") {
    const place = await getLocation(db, resolved.locationId);
    if (place) {
      const short = shortPlace(place.pathText);
      const kept = await getContents(db, place.id);
      const ids = [...new Set(kept.map((row) => row.itemId))];
      if (ids.length === 0) return { kind: "empty-place", place: { short } };
      const byId = new Map(
        (await getItemSummaries(db, ids)).map((item) => [item.id, item]),
      );
      return {
        kind: "choose",
        place: { name: place.name, short },
        items: ids.flatMap((id) => {
          const summary = byId.get(id);
          return summary ? [summaryToScanItem(summary)] : [];
        }),
      };
    }
  }
  return { kind: "unknown-label", code };
}

/** Takes a pairing off an item (the sheet's Undo); the sheet is drawn again with no "Found by". */
export async function forgetPairingHandler(
  { itemId, barcodeId }: z.output<typeof forgetPairingSchema>,
  { db }: Context,
): Promise<{ view: PutAwayView }> {
  return transaction(async (tx) => {
    await forgetBarcode(tx, { itemId, barcodeId });
    return { view: await putAwayView(tx, itemId) };
  }, db);
}

/** The search inside "Which item is this?": up to 8 items, none for an empty query. */
export async function findToPairHandler(
  { query }: z.output<typeof findToPairSchema>,
  { db }: Context,
): Promise<{ items: ScanItem[] }> {
  if (query === "") return { items: [] };
  const found = await searchItems(db, { query, limit: 8 });
  return { items: found.items.map(summaryToScanItem) };
}

/** Every place an item can be put in, for "Another place..." and "Choose a place". */
export async function putPlacesHandler(
  _input: z.output<typeof putPlacesSchema>,
  { db }: Context,
): Promise<{ places: PlaceOption[] }> {
  return { places: flattenPlaces(await getTree(db)) };
}
