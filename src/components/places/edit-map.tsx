"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  compartmentLabel,
  type MapCompartment,
} from "@/components/compartment-map";
import {
  hiddenColumnsHint,
  isNavKey,
  nextCompartment,
} from "@/components/compartment-map-nav";
import { cx } from "@/components/ui/cx";
import { columnLetters, type Span, spansOverlap } from "@/lib/grid";
import { EditCellFace } from "./edit-cell-face";
import { type GridCell, toMapCompartments } from "./model";

export type EditMapProps = {
  rows: number;
  cols: number;
  /** Every compartment, and a cell for each place that has none. */
  cells: readonly GridCell[];
  /** The chosen rectangle; every cell it covers is drawn chosen. */
  rect: Span | null;
  /** A cell was tapped (or chosen with Enter or Space). */
  onTap: (cell: GridCell) => void;
  /** Shift with an arrow key: grow the rectangle to this cell. */
  onExtend?: (cell: GridCell) => void;
  /** Escape: clear the choice. */
  onClear?: () => void;
  label: string;
};

/**
 * The spoken label of a cell of the grid page: the map's own words, then
 * "chosen" ("A3, empty, chosen", "B1, Heat-set insert M2×3.5×4, 20 left, low,
 * chosen"). A cell with no compartment says so.
 */
export function gridCellLabel(
  cell: GridCell,
  mapCell: MapCompartment | undefined,
  chosen: boolean,
): string {
  const words = cell.uncovered
    ? `${cell.name}, no compartment`
    : mapCell
      ? compartmentLabel(mapCell, false)
      : cell.name;
  return chosen ? `${words}, chosen` : words;
}

/**
 * The box as it is edited on the grid page: the box page's map (60 px rows,
 * the same words in the cells, 64 px from 1024 px) where every cell is a
 * toggle. Two taps on opposite corners choose a rectangle; chosen cells are
 * ink (inverse fill, 2 px inner border: ink means chosen in a multi-selection,
 * amendments 7 and 32). Empty cells show their names, muted. A cell with no
 * compartment is a dashed toggle that can be chosen alone and added. From 8
 * columns the map scrolls sideways under a caption that names the hidden
 * columns. Arrows move between cells, Shift with an arrow grows the choice,
 * Enter or Space chooses, Escape clears; Home and End go to the ends of a row.
 */
export function EditMap({
  rows,
  cols,
  cells,
  rect,
  onTap,
  onExtend,
  onClear,
  label,
}: EditMapProps) {
  const groupRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [hiddenHint, setHiddenHint] = useState("");
  const mapCells = useMemo(() => {
    const real = cells.filter(
      (c): c is Extract<GridCell, { uncovered?: false }> => !c.uncovered,
    );
    return new Map(toMapCompartments(real).map((m) => [m.id, m]));
  }, [cells]);
  const stop =
    cells.find((c) => c.id === focusId)?.id ??
    cells.find((c) => rect && spansOverlap(rect, c))?.id ??
    cells[0]?.id;

  // Name the columns the map hides, now and after every scroll or resize.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    const measure = () => {
      if (box.scrollWidth <= box.clientWidth + 1) {
        setHiddenHint("");
        return;
      }
      const sticky = box.querySelector<HTMLElement>("[data-row-numbers]");
      const boxRect = box.getBoundingClientRect();
      const view = {
        left: boxRect.left + (sticky?.getBoundingClientRect().width ?? 0),
        right: boxRect.right,
      };
      const heads = Array.from(
        box.querySelectorAll<HTMLElement>("[data-col-head]"),
      ).map((head) => head.getBoundingClientRect());
      setHiddenHint(hiddenColumnsHint(heads, view));
    };
    measure();
    box.addEventListener("scroll", measure, { passive: true });
    if (typeof ResizeObserver === "undefined") {
      return () => box.removeEventListener("scroll", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => {
      box.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, []);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      onClear?.();
      return;
    }
    if (!isNavKey(event.key)) return;
    const from = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-cell-id]",
    )?.dataset.cellId;
    if (!from) return;
    const next = nextCompartment(cells, rows, cols, from, event.key);
    if (!next) return;
    event.preventDefault();
    setFocusId(next.id);
    if (event.shiftKey) {
      const cell = cells.find((c) => c.id === next.id);
      if (cell) onExtend?.(cell);
    }
    groupRef.current
      ?.querySelector<HTMLElement>(`[data-cell-id="${next.id}"]`)
      ?.focus();
  }

  const sizing = "auto-rows-[60px] lg:auto-rows-[64px]";
  return (
    <div className="flex w-full min-w-0 flex-col gap-2">
      {/* biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons; the key handler lives on it */}
      <div
        ref={groupRef}
        role="group"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="max-w-full min-w-0"
      >
        <div
          ref={scrollRef}
          className="relative flex w-full scroll-pr-2 scroll-pl-8 overflow-x-auto overscroll-x-contain rounded-md border border-wall bg-bg"
        >
          <div
            data-row-numbers=""
            className="sticky left-0 z-[2] flex w-6 flex-none flex-col border-wall border-r bg-bg"
          >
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
                  data-col-head=""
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
              {cells.map((c) => {
                const chosen = rect !== null && spansOverlap(rect, c);
                const mapCell = mapCells.get(c.id);
                const low = !chosen && mapCell?.state === "low";
                return (
                  <button
                    key={c.id}
                    type="button"
                    data-map-cell=""
                    data-cell-id={c.id}
                    data-chosen={chosen ? "" : undefined}
                    aria-pressed={chosen}
                    aria-label={gridCellLabel(c, mapCell, chosen)}
                    tabIndex={c.id === stop ? 0 : -1}
                    onClick={() => onTap(c)}
                    onFocus={() => setFocusId(c.id)}
                    className={cx(
                      "@container relative box-border flex min-w-0 flex-col items-stretch justify-center overflow-hidden text-center",
                      chosen
                        ? "border-2 border-on-inverse bg-inverse p-0.5 text-on-inverse"
                        : low
                          ? "border-2 border-on-warn-fill bg-warn-fill p-0.5 text-on-warn-fill"
                          : c.uncovered
                            ? "border border-dashed border-muted bg-bg p-1 text-ink active:bg-surface-2"
                            : "border-0 bg-surface p-1 text-ink active:bg-surface-2",
                    )}
                    style={{
                      gridRow: `${c.rowIdx + 1} / span ${c.rowSpan}`,
                      gridColumn: `${c.colIdx + 1} / span ${c.colSpan}`,
                    }}
                  >
                    {mapCell ? (
                      <EditCellFace c={mapCell} name={c.name} chosen={chosen} />
                    ) : (
                      <span
                        className={cx(
                          "type-code block truncate font-bold",
                          !chosen && "text-muted",
                        )}
                      >
                        {c.name}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      {hiddenHint && (
        <p className="type-caption m-0 text-muted">{hiddenHint}</p>
      )}
    </div>
  );
}
