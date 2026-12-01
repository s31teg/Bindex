import { AddBoxButton, AddPlaceButton } from "@/components/places/add-place";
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

/** Rows of grey blocks while the tree loads. */
export function TreeSkeleton({ className }: { className?: string }) {
  return (
    <div className={cx("flex flex-col gap-2", className)}>
      {["a", "b", "c", "d", "e", "f"].map((key) => (
        <Skeleton key={key} className="h-16 w-full" />
      ))}
    </div>
  );
}

/** The two add actions and the tree. `stacked` puts the buttons in a column (the desktop column). */
export async function TreeWithActions({
  stacked = false,
  className,
}: {
  stacked?: boolean;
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
      <PlaceTree nodes={toPlaceTree(tree, null, marks.holders)} />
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
