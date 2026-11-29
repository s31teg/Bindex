import "server-only";
import { cache } from "react";
import {
  type BoxCompartment,
  itemHref,
  type PlaceTreeNode,
} from "@/components/places/model";
import { flattenPlaces, type PlaceOption } from "@/lib/place-options";
import { getDb } from "@/server/db/client";
import type { Database } from "@/server/db/types";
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

/** The tree as plain data for the client: no compartments, counts split into low and out. */
export function toPlaceTree(nodes: readonly TreeNode[]): PlaceTreeNode[] {
  return nodes
    .filter((node) => node.kind !== "compartment")
    .map((node) => ({
      id: node.id,
      code: node.code,
      kind: node.kind,
      name: node.name,
      description: firstLine(node.notes),
      itemCount: node.itemCount,
      lowCount: Math.max(0, node.lowOrOutCount - node.outCount),
      outCount: node.outCount,
      children: toPlaceTree(node.children),
    }));
}

/** Where something can be put: every place except compartments and boxes with a grid. */
export function containerOptions(
  tree: readonly TreeNode[],
  excludeSubtreeOf?: string,
): PlaceOption[] {
  const blocked = new Set<string>();
  const walk = (node: TreeNode, inside: boolean) => {
    const skip = inside || node.id === excludeSubtreeOf;
    if (skip || node.kind === "compartment" || node.gridRows !== null) {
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
