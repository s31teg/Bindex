"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { StockGlyph } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import { columnLetters, layoutGrid, spanName } from "@/lib/grid";
import {
  hiddenColumnsHint,
  isNavKey,
  nextCompartment,
} from "./compartment-map-nav";

export type CompartmentState = "empty" | "occupied" | "low" | "out";

export type MapCompartment = {
  id: string;
  rowIdx: number;
  colIdx: number;
  /** Rows covered by a merged compartment; 1 when left out. */
  rowSpan?: number;
  /** Columns covered by a merged compartment; 1 when left out. */
  colSpan?: number;
  /** empty: no part assigned. occupied: a part lives here. low and out: its stock state. */
  state: CompartmentState;
  /** Quantity on hand; shown for occupied, low and out. Leave out for a part shown only as occupied. */
  quantity?: number;
  /** The part, for the spoken label. */
  itemName?: string;
  /** Link mode: the cell opens this page. */
  href?: string;
};

export type CompartmentMapProps = {
  rows: number;
  cols: number;
  compartments: readonly MapCompartment[];
  /** The one selected compartment. */
  selectedId?: string | null;
  /** Button mode: called with the compartment's id. A cell with an `href` is a link instead. */
  onSelect?: (id: string) => void;
  /** Accessible name of the map, for example "Box 01 compartments". */
  label?: string;
  className?: string;
};

/** A compartment's name: its cell ("B2") or, merged, its full range ("A3-C4"). */
export function compartmentName(c: MapCompartment): string {
  return spanName({
    rowIdx: c.rowIdx,
    colIdx: c.colIdx,
    rowSpan: c.rowSpan ?? 1,
    colSpan: c.colSpan ?? 1,
  });
}

/**
 * The spoken label of a cell, with its state in words:
 * "D1, empty", "B2, Heat-set insert, 132 left", "E1, 8 left, low",
 * "D2, out", "C2, Hex nut, 6 left, low, selected".
 */
export function compartmentLabel(c: MapCompartment, selected: boolean): string {
  const parts: string[] = [compartmentName(c)];
  if (c.state === "empty") parts.push("empty");
  else {
    if (c.itemName) parts.push(c.itemName);
    if (c.state === "out") parts.push("out");
    else {
      if (c.quantity !== undefined) parts.push(`${c.quantity} left`);
      else if (c.state === "occupied") parts.push("occupied");
      if (c.state === "low") parts.push("low");
    }
  }
  if (selected) parts.push("selected");
  return parts.join(", ");
}

const CELL =
  "relative box-border flex min-w-0 flex-col items-center justify-center gap-0.5 p-0 text-ink";

function cellTone(c: MapCompartment, selected: boolean): string {
  if (selected) return "border-2 border-on-accent bg-accent text-on-accent";
  if (c.state === "low")
    return "border-2 border-on-warn-fill bg-warn-fill text-on-warn-fill";
  return "border-0 bg-surface active:bg-surface-2";
}

function CellContent({
  c,
  selected,
}: {
  c: MapCompartment;
  selected: boolean;
}) {
  const merged = (c.rowSpan ?? 1) > 1 || (c.colSpan ?? 1) > 1;
  const onFill = selected || c.state === "low";
  const range = merged || selected;
  const qtyClass = selected ? "type-qty-sm" : "type-code font-bold";
  // An in-stock cell draws the key's "Occupied" glyph above its number: 20 px
  // of glyph, 2 px of gap and the number fit the 44 px row. A selected cell
  // (range, number) and a merged cell of one row (range, glyph, number) have
  // no room for it; the key's Selected swatch carries no glyph either.
  const glyphWithNumber = !selected && (!merged || (c.rowSpan ?? 1) > 1);
  return (
    <>
      {range && (
        <span className={cx("type-code font-bold", !onFill && "text-muted")}>
          {compartmentName(c)}
        </span>
      )}
      {c.state === "occupied" && c.quantity !== undefined && (
        <>
          {glyphWithNumber && <StockGlyph state="ok" size={20} />}
          <span className={qtyClass}>{c.quantity}</span>
        </>
      )}
      {c.state === "occupied" && c.quantity === undefined && !selected && (
        <StockGlyph state="ok" size={20} />
      )}
      {c.state === "low" && (
        <span className="flex items-center gap-1">
          <StockGlyph state="low" size={20} tone="current" />
          <span className={qtyClass}>{c.quantity}</span>
        </span>
      )}
      {c.state === "out" && (
        <span className="flex items-center gap-1">
          <StockGlyph
            state="out"
            size={20}
            tone={selected ? "current" : "state"}
          />
          <span className={qtyClass}>0</span>
        </span>
      )}
    </>
  );
}

