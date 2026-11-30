"use client";

import { Check } from "lucide-react";
import type { CSSProperties } from "react";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import {
  binMapAxes,
  drawnFreeAreas,
  freeCellName,
  mapTracks,
  trackExtent,
} from "@/lib/bin-grid";
import { columnLetters, layoutGrid, type Span } from "@/lib/grid";
import { type CellProgress, cellProgress } from "./logic";
import type { CheckBoxView, CheckCellView, CheckLineView } from "./types";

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
  const renderCell = (cell: CheckCellView, style: CSSProperties) =>
    CheckCell({ cell, lines, currentId, onSelect, style, bin: false });
  if (box.gridKind === "bins") {
    return (
      <BinCheckMap
        box={box}
        lines={lines}
        currentId={currentId}
        onSelect={onSelect}
        className={className}
      />
    );
  }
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
              {layout.cells.map((cell) =>
                renderCell(cell, {
                  gridRow: `${cell.rowIdx + 1} / span ${cell.rowSpan}`,
                  gridColumn: `${cell.colIdx + 1} / span ${cell.colSpan}`,
                }),
              )}
            </div>
          </div>
        </div>
      </div>
      <CheckMapKey />
    </div>
  );
}

/**
 * One cell of the map: counted (a tick), current (accent, "now"), still to
 * count (its name), or nothing to count (quiet and inert). A bin's cell clips
 * what does not fit its 44 px.
 */
function CheckCell({
  cell,
  lines,
  currentId,
  onSelect,
  style,
  bin,
}: {
  cell: CheckCellView;
  lines: readonly CheckLineView[];
  currentId: string | null;
  onSelect: (id: string) => void;
  style: CSSProperties;
  bin: boolean;
}) {
  const progress = cellProgress(lines, cell.id);
  const current = cell.id === currentId;
  const here = lines.filter((l) => l.locationId === cell.id);
  const done = here.filter((l) => l.countedQty !== null).length;
  const words = cellWords(cell.name, progress, current);
  const inner = (
    <>
      {progress === "counted" && <Icon icon={Check} size={16} />}
      <span className="type-code font-bold">{cell.name}</span>
      {progress === "partial" && (
        <span className="type-code">
          {done}/{here.length}
        </span>
      )}
      {current && <span className="type-code font-bold">now</span>}
    </>
  );
  if (progress === "none") {
    return (
      <div
        key={cell.id}
        role="img"
        aria-label={words}
        className={cx(
          "flex flex-col items-center justify-center bg-surface-2 p-0 text-muted",
          bin && "overflow-hidden",
        )}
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
        bin && "overflow-hidden",
        current
          ? "border-2 border-on-accent bg-accent text-on-accent"
          : "border-0 bg-surface text-ink active:bg-surface-2",
      )}
      style={style}
    >
      {inner}
    </button>
  );
}

/**
 * A drawer's bins as a grid for counting (the same states as the box's map): a
 * unit a half edge cuts is drawn split, so every bin and half stays a 44 px
 * target; a free unit is a dashed, inert square; letters and numbers stay per
 * unit; "Front" sits under the map.
 */
function BinCheckMap({
  box,
  lines,
  currentId,
  onSelect,
  className,
}: CheckMapProps) {
  const spans = box.cells.map<Span>((c) => ({
    rowIdx: c.rowIdx,
    colIdx: c.colIdx,
    rowSpan: c.rowSpan,
    colSpan: c.colSpan,
  }));
  const axes = binMapAxes(box.rows, box.cols, spans);
  const rowTracks = mapTracks(axes.rows, box.rows);
  const colTracks = mapTracks(axes.cols, box.cols);
  const free = drawnFreeAreas(box.rows, box.cols, axes, spans);
  const place = (span: Span): CSSProperties => {
    const r = trackExtent(rowTracks, span.rowIdx, span.rowSpan);
    const c = trackExtent(colTracks, span.colIdx, span.colSpan);
    return {
      gridRow: `${r.start + 1} / span ${r.count}`,
      gridColumn: `${c.start + 1} / span ${c.count}`,
    };
  };
  const rowTemplate = rowTracks.map(() => "44px").join(" ");
  const colTemplate = `repeat(${colTracks.length}, minmax(44px, 1fr))`;
  const first = (tracks: typeof rowTracks, unit: number) =>
    tracks.findIndex((t) => t.unit === unit) + 1;
  const count = (tracks: typeof rowTracks, unit: number) =>
    tracks.filter((t) => t.unit === unit).length;
  return (
    <div className={cx("flex w-full min-w-0 flex-col gap-2", className)}>
      {/* biome-ignore lint/a11y/useSemanticElements: a group of cell buttons */}
      <div role="group" aria-label={`${box.name} bins, back at the top`}>
        <div className="flex w-full overflow-x-auto overscroll-x-contain rounded-md border border-wall bg-bg">
          <div className="sticky left-0 z-[2] flex w-6 flex-none flex-col border-wall border-r bg-bg">
            <div className="h-6" aria-hidden="true" />
            <div
              className="grid gap-[2px] p-[2px]"
              style={{ gridTemplateRows: rowTemplate }}
              aria-hidden="true"
            >
              {axes.rows.map((_, unit) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional
                  key={unit}
                  className="type-code flex items-center justify-center text-muted"
                  style={{
                    gridRow: `${first(rowTracks, unit)} / span ${count(rowTracks, unit)}`,
                  }}
                >
                  {unit + 1}
                </span>
              ))}
            </div>
          </div>
          <div
            className="flex flex-1 flex-col pr-2 pb-2 pl-2"
            style={{ minWidth: `${colTracks.length * 46 + 2 + 16}px` }}
          >
            <div
              aria-hidden="true"
              className="grid h-6 gap-[2px] px-[2px]"
              style={{ gridTemplateColumns: colTemplate }}
            >
              {axes.cols.map((_, unit) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                  key={unit}
                  className="type-code flex items-center justify-center text-muted"
                  style={{
                    gridColumn: `${first(colTracks, unit)} / span ${count(colTracks, unit)}`,
                  }}
                >
                  {columnLetters(unit)}
                </span>
              ))}
            </div>
            <div
              className="grid flex-1 gap-[2px] bg-wall p-[2px]"
              style={{
                gridTemplateColumns: colTemplate,
                gridTemplateRows: rowTemplate,
              }}
            >
              {free.map((area) => (
                <span
                  key={`free-${area.rowIdx}-${area.colIdx}`}
                  role="img"
                  aria-label={freeCellName(area)}
                  className="box-border bg-bg p-1"
                  style={place(area)}
                >
                  <span
                    aria-hidden="true"
                    className="block size-full border border-muted border-dashed"
                  />
                </span>
              ))}
              {box.cells.map((cell) => (
                <CheckCell
                  key={cell.id}
                  cell={cell}
                  lines={lines}
                  currentId={currentId}
                  onSelect={onSelect}
                  style={place(cell)}
                  bin
                />
              ))}
            </div>
          </div>
        </div>
        <p className="type-caps-label m-0 mt-2 text-center text-muted">Front</p>
      </div>
      <CheckMapKey free />
    </div>
  );
}

/** The key under the map: one swatch per state, drawn the way the cells are. */
export function CheckMapKey({
  className,
  free = false,
}: {
  className?: string;
  /** A drawer's map: add "Free unit", a dashed square. */
  free?: boolean;
}) {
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
      {free && (
        <li className="flex items-center gap-2">
          <span className={cx(swatch, "bg-bg")} aria-hidden="true">
            <span className="block size-4 border border-muted border-dashed" />
          </span>
          Free unit
        </li>
      )}
    </ul>
  );
}
