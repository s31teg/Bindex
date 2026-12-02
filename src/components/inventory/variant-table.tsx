import { PartPicture } from "@/components/part-picture";
import { StockGlyph } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import { readPartMemo } from "@/lib/part-kind/read";
import {
  type Axis,
  cellLabel,
  placeLine,
  type TableMember,
  type VariantCell,
  type VariantTable as VariantTableData,
} from "@/lib/variant-table";

/** More data columns than this make the table scroll sideways inside its card on a phone (56 + 5 × 56 fits 358 px). */
export const COLUMNS_BEFORE_SCROLL = 5;

/** The picture in a column head, in CSS pixels. */
const HEAD_PICTURE_PX = 40;

/**
 * Every cell is at least 52 px tall (56 from 1024 px) and 56 px wide (88 px
 * from 1024 px): never under the 44 px of a target. The classes are shared by
 * the link, the dash and the dot so that a row is as tall as its tallest cell.
 */
export const CELL_SIZE = "min-h-13 min-w-14 lg:min-h-14 lg:min-w-22";

/** The dot of an empty crossing and of the legend line that explains it. */
const DOT = "\u00b7";

const capital = (text: string) =>
  text.length > 0 ? text[0]?.toUpperCase() + text.slice(1) : text;

/** The address of an item's page; Back returns to the list it came from, as the list's rows do. */
function itemHref(member: TableMember, from: string): string {
  const back =
    from && from !== "/inventory" ? `?from=${encodeURIComponent(from)}` : "";
  return `/i/${member.code ?? member.id}${back}`;
}

/** The colour word of a ferrule ("Grey"): it leads the place line, because colour never gives the size. */
function colourOf(member: TableMember): string | null {
  const reading = readPartMemo(member);
  return reading?.kind === "ferrule" && reading.colour
    ? capital(reading.colour)
    : null;
}

function RowHead({ axis }: { axis: Axis }) {
  return (
    <th
      scope="row"
      className="type-code sticky left-0 z-10 w-1 min-w-14 whitespace-nowrap border-r border-b border-line border-r-wall bg-surface px-2 text-right font-normal lg:min-w-22"
    >
      <span aria-hidden="true" className="block">
        {axis.label}
      </span>
      {axis.sub && (
        <span aria-hidden="true" className="block">
          {axis.sub}
        </span>
      )}
      <span className="sr-only">{axis.spoken}</span>
    </th>
  );
}

function PlaceLine({
  member,
  table,
}: {
  member: TableMember;
  table: VariantTableData;
}) {
  const where = placeLine(member, table);
  const colour = colourOf(member);
  const more = Math.max(0, member.placeCount - 1);
  return (
    <span className="type-small flex max-w-full items-baseline justify-center gap-1 text-muted">
      {colour && <span className="flex-none">{colour}</span>}
      {where.box && (
        <span className="max-w-20 min-w-0 truncate">{where.box}</span>
      )}
      <span className="flex-none">{where.step}</span>
      {more > 0 && <span className="flex-none">+{more}</span>}
    </span>
  );
}

function ItemLink({
  member,
  table,
  row,
  col,
  from,
}: {
  member: TableMember;
  table: VariantTableData;
  row: number;
  col: number;
  from: string;
}) {
  return (
    <Pressable
      href={itemHref(member, from)}
      aria-label={cellLabel(table, row, col, member)}
      className={cx(
        CELL_SIZE,
        "flex flex-col items-center justify-center px-1 py-1 no-underline active:bg-surface-2 lg:flex-row lg:gap-3",
      )}
    >
      <span className="inline-flex items-center gap-1">
        {member.state !== "ok" && <StockGlyph state={member.state} />}
        <span className="type-qty-sm">{member.quantity}</span>
      </span>
      <PlaceLine member={member} table={table} />
    </Pressable>
  );
}

