import { ChevronRight } from "lucide-react";
import { Card, Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import { binMapAxes, mapTracks, trackExtent } from "@/lib/bin-grid";
import { columnLetters, type Span, spansOverlap } from "@/lib/grid";

/** The row link of a card: label, a chevron, 44 px or more tall, the whole row is the link. */
const ROW_LINK =
  "type-body-strong -mx-4 box-border flex min-h-14 items-center gap-3 border-line border-t px-4 text-ink no-underline active:bg-surface-2";

/**
 * "Where it sits": a small, non-interactive map of the drawer a bin is in, with
 * the bin in Index Blue in its real shape (halves included), the other bins in
 * the surface colour and free units dashed. Its cells are small because they
 * are not targets. The words under it say where: "Drawer 2 / A1-A5". A bin off
 * the grid says "Off the grid in Drawer 2." and links to Arrange bins.
 */
export function WhereItSits({
  gridName,
  gridHref,
  arrangeHref,
  rows,
  cols,
  others,
  bin,
  place,
}: {
  gridName: string;
  /** The drawer's page: "Open Drawer 2". */
  gridHref: string;
  /** The drawer's Arrange bins page. */
  arrangeHref: string;
  /** The drawer's grid in cells. */
  rows: number;
  cols: number;
  /** Every bin on the grid, this one included (cells). */
  others: readonly Span[];
  /** This bin's own rectangle (cells), or null while it is off the grid. */
  bin: Span | null;
  /** This bin's place in words ("A1-A5"), or null while it is off the grid. */
  place: string | null;
}) {
  const axes = binMapAxes(rows, cols, others);
  const rowTracks = mapTracks(axes.rows, rows);
  const colTracks = mapTracks(axes.cols, cols);
  const covered = (cell: Span) => others.some((o) => spansOverlap(o, cell));
  /** A span in the tracks the map draws. */
  const at = (span: Span) => {
    const r = trackExtent(rowTracks, span.rowIdx, span.rowSpan);
    const c = trackExtent(colTracks, span.colIdx, span.colSpan);
    return {
      gridRow: `${r.start + 1} / span ${r.count}`,
      gridColumn: `${c.start + 1} / span ${c.count}`,
    };
  };
  return (
    <Card eyebrow="Where it sits" headingLevel={2}>
      {bin ? (
        <>
          <div
            role="img"
            aria-label={`${gridName} with this bin in blue at ${place}`}
            // From 1024 px the map stops at square cells (16 px tracks and 2 px walls) instead of stretching to oblong ones.
            className="flex w-full min-w-0 flex-col gap-[2px] self-center rounded-md border border-wall bg-bg p-1 lg:max-w-(--where-max) lg:self-start"
            style={
              {
                "--where-max": `${colTracks.length * 18 + 38}px`,
              } as React.CSSProperties
            }
          >
            <div
              aria-hidden="true"
              className="grid gap-[2px] pl-4"
              style={{
                gridTemplateColumns: `repeat(${colTracks.length}, minmax(0, 1fr))`,
              }}
            >
              {axes.cols.map((_, unit) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                  key={unit}
                  className="type-code text-center text-[10px] text-muted"
                  style={{
                    gridColumn: `${colTracks.findIndex((t) => t.unit === unit) + 1} / span ${colTracks.filter((t) => t.unit === unit).length}`,
                  }}
                >
                  {columnLetters(unit)}
                </span>
              ))}
            </div>
            <div className="flex gap-[2px]">
              <div
                aria-hidden="true"
                className="grid w-3.5 flex-none gap-[2px]"
                style={{
                  gridTemplateRows: `repeat(${rowTracks.length}, 16px)`,
                }}
              >
                {axes.rows.map((_, unit) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional
                    key={unit}
                    className="type-code flex items-center justify-center text-[10px] text-muted"
                    style={{
                      gridRow: `${rowTracks.findIndex((t) => t.unit === unit) + 1} / span ${rowTracks.filter((t) => t.unit === unit).length}`,
                    }}
                  >
                    {unit + 1}
                  </span>
                ))}
              </div>
              <div
                aria-hidden="true"
                className="grid min-w-0 flex-1 gap-[2px] bg-wall p-[2px]"
                style={{
                  gridTemplateColumns: `repeat(${colTracks.length}, minmax(0, 1fr))`,
                  gridTemplateRows: `repeat(${rowTracks.length}, 16px)`,
                }}
              >
                {/* Every bin is one rectangle in its real shape; free units are drawn one track at a time. */}
                {others.map((span, index) => {
                  const mine =
                    span.rowIdx === bin.rowIdx &&
                    span.colIdx === bin.colIdx &&
                    span.rowSpan === bin.rowSpan &&
                    span.colSpan === bin.colSpan;
                  return (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: bins are positional here
                      key={`bin-${index}`}
                      data-where={mine ? "bin" : "other"}
                      className={cx(
                        "box-border",
                        mine ? "bg-accent" : "bg-surface",
                      )}
                      style={at(span)}
                    />
                  );
                })}
                {rowTracks.flatMap((rt) =>
                  colTracks.flatMap((ct) => {
                    const cell: Span = {
                      rowIdx: rt.fromCell,
                      colIdx: ct.fromCell,
                      rowSpan: rt.cells,
                      colSpan: ct.cells,
                    };
                    if (covered(cell)) return [];
                    return [
                      <span
                        key={`${rt.fromCell}-${ct.fromCell}`}
                        data-where="free"
                        className="box-border bg-bg p-[2px]"
                        style={at(cell)}
                      >
                        <span className="block size-full border border-muted border-dashed" />
                      </span>,
                    ];
                  }),
                )}
              </div>
            </div>
          </div>
          <p className="type-code m-0 font-bold text-ink">
            {gridName} / {place}
          </p>
        </>
      ) : (
        <p className="type-body m-0">Off the grid in {gridName}.</p>
      )}
      <Pressable
        href={bin ? gridHref : arrangeHref}
        className={cx(
          bin
            ? ROW_LINK
            : "type-button inline-flex min-h-11 items-center self-start text-accent underline underline-offset-4",
        )}
      >
        {bin ? (
          <>
            <span className="min-w-0 flex-1 truncate">Open {gridName}</span>
            <Icon icon={ChevronRight} size={20} className="text-muted" />
          </>
        ) : (
          `Arrange bins in ${gridName}`
        )}
      </Pressable>
    </Card>
  );
}
