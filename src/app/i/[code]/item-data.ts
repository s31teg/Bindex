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
import { panelOfItem } from "@/lib/navigation/back";
import { withFrom } from "@/lib/navigation/from";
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
 * items that carry the same barcode, each with its page's address. `here` is
 * the address of the page that draws the card (the item's own, with its own
 * `from`, or the Inventory panel's); the other item's Back goes there.
 */
export async function barcodeRows(
  db: Database,
  itemId: string,
  here?: string | null,
): Promise<BarcodeRow[]> {
  const rows = await listBarcodes(db, itemId);
  return rows.map((row) => ({
    id: row.id,
    text: row.text,
    source: row.source,
    came: cameWords(row.source, formatLooseDate(row.createdAt)),
    alsoOn: row.alsoOn.map((other) => ({
      name: other.spec ? `${other.name} ${other.spec}` : other.name,
      href: withFrom(`/i/${other.code ?? other.id}`, here),
    })),
  }));
}

export async function loadItemPage(
  db: Database,
  itemId: string,
  here?: string | null,
): Promise<ItemPageData> {
  const item = await getItem(db, itemId);
  const [paths, tree, barcodes] = await Promise.all([
    getPaths(
      db,
      item.stock.map((row) => row.locationId),
    ),
    getTree(db),
    barcodeRows(db, itemId, here),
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

/**
 * The addresses an item's pages are known by: its short code, its id and the
 * parameter the visitor used (any case, with or without hyphens). A `from`
 * that names one of them is the page itself, and is refused.
 */
export function ownPaths(
  param: string,
  item: { code: string | null; id: string },
): string[] {
  const names = new Set<string>([param, item.id]);
  if (item.code) names.add(item.code);
  return [...names].map((name) => `/i/${name}`);
}

/**
 * Whether a `from` is the Inventory list with this item's panel open: the
 * desktop panel's "Open the item page" and Edit link carry it, and Back from
 * the item goes there.
 */
export function isPanelOf(
  from: string | null,
  item: { code: string | null; id: string },
): boolean {
  if (!from) return false;
  return panelOfItem(new URL(from, "http://bindex.invalid"), item);
}
