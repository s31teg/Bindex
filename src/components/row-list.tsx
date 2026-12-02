import type { ReactNode } from "react";
import { cx } from "./ui/cx";

export type RowListProps = {
  /** `li` rows: InventoryRow, DrawerRow, MovementRow. */
  children: ReactNode;
  /** Accessible name of the list. */
  label?: string;
  /** The id of the element that names the list (a caption), instead of `label`. */
  labelledBy?: string;
  className?: string;
};

/**
 * The list card that holds rows: a 1 px wall border, radius 10, hairlines
 * between rows. Rows are `li` elements; the card clips their corners.
 */
export function RowList({
  children,
  label,
  labelledBy,
  className,
}: RowListProps) {
  return (
    <ul
      aria-label={label}
      aria-labelledby={labelledBy}
      className={cx(
        "m-0 box-border flex w-full list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-wall bg-surface p-0 text-ink",
        className,
      )}
    >
      {children}
    </ul>
  );
}

/** The 8 px accent square that marks a selected or current row, in its left padding. */
export function RowMarker() {
  return (
    <span
      aria-hidden="true"
      data-row-marker=""
      className="absolute top-1/2 left-1 size-2 -translate-y-1/2 bg-accent"
    />
  );
}
