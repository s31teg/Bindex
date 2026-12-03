import "server-only";
import { cache } from "react";
import type { BinGridData } from "@/components/places/bin-model";
import { descriptionChars } from "@/components/places/description";
import { holdingOptions } from "@/components/places/holding-options";
import type {
  LooseCardData,
  VisionState,
} from "@/components/places/loose-model";
import {
  type BoxCompartment,
  type CompartmentItem,
  itemHref,
  type PlaceTreeNode,
} from "@/components/places/model";
import type { LocationKind } from "@/lib/domain";
import { gridKind, isBinGrid } from "@/lib/grid";
import { formatLooseDate } from "@/lib/loose";
import { withFrom } from "@/lib/navigation/from";
import { flattenPlaces, type PlaceOption } from "@/lib/place-options";
import { getDb } from "@/server/db/client";
import type { Database } from "@/server/db/types";
import { getDefaultPrinter } from "@/server/printing/printers";
import type { BinGrid, BinView } from "@/server/services/bins";
import {
  type BoxGrid,
  type GridItem,
  getTree,
  type TreeNode,
} from "@/server/services/locations";
import {
  getArchivedBlockers,
  getLooseContents,
  getLooseFor,
  type LooseContents,
} from "@/server/services/loose-contents";
import { visionState } from "@/server/services/loose-reading";
import { itemFacts } from "./_facts";
import { firstLine, looseHolders } from "./_view";

/** The whole place tree, read once per request however many components ask. */
export const loadTree = cache(
  async (): Promise<TreeNode[]> => getTree(getDb()),
);

/** A bin: a box with no grid in a drawer, shelf or other place that has one, on the grid or off it. */
export function isBinNode(node: TreeNode, parent: TreeNode | null): boolean {
  return (
    parent !== null &&
    node.kind === "box" &&
    gridKind(node) === null &&
    isBinGrid(parent)
  );
}

/**
 * How many characters of a description fit on the default printer's 35 × 15 mm
 * label: 17 at glyph ratio 0.60, 18 at a new printer's 0.56. The add sheets and
 * Edit say it and show the cut. Read once per request.
 */
export const loadDescriptionChars = cache(async (): Promise<number> => {
  const printer = await getDefaultPrinter(getDb());
  return descriptionChars(
    printer ? Number(printer.glyphWidthRatio) : undefined,
  );
});

const NO_PLACES: ReadonlySet<string> = new Set();

/**
 * The tree as plain data for the client: no compartments, and no bins (a
 * drawer with a grid says how many it has, as a box does not list its
 * compartments), counts split into low and out.
 */
export function toPlaceTree(
  nodes: readonly TreeNode[],
  parent: TreeNode | null = null,
  holders: ReadonlySet<string> = NO_PLACES,
): PlaceTreeNode[] {
  return nodes
    .filter((node) => node.kind !== "compartment" && !isBinNode(node, parent))
    .map((node) => {
      const bins = node.children.filter((child) =>
        isBinNode(child, node),
      ).length;
      const bags =
        node.kind === "storage_box"
          ? node.children.filter((child) => child.kind === "bag").length
          : 0;
      return {
        id: node.id,
        code: node.code,
        kind: node.kind,
        name: node.name,
        description: firstLine(node.notes),
        itemCount: node.itemCount,
        lowCount: Math.max(0, node.lowOrOutCount - node.outCount),
        outCount: node.outCount,
        gridKind: gridKind(node),
        ...(bins > 0 ? { binCount: bins } : {}),
        ...(bags > 0 ? { bagCount: bags } : {}),
        ...(holders.has(node.id) ? { hasLoose: true } : {}),
        children: toPlaceTree(node.children, node, holders),
      };
    });
}

/**
 * Where something can be put: every place except compartments and organiser
 * boxes (a box with a grid holds its compartments only). A drawer, shelf or
 * other place with a Gridfinity grid takes places and items like any other.
 * Never a bag (it holds no places), and with `moving` a storage box, no
 * storage box either (amendment 44).
 */
export function containerOptions(
  tree: readonly TreeNode[],
  excludeSubtreeOf?: string,
  moving?: LocationKind,
): PlaceOption[] {
  const blocked = new Set<string>();
  const walk = (node: TreeNode, inside: boolean) => {
    const skip = inside || node.id === excludeSubtreeOf;
    if (skip || node.kind === "compartment" || gridKind(node) === "organiser") {
      blocked.add(node.id);
    }
    for (const child of node.children) walk(child, skip);
  };
  for (const node of tree) walk(node, false);
  return holdingOptions(
    flattenPlaces(tree).filter((option) => !blocked.has(option.id)),
    moving,
  );
}

