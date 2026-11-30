import "server-only";
import { cache } from "react";
import type { BinGridData } from "@/components/places/bin-model";
import {
  type BoxCompartment,
  type CompartmentItem,
  itemHref,
  type PlaceTreeNode,
} from "@/components/places/model";
import { gridKind, isBinGrid } from "@/lib/grid";
import { flattenPlaces, type PlaceOption } from "@/lib/place-options";
import { getDb } from "@/server/db/client";
import type { Database } from "@/server/db/types";
import type { BinGrid, BinView } from "@/server/services/bins";
import {
  type BoxGrid,
  type GridItem,
  getTree,
  type TreeNode,
} from "@/server/services/locations";
import { itemFacts } from "./_facts";
import { firstLine } from "./_view";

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
 * The tree as plain data for the client: no compartments, and no bins (a
 * drawer with a grid says how many it has, as a box does not list its
 * compartments), counts split into low and out.
 */
export function toPlaceTree(
  nodes: readonly TreeNode[],
  parent: TreeNode | null = null,
): PlaceTreeNode[] {
  return nodes
    .filter((node) => node.kind !== "compartment" && !isBinNode(node, parent))
    .map((node) => {
      const bins = node.children.filter((child) =>
        isBinNode(child, node),
      ).length;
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
        children: toPlaceTree(node.children, node),
      };
    });
}

/**
 * Where something can be put: every place except compartments and organiser
 * boxes (a box with a grid holds its compartments only). A drawer, shelf or
 * other place with a Gridfinity grid takes places and items like any other.
 */
export function containerOptions(
  tree: readonly TreeNode[],
  excludeSubtreeOf?: string,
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
  return flattenPlaces(tree).filter((option) => !blocked.has(option.id));
}

export type BoxView = {
  compartments: BoxCompartment[];
  /** Items stocked on the box itself, outside any compartment. */
  loose: BoxCompartment["items"];
  /** Every item in the box, once per stock row. */
  all: BoxCompartment["items"];
};

/** A box's grid with each item linked to its page. */
export async function loadBoxView(
  db: Database,
  grid: BoxGrid,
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
    qty: item.qty,
    minQty: item.minQty,
    state: item.state,
    unit: facts.get(item.itemId)?.unit ?? "pcs",
    kind: facts.get(item.itemId)?.kind ?? "part",
    href: itemHref({
      code: facts.get(item.itemId)?.code ?? null,
      id: item.itemId,
    }),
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

/** A bin grid with each item linked to its page and its facts: the data a client screen needs. */
export async function loadBinView(
  db: Database,
  grid: BinGrid,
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
    qty: item.qty,
    minQty: item.minQty,
    state: item.state,
    unit: facts.get(item.itemId)?.unit ?? "pcs",
    kind: facts.get(item.itemId)?.kind ?? "part",
    href: itemHref({
      code: facts.get(item.itemId)?.code ?? null,
      id: item.itemId,
    }),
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
