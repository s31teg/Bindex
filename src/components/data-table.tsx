import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { Chip, Icon, Qty, StockGlyph } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import { type StockState, stockState } from "@/lib/stock-state";

export type SortDirection = "ascending" | "descending" | "none";

export type DataTableColumn = {
  key: string;
  header: string;
  /** The header is said to a screen reader and not drawn (a column of pictures). */
  hideHeader?: boolean;
  /** A CSS width, for example "112px". The column without one takes the rest. */
  width?: string;
  align?: "left" | "right";
  /**
   * How the column behaves in a `condense` table when its container is
   * narrower than `condenseBelow`: `hidden` drops it, `width` replaces
   * `width`. Ignored by a table that does not condense.
   */
  narrow?: { width?: string; hidden?: boolean };
  /**
   * Makes the header a sort control: a link when `href` is given (sort in the
   * URL, works in a Server Component), a button when `onSort` is given (only
   * when the table is rendered from a Client Component).
   */
  sort?: { direction: SortDirection; href?: string; onSort?: () => void };
};

export type DataTableRow = {
  id: string;
  /** The selected row: accentQuiet tint, 8 px marker and aria-current="true". */
  selected?: boolean;
  /** Cell content by column key. Put the row's link in one cell (usually the name). */
  cells: Readonly<Record<string, ReactNode>>;
};

/** The width the free column (usually Name) never shrinks below. */
export const FREE_COLUMN_MIN_PX = 200;
/** The marker column that holds the selected-row square. */
const MARKER_COLUMN_PX = 24;
/** Width taken by a column that gives neither a px width nor is free. */
const UNKNOWN_WIDTH_PX = 120;

/**
 * The narrowest the table may be: the marker column, every fixed column and
 * a 200 px minimum for each column without a width. Below it the wrapper
 * scrolls sideways instead of squeezing the free column to nothing.
 */
export function tableMinWidth(
  columns: readonly DataTableColumn[],
  freeMin: number = FREE_COLUMN_MIN_PX,
  narrow = false,
): number {
  let total = MARKER_COLUMN_PX;
  for (const column of columns) {
    if (narrow && column.narrow?.hidden) continue;
    const width = (narrow && column.narrow?.width) || column.width;
    if (!width) {
      total += freeMin;
      continue;
    }
    const px = /^(\d+(?:\.\d+)?)px$/.exec(width.trim());
    total += px ? Number(px[1]) : UNKNOWN_WIDTH_PX;
  }
  return total;
}

export type DataTableProps = {
  columns: readonly DataTableColumn[];
  rows: readonly DataTableRow[];
  /** Accessible name of the table. */
  caption: string;
  /**
   * "dense" fits more columns in less room (the table beside a docked detail
   * panel): 8 px cell padding.
   */
  density?: "regular" | "dense";
  /**
   * Lets the table give way to its own width: when the wrapper (not the
   * viewport) is narrower than `condenseBelow`, columns with `narrow` drop
   * or shrink and StatusCell `compact` shows the short chip. For the table
   * beside the docked detail panel; other tables keep every column.
   */
  condense?: boolean;
  /**
   * With `condense`: the container width, one of CONDENSE_STEPS, under which
   * the `narrow` set is shown. Default CONDENSE_BELOW_PX. Pass the same step
   * to a StatusCell `compact` in the rows (`condenseBelow`).
   */
  condenseBelow?: number;
  className?: string;
};

/**
 * The narrowest the free column gets in a dense table: the name still shows
 * about 20 characters before it truncates.
 */
export const DENSE_FREE_COLUMN_MIN_PX = 200;

/**
 * The container widths, in px, under which a `condense` table drops its
 * `narrow` columns: the table picks the smallest one its rows need (see
 * `condenseBelow`). It is a short fixed list because a container query's
 * condition cannot hold a computed width, and because Tailwind only generates
 * the classes it finds written whole in the source: every step spells its
 * classes out below, and a test keeps the list and the classes in step.
 */
export const CONDENSE_STEPS = [
  860, 920, 980, 1040, 1100, 1160, 1220, 1280,
] as const;
export type CondenseStep = (typeof CONDENSE_STEPS)[number];

/** The width a table condenses under when it is not told otherwise. */
export const CONDENSE_BELOW_PX: CondenseStep = 860;

/**
 * The step a table needing `needPx` for its full set condenses under: the
 * smallest step that is at least that wide, or the widest step when the need
 * is beyond them all.
 */
export function condenseStepFor(needPx: number): CondenseStep {
  return (
    CONDENSE_STEPS.find((step) => step >= needPx) ??
    (CONDENSE_STEPS.at(-1) as CondenseStep)
  );
}

type CondenseClasses = {
  hide: string;
  show: string;
  tableMin: string;
  colWidth: string;
};

