"use client";

import { Check } from "lucide-react";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { columnLetters, layoutGrid } from "@/lib/grid";
import { type CellProgress, cellProgress } from "./logic";
import type { CheckBoxView, CheckLineView } from "./types";

export type CheckMapProps = {
  box: CheckBoxView;
  lines: readonly CheckLineView[];
  /** The compartment being counted. */
  currentId: string | null;
  /** Called with a compartment's id; only compartments with something to count are buttons. */
  onSelect: (id: string) => void;
  className?: string;
};

function cellWords(name: string, progress: CellProgress, current: boolean) {
  const state =
    progress === "none"
      ? "nothing to count"
      : progress === "counted"
        ? "counted"
        : progress === "partial"
          ? "partly counted"
          : "not counted";
  return current ? `${name}, current, ${state}` : `${name}, ${state}`;
}

/**
 * A box as a grid for counting: every compartment says where it stands without
 * relying on colour. Counted: a tick and its name. Current: the accent fill
 * with a heavier border, and "now". Still to count: its name alone. Nothing to
 * count (no stock expected there): a quiet, inert cell. Tapping a compartment
 * with stock goes to its line.
 */
export function CheckMap({
  box,
  lines,
  currentId,
  onSelect,
  className,
}: CheckMapProps) {
  const layout = layoutGrid(box.rows, box.cols, box.cells);
  const rowSize = "auto-rows-[44px] lg:auto-rows-[56px]";
  return (
    <div className={cx("flex w-full min-w-0 flex-col gap-2", className)}>
      {/* biome-ignore lint/a11y/useSemanticElements: a group of cell buttons */}
      <div role="group" aria-label={`${box.name} compartments`}>
        <div className="flex w-full overflow-x-auto overscroll-x-contain rounded-md border border-wall bg-bg">
          <div className="sticky left-0 z-[2] flex w-6 flex-none flex-col border-wall border-r bg-bg">
            <div className="h-6" aria-hidden="true" />
            <div
              className={cx("grid gap-[2px] p-[2px]", rowSize)}
              aria-hidden="true"
            >
              {Array.from({ length: box.rows }, (_, r) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional
                  key={r}
                  className="type-code flex items-center justify-center text-muted"
                >
                  {r + 1}
                </span>
              ))}
            </div>
          </div>
          <div
            className="flex flex-1 flex-col pr-2 pb-2 pl-2"
            style={{ minWidth: `${box.cols * 46 + 2 + 16}px` }}
          >
            <div
              aria-hidden="true"
              className="grid h-6 gap-[2px] px-[2px]"
              style={{
                gridTemplateColumns: `repeat(${box.cols}, minmax(44px, 1fr))`,
              }}
            >
              {Array.from({ length: box.cols }, (_, c) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                  key={c}
                  className="type-code flex items-center justify-center text-muted"
                >
                  {columnLetters(c)}
                </span>
              ))}
            </div>
            <div
              className={cx("grid flex-1 gap-[2px] bg-wall p-[2px]", rowSize)}
              style={{
                gridTemplateColumns: `repeat(${box.cols}, minmax(44px, 1fr))`,
              }}
            >
              {layout.uncovered.map((u) => (
                <span
                  key={`u-${u.rowIdx}-${u.colIdx}`}
                  aria-hidden="true"
                  className="bg-surface-2"
                  style={{
                    gridRow: `${u.rowIdx + 1}`,
                    gridColumn: `${u.colIdx + 1}`,
                  }}
                />
              ))}
              {layout.cells.map((cell) => {
                const progress = cellProgress(lines, cell.id);
                const current = cell.id === currentId;
                const here = lines.filter((l) => l.locationId === cell.id);
                const done = here.filter((l) => l.countedQty !== null).length;
                const words = cellWords(cell.name, progress, current);
                const style = {
                  gridRow: `${cell.rowIdx + 1} / span ${cell.rowSpan}`,
                  gridColumn: `${cell.colIdx + 1} / span ${cell.colSpan}`,
                };
                const inner = (
                  <>
                    {progress === "counted" && <Icon icon={Check} size={16} />}
                    <span className="type-code font-bold">{cell.name}</span>
                    {progress === "partial" && (
                      <span className="type-code">
                        {done}/{here.length}
                      </span>
                    )}
                    {current && (
                      <span className="type-code font-bold">now</span>
                    )}
                  </>
                );
                if (progress === "none") {
                  return (
                    <div
                      key={cell.id}
                      role="img"
                      aria-label={words}
                      className="flex flex-col items-center justify-center bg-surface-2 p-0 text-muted"
                      style={style}
                    >
                      <span className="type-code">{cell.name}</span>
                    </div>
                  );
                }
                return (
                  <button
                    key={cell.id}
                    type="button"
                    data-map-cell=""
                    data-progress={progress}
                    aria-label={words}
                    aria-current={current ? "true" : undefined}
                    onClick={() => onSelect(cell.id)}
                    className={cx(
                      "relative box-border flex min-w-0 flex-col items-center justify-center gap-0 p-0",
                      current
                        ? "border-2 border-on-accent bg-accent text-on-accent"
                        : "border-0 bg-surface text-ink active:bg-surface-2",
                    )}
                    style={style}
                  >
                    {inner}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <CheckMapKey />
    </div>
  );
}

/** The key under the map: one swatch per state, drawn the way the cells are. */
export function CheckMapKey({ className }: { className?: string }) {
  const swatch =
    "box-border flex size-6 flex-none items-center justify-center border border-wall";
  return (
    <ul
      aria-label="Key"
      className={cx(
        "type-caption m-0 flex list-none flex-wrap gap-x-4 gap-y-2 p-0 text-ink",
        className,
      )}
    >
      <li className="flex items-center gap-2">
        <span className={cx(swatch, "bg-surface")} aria-hidden="true">
          <Icon icon={Check} size={16} />
        </span>
        Counted
      </li>
      <li className="flex items-center gap-2">
        <span
          className={cx(swatch, "border-2 bg-accent text-on-accent")}
          aria-hidden="true"
        />
        Current
      </li>
      <li className="flex items-center gap-2">
        <span className={cx(swatch, "bg-surface")} aria-hidden="true" />
        To count
      </li>
      <li className="flex items-center gap-2">
        <span className={cx(swatch, "bg-surface-2")} aria-hidden="true" />
        Nothing to count
      </li>
    </ul>
  );
}
