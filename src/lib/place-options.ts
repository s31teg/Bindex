import type { LocationKind } from "@/lib/domain";
import { gridKind, isGridSpace } from "@/lib/grid";

/** One choosable place, with its full path for display ("Office / Shelf A / Box 01 / B2"). */
export type PlaceOption = {
  id: string;
  code: string | null;
  kind: LocationKind;
  name: string;
  /** The first line of the place's notes ("Screws & Nuts"); null when none. */
  description: string | null;
  path: string;
  /**
   * Id of the place whose map this place is a cell of: the box of a compartment,
   * the drawer (or shelf, or other place) of a bin that has a spot on its grid.
   * Null for everything else, so a bin that is off the grid is a plain place.
   */
  boxId: string | null;
  /** What kind of grid the place has: an organiser box's compartments, a Gridfinity grid's bins, or none. */
  gridKind: "organiser" | "bins" | null;
  depth: number;
  /**
   * A bin: a box without a grid whose parent has a Gridfinity grid, on the grid
   * or off it. Present only when true, so every other option is as it was.
   */
  bin?: true;
};

type TreeLike = {
  id: string;
  code: string | null;
  kind: LocationKind;
  name: string;
  notes?: string | null;
  /** Grid fields, as the tree has them; left out, the place has no grid and no position. */
  gridRows?: number | null;
  gridCols?: number | null;
  rowIdx?: number | null;
  children: TreeLike[];
};

/** The first line of a note, trimmed; null when there is none. */
export function firstNoteLine(text: string | null | undefined): string | null {
  const line = text?.split("\n")[0]?.trim();
  return line ? line : null;
}

/**
 * Whether an option is a space on its place's map (a compartment, or a bin with
 * a spot on a drawer's grid): a picker groups it under that place and does not
 * list it one by one.
 */
export function isMapSpace(
  option: Pick<PlaceOption, "kind" | "boxId">,
): boolean {
  return option.kind === "compartment" || option.boxId !== null;
}

/**
 * The options without any bin and without what is inside a bin: where a bin can
 * be moved to. A bin goes to another place, not into a bin (its own spot on a
 * drawer's grid is chosen with Arrange bins).
 */
export function withoutBins(options: readonly PlaceOption[]): PlaceOption[] {
  const out: PlaceOption[] = [];
  let skipBelow: number | null = null;
  for (const option of options) {
    if (skipBelow !== null && option.depth > skipBelow) continue;
    skipBelow = null;
    if (option.bin) {
      skipBelow = option.depth;
      continue;
    }
    out.push(option);
  }
  return out;
}

/**
 * Flattens the place tree into choosable options, depth-first in tree order.
 * Compartments carry the id of their box, and a bin with a spot on a drawer's
 * grid the id of its drawer, so a picker can group them.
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
    parent: TreeLike | null,
  ) => {
    const names = [...trail, node.name];
    const own = {
      kind: node.kind,
      gridRows: node.gridRows ?? null,
      gridCols: node.gridCols ?? null,
    };
    const onParentsMap =
      parent !== null &&
      node.kind !== "compartment" &&
      isGridSpace(
        { kind: node.kind, rowIdx: node.rowIdx ?? null },
        {
          kind: parent.kind,
          gridRows: parent.gridRows ?? null,
          gridCols: parent.gridCols ?? null,
        },
      );
    const isBin =
      node.kind === "box" &&
      own.gridRows === null &&
      parent !== null &&
      gridKind({
        kind: parent.kind,
        gridRows: parent.gridRows ?? null,
        gridCols: parent.gridCols ?? null,
      }) === "bins";
    out.push({
      id: node.id,
      code: node.code,
      kind: node.kind,
      name: node.name,
      description: firstNoteLine(node.notes),
      path: names.join(separator),
      boxId:
        node.kind === "compartment"
          ? boxId
          : onParentsMap && parent
            ? parent.id
            : null,
      gridKind: gridKind(own),
      depth,
      ...(isBin ? { bin: true as const } : {}),
    });
    const nextBox = node.kind === "box" ? node.id : boxId;
    for (const child of node.children) {
      walk(child, names, nextBox, depth + 1, node);
    }
  };
  for (const node of nodes) walk(node, [], null, 0, null);
  return out;
}