const CONDENSE_CLASSES: Record<CondenseStep, CondenseClasses> = {
  860: {
    hide: "@max-[860px]:hidden",
    show: "hidden @max-[860px]:inline",
    tableMin: "min-w-(--table-min) @max-[860px]:min-w-(--table-min-narrow)",
    colWidth: "w-(--col-w) @max-[860px]:w-(--col-narrow-w)",
  },
  920: {
    hide: "@max-[920px]:hidden",
    show: "hidden @max-[920px]:inline",
    tableMin: "min-w-(--table-min) @max-[920px]:min-w-(--table-min-narrow)",
    colWidth: "w-(--col-w) @max-[920px]:w-(--col-narrow-w)",
  },
  980: {
    hide: "@max-[980px]:hidden",
    show: "hidden @max-[980px]:inline",
    tableMin: "min-w-(--table-min) @max-[980px]:min-w-(--table-min-narrow)",
    colWidth: "w-(--col-w) @max-[980px]:w-(--col-narrow-w)",
  },
  1040: {
    hide: "@max-[1040px]:hidden",
    show: "hidden @max-[1040px]:inline",
    tableMin: "min-w-(--table-min) @max-[1040px]:min-w-(--table-min-narrow)",
    colWidth: "w-(--col-w) @max-[1040px]:w-(--col-narrow-w)",
  },
  1100: {
    hide: "@max-[1100px]:hidden",
    show: "hidden @max-[1100px]:inline",
    tableMin: "min-w-(--table-min) @max-[1100px]:min-w-(--table-min-narrow)",
    colWidth: "w-(--col-w) @max-[1100px]:w-(--col-narrow-w)",
  },
  1160: {
    hide: "@max-[1160px]:hidden",
    show: "hidden @max-[1160px]:inline",
    tableMin: "min-w-(--table-min) @max-[1160px]:min-w-(--table-min-narrow)",
    colWidth: "w-(--col-w) @max-[1160px]:w-(--col-narrow-w)",
  },
  1220: {
    hide: "@max-[1220px]:hidden",
    show: "hidden @max-[1220px]:inline",
    tableMin: "min-w-(--table-min) @max-[1220px]:min-w-(--table-min-narrow)",
    colWidth: "w-(--col-w) @max-[1220px]:w-(--col-narrow-w)",
  },
  1280: {
    hide: "@max-[1280px]:hidden",
    show: "hidden @max-[1280px]:inline",
    tableMin: "min-w-(--table-min) @max-[1280px]:min-w-(--table-min-narrow)",
    colWidth: "w-(--col-w) @max-[1280px]:w-(--col-narrow-w)",
  },
};

/** The classes of a condense step; a width that is not a step takes the default. */
function condenseClasses(below: number): CondenseClasses {
  return (
    CONDENSE_CLASSES[below as CondenseStep] ??
    CONDENSE_CLASSES[CONDENSE_BELOW_PX]
  );
}

function SortHeader({ column }: { column: DataTableColumn }) {
  const sort = column.sort;
  if (!sort) return <>{column.header}</>;
  const icon =
    sort.direction === "ascending"
      ? ArrowUp
      : sort.direction === "descending"
        ? ArrowDown
        : ChevronsUpDown;
  const classes =
    "type-caps-label -mx-3 inline-flex h-11 max-w-[calc(100%+1.5rem)] min-w-11 items-center gap-1 px-3 text-muted hover:bg-surface active:bg-surface";
  const body = (
    <>
      <span className="min-w-0 truncate">{column.header}</span>
      <Icon icon={icon} size={16} className="flex-none" />
    </>
  );
  return sort.href ? (
    <Pressable href={sort.href} className={classes}>
      {body}
    </Pressable>
  ) : (
    <button type="button" onClick={sort.onSort} className={classes}>
      {body}
    </button>
  );
}

/**
 * The desktop table: a 44 px header on surface2 with a wall underline (sort
 * controls are 44 px targets), 56 px rows with hairlines, a 24 px marker
 * column for the selected row. Names truncate, rows never wrap. The table
 * has a minimum width (see tableMinWidth), so a narrow container scrolls it
 * sideways rather than collapsing the free column. Use StockCell and
 * StatusCell for the Stock and Status columns.
 */