function Cell({
  cell,
  table,
  row,
  col,
  from,
}: {
  cell: VariantCell;
  table: VariantTableData;
  row: number;
  col: number;
  from: string;
}) {
  return (
    <td className="border-b border-line p-0">
      {cell.type === "items" ? (
        cell.members.map((member) => (
          <ItemLink
            key={member.id}
            member={member}
            table={table}
            row={row}
            col={col}
            from={from}
          />
        ))
      ) : (
        // Not a link in this round: a dash says nothing anywhere reads as this
        // variant, a dot that one does but it is not in this view.
        <span
          role="img"
          aria-label={cell.spoken}
          className={cx(
            CELL_SIZE,
            "flex items-center justify-center text-muted",
            // The dot is the only sign that the item exists, so it is drawn
            // large and bold (type-dot); the dash stays the quiet one.
            cell.type === "none" ? "type-spec" : "type-dot",
          )}
        >
          {cell.type === "none" ? "–" : "·"}
        </span>
      )}
    </td>
  );
}

/**
 * A legend line. A leading dot is drawn as the dot of a cell is (type-dot), so
 * the key looks like the mark it explains. It is an inline block centred on the
 * line, so the 36 px glyph does not make the line taller than small text.
 */
function LegendLine({ line }: { line: string }) {
  if (!line.startsWith(DOT)) return line;
  return (
    <>
      <span className="type-dot inline-block align-middle">{DOT}</span>
      {line.slice(DOT.length)}
    </>
  );
}

/**
 * One table of variants: rows and columns are only those the members have. One
 * markup for every width. The card scrolls sideways inside itself when it is
 * wider than the column, with the row heads kept in view; the page never does.
 * Each item in a cell is its own link to its page, and an empty crossing is a
 * dash or a dot, both plain text.
 *
 * The title is the table's caption for a screen reader and is drawn above the
 * card, so it never scrolls away with a wide table. `legend` lines say what a
 * dash or a dot means (once per page, under the first table that has one).
 */
export function VariantTable({
  table,
  from,
  legend = [],
}: {
  table: VariantTableData;
  /** The Inventory address the table is on, so the item page's Back returns to it. */
  from: string;
  legend?: readonly string[];
}) {
  const scrolls = table.cols.length > COLUMNS_BEFORE_SCROLL;
  return (
    <div className="flex flex-col gap-2">
      <p aria-hidden="true" className="type-h3 m-0">
        {table.title}
      </p>
      <div className="relative overflow-x-auto overscroll-x-contain rounded-lg border border-wall bg-surface">
        <table className="w-full border-separate border-spacing-0 text-ink">
          <caption className="sr-only">{table.title}</caption>
          <thead>
            <tr>
              <td className="sticky left-0 z-10 w-1 border-r border-b border-line border-r-wall bg-surface" />
              {table.cols.map((col, c) => {
                const member = table.picture[c];
                return (
                  <th
                    key={col.key}
                    scope="col"
                    className="h-11 min-w-14 border-b border-line px-1 pt-2 pb-1 align-bottom font-normal text-ink lg:min-w-22"
                  >
                    <span className="flex flex-col items-center gap-1">
                      {member && (
                        <PartPicture
                          name={member.name}
                          spec={member.spec}
                          material={member.material}
                          kind={member.kind}
                          pictureChoice={member.pictureChoice}
                          slot={{
                            width: HEAD_PICTURE_PX,
                            height: HEAD_PICTURE_PX,
                          }}
                        />
                      )}
                      <span aria-hidden="true" className="type-small-strong">
                        {col.label}
                      </span>
                      <span className="sr-only">{col.spoken}</span>
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="[&>tr:last-child>*]:border-b-0">
            {table.rows.map((row, r) => (
              <tr key={row.key}>
                <RowHead axis={row} />
                {table.cols.map((col, c) => (
                  <Cell
                    key={col.key}
                    cell={table.cells[r]?.[c] as VariantCell}
                    table={table}
                    row={r}
                    col={c}
                    from={from}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {scrolls && (
        <p className="type-small m-0 text-muted lg:hidden">
          Swipe sideways for more columns.
        </p>
      )}
      {table.hint && <p className="type-small m-0 text-muted">{table.hint}</p>}
      {legend.map((line) => (
        <p key={line} className="type-small m-0 text-muted">
          <LegendLine line={line} />
        </p>
      ))}
    </div>
  );
}
