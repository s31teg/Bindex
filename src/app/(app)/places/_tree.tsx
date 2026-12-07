import { AddBoxButton, AddPlaceButton } from "@/components/places/add-place";
import { PLACE_COLUMNS_GRID } from "@/components/places/place-columns";
import { PlaceTree } from "@/components/places/place-tree";
import { Skeleton } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { requireUserOrRedirect } from "@/server/auth/guards";
import {
  containerOptions,
  loadDescriptionChars,
  loadLooseMarks,
  loadTree,
  toPlaceTree,
} from "./_data";

/**
 * Rows of grey blocks while the tree loads. With `columns` (the /places
 * overview) those are for under 1024 px; from there a button block and three
 * column blocks on the same grid.
 */
export function TreeSkeleton({
  className,
  columns = false,
}: {
  className?: string;
  columns?: boolean;
}) {
  const rows = (
    <div
      className={cx("flex flex-col gap-2", columns ? "lg:hidden" : className)}
    >
      {["a", "b", "c", "d", "e", "f"].map((key) => (
        <Skeleton key={key} className="h-16 w-full" />
      ))}
    </div>
  );
  if (!columns) return rows;
  return (
    <>
      {rows}
      <div className="hidden lg:flex lg:flex-col lg:gap-4">
        <Skeleton className="h-11 w-80" />
        <div className={PLACE_COLUMNS_GRID}>
          {["a", "b", "c"].map((key) => (
            <Skeleton key={key} className="h-72 w-full" />
          ))}
        </div>
      </div>
    </>
  );
}

/** The two add actions and the tree. `stacked` puts the buttons in a column (the desktop column). */
export async function TreeWithActions({
  stacked = false,
  columns = false,
  className,
}: {
  stacked?: boolean;
  columns?: boolean;
  className?: string;
}) {
  await requireUserOrRedirect();
  const [tree, marks, descriptionChars] = await Promise.all([
    loadTree(),
    loadLooseMarks(),
    loadDescriptionChars(),
  ]);
  const options = containerOptions(tree);
  return (
    <div className={cx("flex flex-col gap-4", className)}>
      <div className={cx("flex gap-2", stacked ? "flex-col" : "flex-wrap")}>
        <AddPlaceButton
          options={options}
          variant="primary"
          descriptionChars={descriptionChars}
        />
        <AddBoxButton options={options} />
      </div>
      <PlaceTree
        nodes={toPlaceTree(tree, null, marks.holders)}
        columns={columns}
      />
    </div>
  );
}

/** The desktop column: a heading, then the actions and the tree. */
export function TreeColumn() {
  return (
    <div className="flex flex-col gap-4 p-4">
      <h2 className="type-h3 m-0">Places</h2>
      <TreeWithActions stacked />
    </div>
  );
}
