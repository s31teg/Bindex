import "server-only";
import { shortPlace } from "@/components/scan/place-label";
import type {
  FoundBy,
  PutAwayView,
  PutLabel,
  PutPlace,
} from "@/components/scan/types";
import { formatLooseDate } from "@/lib/loose";
import { withFrom } from "@/lib/navigation/from";
import type { Database } from "@/server/db/types";
import { ValidationError } from "@/server/errors";
import { itemLabelHistory } from "@/server/printing/item-labels";
import { previewFor } from "@/server/printing/jobs";
import { getDefaultPrinter } from "@/server/printing/printers";
import { loadRollState, rollOf } from "@/server/printing/roll-state";
import { getItem } from "@/server/services/items";
import {
  findPlaceForNewItem,
  getPaths,
  type PathNode,
} from "@/server/services/locations";
import { getSetting } from "@/server/services/settings";
import { labelBaseUrl } from "../labels/base-url";
import { toScanItem } from "./handlers";

/**
 * What the Put away sheet shows for one item: where it goes, how many are
 * there, where else it lives, the stepper's start and the label line's facts.
 * Composed from services the way `labels/block.ts` is. It writes nothing but
 * what the item's own page writes when it draws its label: an item with no
 * short code is given one by `previewFor`.
 */

const NO_PLACE_ASKED =
  "That place cannot take stock: it is archived or inside an archived place. Choose another.";

export type PutViewOptions = {
  /** Where an Add goes, when the owner chose a place. */
  locationId?: string | undefined;
  /** How the screen found the item, echoed into the view. */
  foundBy?: FoundBy | null | undefined;
};

async function labelOf(
  db: Database,
  itemId: string,
  detail: {
    code: string | null;
    labelQty: number | null;
    archivedAt: Date | null;
  },
): Promise<PutLabel> {
  const [history, baseUrl, rolls, printer, afterPrint] = await Promise.all([
    itemLabelHistory(db, itemId),
    labelBaseUrl(db),
    loadRollState(db),
    getDefaultPrinter(db),
    getSetting(db, "labelSheetAfterPrint"),
  ]);
  // The size of the default printer's roll while the large size is on, else 35 x 15 mm.
  const size = rolls.enabled && printer ? rollOf(rolls, printer) : "35x15";
  const common = {
    bagSize: detail.labelQty,
    lastSent: history.lastSent
      ? { on: formatLooseDate(history.lastSent.at), how: history.lastSent.how }
      : null,
    waiting: history.waiting,
    afterPrint: afterPrint ?? "close",
  } satisfies Omit<PutLabel, "print">;
  // The order is the label block's: no address, then a label that cannot be made, then a printer or the browser.
  if (!baseUrl) return { ...common, print: { kind: "no-address" } };
  if (!detail.archivedAt) {
    const preview = await previewFor(db, { itemId }, { size });
    if (preview.svg === "") {
      return {
        ...common,
        print: { kind: "unmakeable", warnings: [...preview.warnings] },
      };
    }
  }
  if (printer) {
    return {
      ...common,
      print: { kind: "printer", size, printer: printer.name },
    };
  }
  return {
    ...common,
    print: {
      kind: "browser",
      // Opened from the scanner: the print page's Back comes back to /scan, with the sheet drawn again.
      href: withFrom(
        `/labels/print?item=${encodeURIComponent(detail.code ?? itemId)}&size=35x15`,
        "/scan",
      ),
    },
  };
}

/**
 * A place as the Put away and Take out sheets draw it, from its path (root first). `first` is true when the
 * item has no stock row there yet; Take out always passes false.
 */
export function placeFromPath(
  locationId: string,
  steps: readonly PathNode[],
  quantity: number,
  first: boolean,
): PutPlace {
  const last = steps[steps.length - 1];
  const path = steps.map((step) => step.name).join(" / ");
  return {
    locationId,
    code: last?.code ?? null,
    name: last?.name ?? "?",
    parent: steps.length > 1 ? (steps[steps.length - 2]?.name ?? null) : null,
    path,
    short: shortPlace(path),
    quantity,
    href: `/places/${last?.code ?? locationId}`,
    link: last?.kind === "compartment" ? "map" : "page",
    first,
    kind: last?.kind ?? "box",
  };
}

export async function putAwayView(
  db: Database,
  itemId: string,
  options: PutViewOptions = {},
): Promise<PutAwayView> {
  let detail = await getItem(db, itemId);
  const stockRows = detail.stock;

  // The places it lives in that can take stock, and those that cannot.
  const usable = new Set<string>();
  for (const row of stockRows) {
    if (await findPlaceForNewItem(db, row.locationId))
      usable.add(row.locationId);
  }
  const asked = options.locationId;
  const askedIsOne =
    asked !== undefined && stockRows.some((r) => r.locationId === asked);
  if (asked !== undefined && !askedIsOne) {
    if (!(await findPlaceForNewItem(db, asked))) {
      throw new ValidationError(NO_PLACE_ASKED, {
        details: { locationId: asked },
      });
    }
  } else if (asked !== undefined && !usable.has(asked)) {
    throw new ValidationError(NO_PLACE_ASKED, {
      details: { locationId: asked },
    });
  }

  const ids = [
    ...stockRows.map((r) => r.locationId),
    ...(asked ? [asked] : []),
  ];
  const paths = await getPaths(db, ids);
  const quantities = new Map(stockRows.map((r) => [r.locationId, r.quantity]));

  const placeOf = (locationId: string): PutPlace =>
    placeFromPath(
      locationId,
      paths.get(locationId) ?? [],
      quantities.get(locationId) ?? 0,
      !quantities.has(locationId),
    );

  const places = stockRows
    .filter((row) => usable.has(row.locationId))
    .map((row) => placeOf(row.locationId));
  const closed = stockRows
    .filter((row) => !usable.has(row.locationId))
    .map((row) => shortPlace(row.path));
  const target = asked
    ? (places.find((p) => p.locationId === asked) ?? placeOf(asked))
    : (places[0] ?? null);

  const pack = detail.supplierLinks[0]?.packQty ?? null;
  const start: PutAwayView["start"] =
    detail.kind === "tool"
      ? { amount: 1, step: 1, from: "one" }
      : pack
        ? { amount: pack, step: pack, from: "pack" }
        : detail.labelQty
          ? { amount: detail.labelQty, step: detail.labelQty, from: "bag" }
          : { amount: 1, step: 1, from: "one" };

  const label = await labelOf(db, itemId, detail);
  // The preview gives an item with no short code its code, as its own page does: show it.
  if (detail.code === null && label.print.kind !== "no-address") {
    detail = await getItem(db, itemId);
  }

  return {
    item: {
      ...toScanItem(detail),
      code: detail.code,
      archived: detail.archivedAt !== null,
    },
    foundBy: options.foundBy ?? null,
    places,
    target,
    closed,
    start,
    label,
  };
}