export type BoxView = {
  compartments: BoxCompartment[];
  /** Items stocked on the box itself, outside any compartment. */
  loose: BoxCompartment["items"];
  /** Every item in the box, once per stock row. */
  all: BoxCompartment["items"];
};

/**
 * A box's grid with each item linked to its page. `from` is the address of the
 * page that shows the view: each item's page names it as where it was reached
 * from, so its Back comes back here.
 */
export async function loadBoxView(
  db: Database,
  grid: BoxGrid,
  from: string,
): Promise<BoxView> {
  const ids = [
    ...grid.items.map((i) => i.itemId),
    ...grid.compartments.flatMap((c) => c.items.map((i) => i.itemId)),
  ];
  const facts = await itemFacts(db, ids);
  const link = (item: GridItem) => ({
    itemId: item.itemId,
    name: item.name,
    spec: item.spec,
    material: facts.get(item.itemId)?.material ?? null,
    pictureChoice: facts.get(item.itemId)?.pictureChoice ?? null,
    qty: item.qty,
    minQty: item.minQty,
    minQtyInForce: item.minQtyInForce,
    state: item.state,
    unit: facts.get(item.itemId)?.unit ?? "pcs",
    kind: facts.get(item.itemId)?.kind ?? "part",
    href: withFrom(
      itemHref({
        code: facts.get(item.itemId)?.code ?? null,
        id: item.itemId,
      }),
      from,
    ),
  });
  const compartments = grid.compartments.map((c) => ({
    rowIdx: c.rowIdx,
    colIdx: c.colIdx,
    rowSpan: c.rowSpan,
    colSpan: c.colSpan,
    id: c.id,
    code: c.code,
    name: c.name,
    items: c.items.map(link),
    mergedFrom: c.mergedFrom,
  }));
  const loose = grid.items.map(link);
  return {
    compartments,
    loose,
    all: [...compartments.flatMap((c) => c.items), ...loose],
  };
}

/** The parts of a bin grid as the drawer page and Arrange bins show them, each item linked to its page. */
export type BinGridView = {
  data: BinGridData;
  /** Items kept in the place itself, outside any bin. */
  kept: CompartmentItem[];
  /** Every item in a bin or kept in the place, once per row. */
  all: CompartmentItem[];
};

/**
 * A bin grid with each item linked to its page and its facts: the data a
 * client screen needs. `from` is the address of the page that shows the view
 * (see loadBoxView).
 */
export async function loadBinView(
  db: Database,
  grid: BinGrid,
  from: string,
): Promise<BinGridView> {
  const everyBin: BinView[] = [...grid.bins, ...grid.offGrid];
  const facts = await itemFacts(
    db,
    [...grid.items, ...everyBin.flatMap((b) => b.items)].map((i) => i.itemId),
  );
  const link = (item: GridItem): CompartmentItem => ({
    itemId: item.itemId,
    name: item.name,
    spec: item.spec,
    material: facts.get(item.itemId)?.material ?? null,
    pictureChoice: facts.get(item.itemId)?.pictureChoice ?? null,
    qty: item.qty,
    minQty: item.minQty,
    minQtyInForce: item.minQtyInForce,
    state: item.state,
    unit: facts.get(item.itemId)?.unit ?? "pcs",
    kind: facts.get(item.itemId)?.kind ?? "part",
    href: withFrom(
      itemHref({
        code: facts.get(item.itemId)?.code ?? null,
        id: item.itemId,
      }),
      from,
    ),
  });
  const bin = (b: BinView) => ({
    id: b.id,
    code: b.code,
    name: b.name,
    rowIdx: b.rowIdx,
    colIdx: b.colIdx,
    rowSpan: b.rowSpan,
    colSpan: b.colSpan,
    place: b.place,
    size: b.size,
    heightUnits: b.heightUnits,
    items: b.items.map(link),
  });
  const bins = grid.bins.map(bin);
  const offGrid = grid.offGrid.map(bin);
  const kept = grid.items.map(link);
  return {
    data: {
      id: grid.id,
      name: grid.name,
      code: grid.code,
      rows: grid.rows,
      cols: grid.cols,
      bins,
      offGrid,
      newBinHeight: grid.newBinHeight,
      nextBinNumber: grid.nextBinNumber,
    },
    kept,
    all: [
      ...bins.flatMap((b) => b.items),
      ...offGrid.flatMap((b) => b.items),
      ...kept,
    ],
  };
}