export function DataTable({
  columns,
  rows,
  caption,
  density = "regular",
  condense = false,
  condenseBelow = CONDENSE_BELOW_PX,
  className,
}: DataTableProps) {
  const classes = condenseClasses(condenseBelow);
  const dense = density === "dense";
  const padding = dense ? "px-2" : "px-3";
  const freeMin = dense ? DENSE_FREE_COLUMN_MIN_PX : FREE_COLUMN_MIN_PX;
  // A condensing table cannot say its minimum width or its column widths in
  // inline style: they change with the wrapper's width, so they are custom
  // properties that a container query swaps.
  const tableStyle: CSSProperties = condense
    ? ({
        "--table-min": `${tableMinWidth(columns, freeMin)}px`,
        "--table-min-narrow": `${tableMinWidth(columns, freeMin, true)}px`,
      } as CSSProperties)
    : { minWidth: `${tableMinWidth(columns, freeMin)}px` };
  const dropped = (c: DataTableColumn) =>
    condense && c.narrow?.hidden ? classes.hide : undefined;
  return (
    <div
      className={cx(
        "relative w-full overflow-x-auto rounded-lg border border-wall bg-surface text-ink",
        condense && "@container",
        className,
      )}
    >
      <table
        className={cx(
          "w-full table-fixed border-collapse",
          condense && classes.tableMin,
        )}
        style={tableStyle}
      >
        <caption className="sr-only">{caption}</caption>
        <colgroup>
          <col style={{ width: `${MARKER_COLUMN_PX}px` }} />
          {columns.map((c) => {
            if (condense && c.width) {
              return (
                <col
                  key={c.key}
                  className={cx(classes.colWidth, dropped(c))}
                  style={
                    {
                      "--col-w": c.width,
                      "--col-narrow-w": c.narrow?.width ?? c.width,
                    } as CSSProperties
                  }
                />
              );
            }
            return (
              <col
                key={c.key}
                className={dropped(c)}
                style={c.width ? { width: c.width } : undefined}
              />
            );
          })}
        </colgroup>
        <thead>
          <tr className="h-11 border-wall border-b bg-surface-2">
            <th scope="col" className="p-0">
              <span className="sr-only">Selected</span>
            </th>
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                aria-sort={c.sort ? c.sort.direction : undefined}
                className={cx(
                  "type-caps-label overflow-hidden truncate py-0 font-bold text-muted",
                  padding,
                  c.align === "right" ? "text-right" : "text-left",
                  dropped(c),
                )}
              >
                {c.hideHeader ? (
                  <span className="sr-only">{c.header}</span>
                ) : (
                  <SortHeader column={c} />
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              aria-current={row.selected ? "true" : undefined}
              className={cx(
                // relative: the row's link stretches over the whole row (see RowLink).
                "relative h-14 border-line border-t first:border-t-0 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2 has-[a:focus-visible]:outline-focus",
                row.selected ? "bg-accent-quiet" : "hover:bg-surface-2",
              )}
            >
              <td className="relative p-0">
                {row.selected && (
                  <span
                    aria-hidden="true"
                    data-row-marker=""
                    className="absolute top-1/2 left-2 size-2 -translate-y-1/2 bg-accent"
                  />
                )}
              </td>
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={cx(
                    "overflow-hidden py-0 align-middle",
                    padding,
                    c.align === "right" && "text-right",
                    dropped(c),
                  )}
                >
                  {row.cells[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export type StockCellProps = {
  quantity: number;
  min?: number | null;
  state?: StockState;
  /**
   * In a `condense` table: below `condenseBelow` show the short LOW or OUT
   * chip ("LOW · MIN 20" is the Minimum column's job by then).
   */
  compact?: boolean;
  /** With `compact`: the table's `condenseBelow`. */
  condenseBelow?: number;
};

/** The Stock column: the state glyph and the quantity in a 3ch right-aligned box. */
export function StockCell({ quantity, min, state }: StockCellProps) {
  return (
    <span className="flex items-center gap-2">
      <StockGlyph state={state ?? stockState(quantity, min)} size={20} />
      <Qty value={quantity} size="sm" minChars={3} />
    </span>
  );
}

/**
 * The Status column: the LOW · MIN n or OUT chip; empty when in stock. With
 * `compact`, a container query swaps LOW · MIN n for the short LOW when the
 * table is narrow.
 */
export function StatusCell({
  quantity,
  min,
  state,
  compact = false,
  condenseBelow = CONDENSE_BELOW_PX,
}: StockCellProps) {
  const current = state ?? stockState(quantity, min);
  if (current === "out") return <Chip kind="out" />;
  if (current !== "low") return null;
  if (!compact) return <Chip kind="low" min={min ?? undefined} />;
  const classes = condenseClasses(condenseBelow);
  return (
    <>
      <span className={classes.hide}>
        <Chip kind="low" min={min ?? undefined} />
      </span>
      <span className={classes.show}>
        <Chip kind="low" />
      </span>
    </>
  );
}

/**
 * A name that is the row's link and fills the row height. The link stretches
 * over the whole row (a pseudo-element covers the `tr`), so a click on the
 * quantity, place or code selects the row too, and the row keeps one tab stop.
 */
export function RowLink({
  href,
  replace,
  children,
}: {
  href: string;
  /** The row replaces the current entry (the panel is already open) instead of adding one. */
  replace?: boolean;
  children: ReactNode;
}) {
  return (
    <Pressable
      href={href}
      replace={replace}
      className="type-body-strong flex h-14 items-center truncate text-ink no-underline after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:outline-none"
    >
      <span className="truncate">{children}</span>
    </Pressable>
  );
}
