import type { LocationKind } from "@/lib/domain";

/** One choosable place, with its full path for display ("Office / Shelf A / Box 01 / B2"). */
export type PlaceOption = {
  id: string;
  code: string | null;
  kind: LocationKind;
  name: string;
  path: string;
  /** Id of the box a compartment belongs to; null for everything else. */
  boxId: string | null;
  depth: number;
};

type TreeLike = {
  id: string;
  code: string | null;
  kind: LocationKind;
  name: string;
  children: TreeLike[];
};

/**
 * Flattens the place tree into choosable options, depth-first in tree order.
 * Compartments carry the id of their box so a picker can group them.
 */
export function flattenPlaces(
  nodes: readonly TreeLike[],
  separator = " / ",
): PlaceOption[] {
  const out: PlaceOption[] = [];
  const walk = (
    node: TreeLike,
    trail: string[],
    boxId: string | null,
    depth: number,
  ) => {
    const names = [...trail, node.name];
    out.push({
      id: node.id,
      code: node.code,
      kind: node.kind,
      name: node.name,
      path: names.join(separator),
      boxId: node.kind === "compartment" ? boxId : null,
      depth,
    });
    const nextBox = node.kind === "box" ? node.id : boxId;
    for (const child of node.children) walk(child, names, nextBox, depth + 1);
  };
  for (const node of nodes) walk(node, [], null, 0);
  return out;
}
