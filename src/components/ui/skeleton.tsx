import { cx } from "./cx";

export type SkeletonProps = {
  /** Size and layout classes, for example "h-5 w-32". */
  className?: string;
};

/**
 * A quiet placeholder block for Suspense fallbacks: flat surface2, no
 * shimmer, hidden from assistive technology.
 */
export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      data-skeleton=""
      className={cx("rounded-md bg-surface-2", className)}
    />
  );
}