/**
 * An organiser box as a grid of cells on wall-coloured lines (2 px walls),
 * with column letters across the top and row numbers down the left. Cells are
 * at least 44 px square (56 px tall from 1024 px) and are links (give `href`)
 * or buttons (give `onSelect`); with neither they are static. Every cell says
 * its state in words in its aria-label. A box too wide for its container
 * scrolls sideways inside the map, the row numbers stay in view behind a
 * right wall, a hint names the hidden columns ("G–J"), and the selected cell
 * is centred on open. The scroll box leaves 8 px of room on the left, right
 * and bottom so the focus ring and its halo are never clipped. Arrow keys, Home and End move between
 * cells (one tab stop, roving). Merged compartments span cells and show their
 * range.
 */
export function CompartmentMap({
  rows,
  cols,
  compartments,
  selectedId = null,
  onSelect,
  label = "Compartments",
  className,
}: CompartmentMapProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const layout = useMemo(
    () =>
      layoutGrid(
        rows,
        cols,
        compartments.map((c) => ({
          ...c,
          rowSpan: c.rowSpan ?? 1,
          colSpan: c.colSpan ?? 1,
        })),
      ),
    [rows, cols, compartments],
  );
  const [focusId, setFocusId] = useState<string | null>(null);
  const [hiddenHint, setHiddenHint] = useState("");
  const stopId =
    (focusId && layout.cells.some((c) => c.id === focusId) ? focusId : null) ??
    (selectedId && layout.cells.some((c) => c.id === selectedId)
      ? selectedId
      : null) ??
    layout.cells[0]?.id ??
    null;

  // Centre the selected cell on open, inside the map only (never scroll the page).
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || !selectedId) return;
    const cell = Array.from(
      box.querySelectorAll<HTMLElement>("[data-cell-id]"),
    ).find((el) => el.dataset.cellId === selectedId);
    if (!cell || box.scrollWidth <= box.clientWidth) return;
    const boxRect = box.getBoundingClientRect();
    const cellRect = cell.getBoundingClientRect();
    const left = cellRect.left - boxRect.left + box.scrollLeft;
    box.scrollLeft = Math.max(0, left - (box.clientWidth - cellRect.width) / 2);
  }, [selectedId]);

  // Name the columns the box hides, now and after every scroll or resize.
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
    if (!isNavKey(event.key)) return;
    const el = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-cell-id]",
    );
    if (!el?.dataset.cellId) return;
    const next = nextCompartment(
      layout.cells,
      rows,
      cols,
      el.dataset.cellId,
      event.key,
    );
    if (!next) return;
    event.preventDefault();
    setFocusId(next.id);
    const target = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>("[data-cell-id]"),
    ).find((node) => node.dataset.cellId === next.id);
    target?.focus();
  }

  const rowSize = "auto-rows-[44px] lg:auto-rows-[56px]";
  return (
    <div className={cx("flex w-full min-w-0 flex-col gap-2", className)}>
      {/* biome-ignore lint/a11y/useSemanticElements: a group of cells; the arrow-key handler lives on it */}
      <div
        role="group"
        aria-label={label}
        onKeyDown={onKeyDown}
        onFocus={(event) => {
          const id = (event.target as HTMLElement).dataset?.cellId;
          if (id) setFocusId(id);
        }}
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
              className={cx("grid gap-[2px] p-[2px]", rowSize)}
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
              className={cx("grid flex-1 gap-[2px] bg-wall p-[2px]", rowSize)}
              style={{
                gridTemplateColumns: `repeat(${cols}, minmax(44px, 1fr))`,
              }}
            >
              {layout.uncovered.map((u) => (
                <span
                  key={`u-${u.rowIdx}-${u.colIdx}`}
                  aria-hidden="true"
                  className="bg-surface"
                  style={{
                    gridRow: `${u.rowIdx + 1}`,
                    gridColumn: `${u.colIdx + 1}`,
                  }}
                />
              ))}
              {layout.cells.map((c) => {
                const selected = c.id === selectedId;
                const text = compartmentLabel(c, selected);
                const common = {
                  "data-map-cell": "",
                  "data-cell-id": c.id,
                  "data-state": c.state,
                  "aria-label": text,
                  className: cx(CELL, cellTone(c, selected)),
                  style: {
                    gridRow: `${c.rowIdx + 1} / span ${c.rowSpan}`,
                    gridColumn: `${c.colIdx + 1} / span ${c.colSpan}`,
                  },
                };
                const content = <CellContent c={c} selected={selected} />;
                if (c.href) {
                  return (
                    <Pressable
                      key={c.id}
                      href={c.href}
                      {...common}
                      tabIndex={c.id === stopId ? 0 : -1}
                      aria-current={selected ? "true" : undefined}
                    >
                      {content}
                    </Pressable>
                  );
                }
                if (onSelect) {
                  return (
                    <button
                      key={c.id}
                      type="button"
                      {...common}
                      tabIndex={c.id === stopId ? 0 : -1}
                      aria-pressed={selected}
                      onClick={() => onSelect(c.id)}
                    >
                      {content}
                    </button>
                  );
                }
                return (
                  <div key={c.id} role="img" {...common}>
                    {content}
                  </div>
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
