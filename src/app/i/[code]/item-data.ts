import "server-only";
import {
  type BarcodeRow,
  cameWords,
} from "@/components/inventory/item-barcodes-logic";
import type { MovementSummary } from "@/components/inventory/item-sections";
import {
  countedQuantities,
  lastSteps,
  type PlaceStock,
  shortPlace,
} from "@/components/inventory/stock-model";
import { extractCode } from "@/lib/codes";
import { formatLooseDate } from "@/lib/loose";
import { flattenPlaces, type PlaceOption } from "@/lib/place-options";
import type { Database } from "@/server/db/types";
import { listBarcodes } from "@/server/services/barcodes";
import { resolveCode } from "@/server/services/codes";
import {
  getItem,
  type ItemDetail,
  resolveItemId,
} from "@/server/services/items";
import { getPaths, getTree } from "@/server/services/locations";
import type { MovementView } from "@/server/services/stock";
import type { SupplierLink } from "@/server/services/suppliers";

/** What a label's address points at. */
export type CodeTarget =
  | { type: "item"; itemId: string }
  | { type: "place"; code: string }
  | null;

/**
 * Reads whatever the address holds: a code in any case with or without
 * hyphens, or (for an item the service made without one) its id.
 */
export async function resolveTarget(
  db: Database,
  param: string,
): Promise<CodeTarget> {
  let raw = param;
  try {
    raw = decodeURIComponent(param);
  } catch {
    // keep the raw value
  }
  const code = extractCode(raw);
  if (code) {
    const resolved = await resolveCode(db, code);
    if (resolved?.type === "item") {
      return { type: "item", itemId: resolved.itemId };
    }
    if (resolved?.type === "location") return { type: "place", code };
    return null;
  }
  const itemId = await resolveItemId(db, raw);
  return itemId ? { type: "item", itemId } : null;
}

export type ItemPageData = {
  item: ItemDetail;
  /** Where it lives, with quantities, as the stock controls take them. */
  places: PlaceStock[];
  /** Every place it could be moved to. */
  destinations: PlaceOption[];
  /** The primary store link. */
  link: SupplierLink | null;
  /** The Barcodes card's rows, every word and date written here on the server. */
  barcodes: BarcodeRow[];
};

/** The primary link's pack size, if it has one. */
export function packSizeOf(link: SupplierLink | null): number | null {
  return link?.packQty ?? null;
}

/**
 * An item's remembered barcodes as the Barcodes card shows them: how each came
 * and when (the date written here, in the server's time zone, and sent as text:
 * docs/architecture.md, "A time or a date on a screen"), and the other live
 * items that carry the same barcode, each with its page's address.
 */
export async function barcodeRows(
  db: Database,
  itemId: string,
): Promise<BarcodeRow[]> {
  const rows = await listBarcodes(db, itemId);
  return rows.map((row) => ({
    id: row.id,
    text: row.text,
    source: row.source,
    came: cameWords(row.source, formatLooseDate(row.createdAt)),
    alsoOn: row.alsoOn.map((other) => ({
      name: other.spec ? `${other.name} ${other.spec}` : other.name,
      href: `/i/${other.code ?? other.id}`,
    })),
  }));
}

export async function loadItemPage(
  db: Database,
  itemId: string,
): Promise<ItemPageData> {
  const item = await getItem(db, itemId);
  const [paths, tree, barcodes] = await Promise.all([
    getPaths(
      db,
      item.stock.map((row) => row.locationId),
    ),
    getTree(db),
    barcodeRows(db, itemId),
  ]);
  const places: PlaceStock[] = item.stock.map((row) => {
    const steps = paths.get(row.locationId) ?? [];
    return {
      locationId: row.locationId,
      path: row.path,
      label: shortPlace(row.path, item.kind) ?? row.path,
      quantity: row.quantity,
      crumbs: steps.map((step, index) => ({
        label: step.name,
        ...(index < steps.length - 1 && step.code
          ? { href: `/places/${step.code}` }
          : {}),
      })),
    };
  });
  return {
    item,
    places,
    destinations: flattenPlaces(tree),
    link: item.supplierLinks[0] ?? null,
    barcodes,
  };
}

/**
 * Movements as the rows show them. A count shows the quantity it found, worked
 * out from today's quantity (so the list must start at the newest movement).
 */
export function summariseMovements(
  movements: readonly MovementView[],
  places: readonly PlaceStock[],
  options: { showPlace: boolean },
): MovementSummary[] {
  const counted = countedQuantities(
    movements,
    new Map(places.map((place) => [place.locationId, place.quantity])),
  );
  return movements.map((movement) => {
    const place = places.find((p) => p.locationId === movement.locationId);
    const detail = [
      movement.undone ? "Undone" : null,
      movement.isUndo ? "Undo" : null,
      options.showPlace
        ? (place?.label ?? lastSteps(movement.locationPath))
        : null,
      movement.note,
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      id: movement.id,
      reason: movement.reason,
      delta: movement.delta,
      createdAt: movement.createdAt,
      counted: counted.get(movement.id),
      detail: detail || undefined,
    };
  });
}

const PLACE_BACK = /^\/places\/[A-Za-z0-9]{4,16}$/;

/**
 * Where the item page's Back goes: the list the person came from (carried as
 * `?from=/inventory?q=m3`, so the search survives), the place an item was added
 * from (`?from=/places/7K2Q9X`), or the plain list. Only those two kinds of
 * address are accepted, so the parameter cannot send anyone elsewhere.
 */
export function backToList(from: string | string[] | undefined): string {
  const value = Array.isArray(from) ? from[0] : from;
  if (
    typeof value === "string" &&
    /^\/inventory(?:\?[^#\\]*)?$/.test(value) &&
    !value.includes("//")
  ) {
    return value;
  }
  if (typeof value === "string" && PLACE_BACK.test(value)) return value;
  return "/inventory";
}
