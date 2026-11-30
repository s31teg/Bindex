import { columnLetters, GRID_LIMITS } from "@/lib/grid";

export type GridPreviewProps = {
  rows: number;
  cols: number;
};

/** Clamps a typed number into a valid grid size; NaN falls back to `fallback`. */
export function clampSize(
  value: number,
  min: number,
  max: number,
  fallback: number,
): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/**
 * A small picture of a new organiser box: the grid, with its column letters
 * and row numbers named in the caption, so the size can be judged before it is
 * made.
 */
export function GridPreview({ rows, cols }: GridPreviewProps) {
  const r = clampSize(rows, GRID_LIMITS.minRows, GRID_LIMITS.maxRows, 1);
  const c = clampSize(cols, GRID_LIMITS.minCols, GRID_LIMITS.maxCols, 1);
  const last = `${columnLetters(c - 1)}${r}`;
  return (
    <figure className="m-0 flex flex-col gap-2">
      <div
        role="img"
        aria-label={`${c} columns by ${r} rows, A1 to ${last}`}
        className="grid max-w-72 gap-[2px] border border-wall bg-wall p-[2px]"
        style={{ gridTemplateColumns: `repeat(${c}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: r * c }, (_, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
            key={i}
            className="aspect-square min-h-2 bg-surface"
          />
        ))}
      </div>
      <figcaption className="type-small text-muted">
        {c} {c === 1 ? "column" : "columns"} (A–{columnLetters(c - 1)}) × {r}{" "}
        {r === 1 ? "row" : "rows"} · {r * c}{" "}
        {r * c === 1 ? "compartment" : "compartments"}
      </figcaption>
    </figure>
  );
}

/**
 * A small picture of a new Gridfinity grid: every unit a dashed free square,
 * a half unit at the right (the last column) or the front (the last row) drawn
 * half as wide or tall, so the size can be judged before it is made. The
 * caption says the units, the letters and the free space.
 */
export function BinGridPreview({
  across,
  deep,
  caption,
}: {
  /** Units across (a half is 0.5). */
  across: number;
  /** Units front to back. */
  deep: number;
  caption: string;
}) {
  const sizes = (units: number) =>
    Array.from({ length: Math.ceil(units) }, (_, i) =>
      units - i < 1 ? "0.5fr" : "1fr",
    );
  const cols = sizes(across);
  const rows = sizes(deep);
  return (
    <figure className="m-0 flex flex-col items-center gap-2">
      <div
        role="img"
        aria-label={`${across} units across by ${deep} units front to back`}
        className="grid w-full max-w-72 gap-[2px] border border-wall bg-wall p-[2px]"
        style={{
          gridTemplateColumns: cols.join(" "),
          gridTemplateRows: rows.join(" "),
          aspectRatio: `${across} / ${deep}`,
        }}
      >
        {rows.flatMap((_, r) =>
          cols.map((__, c) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
            <span key={`${r}-${c}`} className="bg-bg p-[2px]">
              <span className="block size-full border border-muted border-dashed" />
            </span>
          )),
        )}
      </div>
      <figcaption className="type-small text-center text-muted">
        {caption}
      </figcaption>
    </figure>
  );
}
