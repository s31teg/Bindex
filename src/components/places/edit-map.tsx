"use client";

import { useMemo, useRef, useState } from "react";
import { isNavKey, nextCompartment } from "@/components/compartment-map-nav";
import { StockGlyph } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { columnLetters, type Span, spansOverlap } from "@/lib/grid";
import type { BoxCompartment } from "./model";

export type EditMapProps = {
  rows: number;
  cols: number;
  compartments: readonly BoxCompartment[];
  /** The selected rectangle; every compartment it covers is drawn selected. */
  rect: Span | null;
  /** A cell was tapped. */
  onTap: (compartment: BoxCompartment) => void;
  label: string;
};

/** The spoken label of a cell in the editor. */
export function editCellLabel(
  c: Pick<BoxCompartment, "name" | "items" | "rowSpan" | "colSpan">,
  selected: boolean,
): string {
  const merged = c.rowSpan > 1 || c.colSpan > 1;
  const parts: string[] = [c.name];
  if (merged) parts.push("merged");
  parts.push(c.items.length === 0 ? "empty" : "holds stock");
  if (selected) parts.push("selected");
  return parts.join(", ");
}

/**
 * The box as it is edited: the same grid with column letters and row numbers,
 * but every cell is a toggle. Tapping cells grows one rectangle (ink fill =
 * selected); it is what Merge then joins. Cells that hold stock carry the
 * in-stock glyph, so you can see what a merge would combine. Arrow keys, Home
 * and End move between cells.
 */
export function EditMap({
  rows,
  cols,
  compartments,
  rect,
  onTap,
  label,
}: EditMapProps) {
  const groupRef = useRef<HTMLDivElement>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const stop =
    compartments.find((c) => c.id === focusId)?.id ??
    compartments.find((c) => rect && spansOverlap(rect, c))?.id ??
    compartments[0]?.id;
  const cells = useMemo(
    () =>
      compartments.map((c) => ({
        id: c.id,
        rowIdx: c.rowIdx,
        colIdx: c.colIdx,
        rowSpan: c.rowSpan,
        colSpan: c.colSpan,
      })),
    [compartments],
  );

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!isNavKey(event.key)) return;
    const from = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-cell-id]",
    )?.dataset.cellId;
    if (!from) return;
    const next = nextCompartment(cells, rows, cols, from, event.key);
    if (!next) return;
    event.preventDefault();
    setFocusId(next.id);
    groupRef.current
      ?.querySelector<HTMLElement>(`[data-cell-id="${next.id}"]`)
      ?.focus();
  }

  const sizing = "auto-rows-[44px] lg:auto-rows-[56px]";
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons; the arrow-key handler lives on it
    <div
      ref={groupRef}
      role="group"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="max-w-full min-w-0"
    >
      <div className="relative flex w-full overflow-x-auto overscroll-x-contain rounded-md border border-wall bg-bg">
        <div className="sticky left-0 z-[2] flex w-6 flex-none flex-col border-wall border-r bg-bg">
          <div className="h-6" aria-hidden="true" />
          <div
            className={cx("grid gap-[2px] p-[2px]", sizing)}
            aria-hidden="true"
          >
            {Array.from({ length: rows }, (_, r) => (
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
          style={{ minWidth: `${cols * 46 + 2 + 16}px` }}
        >
          <div
            aria-hidden="true"
            className="grid h-6 gap-[2px] px-[2px]"
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(44px, 1fr))`,
            }}
          >
            {Array.from({ length: cols }, (_, c) => (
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
            className={cx("grid flex-1 gap-[2px] bg-wall p-[2px]", sizing)}
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(44px, 1fr))`,
            }}
          >
            {compartments.map((c) => {
              const selected = rect !== null && spansOverlap(rect, c);
              return (
                <button
                  key={c.id}
                  type="button"
                  data-map-cell=""
                  data-cell-id={c.id}
                  aria-pressed={selected}
                  aria-label={editCellLabel(c, selected)}
                  tabIndex={c.id === stop ? 0 : -1}
                  onClick={() => onTap(c)}
                  onFocus={() => setFocusId(c.id)}
                  className={cx(
                    "relative box-border flex min-w-0 flex-col items-center justify-center gap-0.5 border-0 p-0",
                    selected
                      ? "bg-inverse text-on-inverse"
                      : "bg-surface text-ink active:bg-surface-2",
                  )}
                  style={{
                    gridRow: `${c.rowIdx + 1} / span ${c.rowSpan}`,
                    gridColumn: `${c.colIdx + 1} / span ${c.colSpan}`,
                  }}
                >
                  <span
                    className={cx(
                      "type-code font-bold",
                      !selected && "text-muted",
                    )}
                  >
                    {c.name}
                  </span>
                  {c.items.length > 0 && (
                    <StockGlyph
                      state="ok"
                      size={20}
                      tone={selected ? "current" : "state"}
                      label="Holds stock"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
