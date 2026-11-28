import { ChevronRight } from "lucide-react";
import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import type { ReviewRow } from "./logic";
import type { CheckChange } from "./types";

export type DifferenceListProps = {
  rows: readonly ReviewRow[];
  /** Where a row goes to count that line again; rows are plain when left out. */
  hrefFor?: (row: ReviewRow) => string;
  label?: string;
};

/**
 * The item's name and spec. Both wrap, and the spec may drop to its own line:
 * two parts with one name differ only by their spec, so it is never cut.
 */
function ItemTitle({ name, spec }: { name: string; spec: string | null }) {
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
      <span className="type-body-strong min-w-0 break-words">{name}</span>
      {spec && (
        <span className="type-spec min-w-0 break-words font-normal text-muted">
          {spec}
        </span>
      )}
    </span>
  );
}

/**
 * Only the differences, one row each: the item, where it is, the gap between
 * the count and what was expected in words, and the change Finish makes as a
 * signed number with the stock now and the stock it will set. A line that needs
 * no change is not shown.
 */
export function DifferenceList({
  rows,
  hrefFor,
  label = "Differences",
}: DifferenceListProps) {
  return (
    <ul
      aria-label={label}
      className="m-0 box-border flex w-full list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-wall bg-surface p-0 text-ink"
    >
      {rows.map((row) => {
        const { line, difference } = row;
        const body = (
          <>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <ItemTitle name={line.itemName} spec={line.itemSpec} />
              <span className="type-code text-ink">{line.place}</span>
              <span className="type-small text-muted">
                {row.assumedZero
                  ? "Not counted, treated as zero"
                  : difference.text}
              </span>
              {row.sinceCount && (
                <span className="type-small text-muted">{row.sinceCount}</span>
              )}
            </span>
            <span className="flex flex-none flex-col items-end gap-0.5">
              <span className="type-code font-bold">{difference.signed}</span>
              <span className="type-code text-muted">
                {line.currentQty} → {row.target}
              </span>
            </span>
            {hrefFor && (
              <Icon
                icon={ChevronRight}
                size={20}
                className="flex-none text-muted"
              />
            )}
          </>
        );
        const classes = cx(
          "box-border flex min-h-16 min-w-0 flex-1 items-center gap-3 bg-surface px-4 py-3 text-ink no-underline",
          hrefFor && "active:bg-surface-2",
        );
        return (
          <li key={line.key} className="m-0 flex">
            {hrefFor ? (
              <Pressable href={hrefFor(row)} className={classes}>
                {body}
              </Pressable>
            ) : (
              <div className={classes}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** "Added 3" or "Removed 5": what a movement did, in words. */
export function changeWords(delta: number): string {
  return delta < 0 ? `Removed ${-delta}` : `Added ${delta}`;
}

/**
 * What a finished check changed: one row for every line the commit wrote a
 * movement for, with the real change (not the count minus a snapshot that
 * stock may have left behind), and the stock it found, then the stock it set.
 */
export function ChangeList({
  changes,
  label = "What changed",
}: {
  changes: readonly CheckChange[];
  label?: string;
}) {
  return (
    <ul
      aria-label={label}
      className="m-0 box-border flex w-full list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-wall bg-surface p-0 text-ink"
    >
      {changes.map((change) => (
        <li key={change.key} className="m-0 flex">
          <div className="box-border flex min-h-16 min-w-0 flex-1 items-center gap-3 bg-surface px-4 py-3 text-ink">
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <ItemTitle name={change.itemName} spec={change.itemSpec} />
              <span className="type-code text-ink">{change.place}</span>
              <span className="type-small text-muted">
                {changeWords(change.delta)}
              </span>
            </span>
            <span className="flex flex-none flex-col items-end gap-0.5">
              <span className="type-code font-bold">
                {change.delta < 0 ? `−${-change.delta}` : `+${change.delta}`}
              </span>
              <span className="type-code text-muted">
                {change.from} → {change.to}
              </span>
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
