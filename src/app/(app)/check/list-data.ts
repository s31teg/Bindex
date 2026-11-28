import type { CheckListEntry } from "@/components/stock-check/check-lists";
import { flattenPlaces } from "@/lib/place-options";
import type { TreeNode } from "@/server/services/locations";
import type { CheckListItem } from "@/server/services/stock-checks";

const lastStep = (path: string) => path.split(" / ").pop() ?? path;

/** The plain shape the check lists draw. */
export function checkEntries(
  checks: readonly CheckListItem[],
): CheckListEntry[] {
  return checks.map((check) => ({
    id: check.id,
    name: lastStep(check.scopePath),
    path: check.scopePath,
    status: check.status,
    startedAt: check.startedAt.toISOString(),
    total: check.summary.total,
    counted: check.summary.counted,
    differences: check.summary.differences,
    adjusted: check.summary.adjusted,
    totalAdded: check.summary.totalAdded,
    totalRemoved: check.summary.totalRemoved,
  }));
}

export type StartPlaceOption = {
  /** What the start address carries: the place's short code, else its id. */
  value: string;
  label: string;
  /** Items stored in it and below it. */
  items: number;
  inProgress: boolean;
};

function countsOf(
  nodes: readonly TreeNode[],
  into = new Map<string, number>(),
) {
  for (const node of nodes) {
    into.set(node.id, node.itemCount);
    countsOf(node.children, into);
  }
  return into;
}

/**
 * The places a check can start from: every place that is not a single
 * compartment and holds something, in tree order ("Office / Shelf A / Box 01").
 */
export function placesToCheck(
  tree: readonly TreeNode[],
  withOpenCheck: ReadonlySet<string>,
): StartPlaceOption[] {
  const counts = countsOf(tree);
  return flattenPlaces(tree)
    .filter((place) => place.kind !== "compartment")
    .map((place) => ({
      value: place.code ?? place.id,
      label: place.path,
      items: counts.get(place.id) ?? 0,
      inProgress: withOpenCheck.has(place.id),
    }))
    .filter((place) => place.items > 0);
}