// --- Loose contents (design-spec amendment 42) ------------------------------------------------------

/** A place's loose contents with its dates written on the server ("3 Nov 2026"), so no time zone can differ on the client. */
export function toLooseCard(
  contents: LooseContents,
  archivedName: string | null = null,
): LooseCardData {
  return {
    locationId: contents.locationId,
    lines: contents.lines,
    rev: contents.rev,
    linesUpdatedAt: contents.linesUpdatedAt,
    linesUpdatedOn: contents.linesUpdatedAt
      ? formatLooseDate(contents.linesUpdatedAt)
      : null,
    photo: contents.photo
      ? { ...contents.photo, addedOn: formatLooseDate(contents.photo.addedAt) }
      : null,
    suggestion: contents.suggestion
      ? { ...contents.suggestion, on: formatLooseDate(contents.suggestion.at) }
      : null,
    reading: contents.reading,
    editable: contents.editable,
    archivedName: contents.editable ? null : archivedName,
  };
}

/** A place that keeps nothing: no row, no photo. */
export function emptyLooseCard(
  locationId: string,
  editable: boolean,
  archivedName: string | null = null,
): LooseCardData {
  return {
    locationId,
    lines: [],
    rev: 0,
    linesUpdatedAt: null,
    linesUpdatedOn: null,
    photo: null,
    suggestion: null,
    reading: null,
    editable,
    archivedName: editable ? null : archivedName,
  };
}

/** What a place's page needs for its Loose contents card. */
export async function loadLoose(
  db: Database,
  placeId: string,
): Promise<{ vision: VisionState; contents: LooseCardData }> {
  const [contents, vision] = await Promise.all([
    getLooseContents(db, placeId),
    visionState(db),
  ]);
  // The card names what to unarchive: the nearest archived place, which is not always this one.
  const blockers = contents.editable
    ? null
    : await getArchivedBlockers(db, [placeId]);
  return {
    vision,
    contents: toLooseCard(contents, blockers?.get(placeId) ?? null),
  };
}

/**
 * A drawer's own contents and those of each of its bins, for the drawer page:
 * a bin with nothing is an empty card that is as editable as the drawer.
 */
export async function loadLooseForDrawer(
  db: Database,
  drawerId: string,
  binIds: readonly string[],
): Promise<{
  vision: VisionState;
  drawer: LooseCardData;
  bins: Record<string, LooseCardData>;
}> {
  const [drawer, held, vision] = await Promise.all([
    getLooseContents(db, drawerId),
    getLooseFor(db, binIds),
    visionState(db),
  ]);
  const blocked = [drawer, ...held.values()].some((c) => !c.editable);
  const blockers = blocked
    ? await getArchivedBlockers(db, [drawerId, ...binIds])
    : new Map<string, string>();
  const bins: Record<string, LooseCardData> = {};
  for (const id of binIds) {
    const own = held.get(id);
    bins[id] = own
      ? toLooseCard(own, blockers.get(id) ?? null)
      : emptyLooseCard(id, drawer.editable, blockers.get(drawerId) ?? null);
  }
  return {
    vision,
    drawer: toLooseCard(drawer, blockers.get(drawerId) ?? null),
    bins,
  };
}

/** Which places hold loose contents, for the holding lines of the tree and of "Inside ...". */
export type LooseMarks = {
  /** A place with a list or a photo, and every place above it. */
  holders: ReadonlySet<string>;
  /** The lists of the places that have one, by place id. */
  lists: ReadonlyMap<string, readonly string[]>;
};

/** The marks of a tree: its places' lists and photos, read in one query. */
export async function looseMarksFor(
  db: Database,
  tree: readonly TreeNode[],
): Promise<LooseMarks> {
  const ids: string[] = [];
  const walk = (node: TreeNode) => {
    if (node.kind === "compartment") return;
    ids.push(node.id);
    for (const child of node.children) walk(child);
  };
  for (const node of tree) walk(node);
  const held = await getLooseFor(db, ids);
  const own = new Set<string>();
  const lists = new Map<string, readonly string[]>();
  for (const [id, contents] of held) {
    if (contents.lines.length > 0) lists.set(id, contents.lines);
    if (contents.lines.length > 0 || contents.photo !== null) own.add(id);
  }
  return { holders: looseHolders(tree, own), lists };
}

/** The marks of the whole tree, read once per request. */
export const loadLooseMarks = cache(
  async (): Promise<LooseMarks> => looseMarksFor(getDb(), await loadTree()),
);
