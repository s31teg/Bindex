import {
  type CondenseStep,
  condenseStepFor,
  DataTable,
  type DataTableColumn,
  type DataTableRow,
  DENSE_FREE_COLUMN_MIN_PX,
  RowLink,
  StockCell,
} from "@/components/data-table";
import { InventoryRow, ROW_PICTURE_PX } from "@/components/inventory-row";
import {
  anyPartPicture,
  hasPartPicture,
  PartPicture,
} from "@/components/part-picture";
import { RowList } from "@/components/row-list";
import { Chip, Qty } from "@/components/ui";
import type { ItemKind } from "@/lib/domain";
import { withFrom } from "@/lib/navigation/from";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import { isDefaultMinimum, type StockState } from "@/lib/stock-state";
import { shortPlace } from "./stock-model";

/** One row of the list: what the services give for an item, as plain data. */
export type InventoryEntry = {
  id: string;
  code: string | null;
  kind: ItemKind;
  name: string;
  spec: string | null;
  material: string | null;
  /** The owner's chosen picture, or null: Bindex decides (`itemDrawing`). */
  pictureChoice: PictureChoice | null;
  quantity: number;
  /** The item's own minimum. */
  minQty: number | null;
  /**
   * The minimum the state is judged on: `minQty`, or for a part with none the
   * default minimum. It is the default exactly when `minQty` is null and this
   * is not.
   */
  minQtyInForce: number | null;
  state: StockState;
  /** The whole path of the place that holds the most of it. */
  locationPath: string | null;
  /** How many places hold it. More than one adds "+1" to the main place. */
  placeCount?: number;
};

/** How many places besides the main one: "+1" is shown, never the total beside one place. */
export function morePlaces(entry: Pick<InventoryEntry, "placeCount">): number {
  return Math.max(0, (entry.placeCount ?? 1) - 1);
}

/** Whether this entry shows a picture: the owner's choice, else what Bindex decides. */
export function hasPicture(
  entry: Pick<
    InventoryEntry,
    "name" | "spec" | "material" | "kind" | "pictureChoice"
  >,
): boolean {
  return hasPartPicture(entry);
}

/** The phone's list: 80 px rows, each one link to the item's page. */
export function InventoryPhoneList({
  entries,
  selected,
  from,
  label = "Inventory",
}: {
  entries: readonly InventoryEntry[];
  selected?: string | null;
  /** The list's own address (with its search), so the item page's Back returns to it. */
  from?: string;
  /** The list's name for a screen reader: "Inventory", or "Also in Machine screws". */
  label?: string;
}) {
  // One picture in the list gives every part row the picture's room, so names line up.
  const alignPictures = anyPartPicture(entries);
  return (
    <RowList label={label}>
      {entries.map((entry) => (
        <InventoryRow
          key={entry.id}
          href={withFrom(`/i/${entry.code ?? entry.id}`, from, "/inventory")}
          kind={entry.kind}
          name={entry.name}
          spec={entry.spec}
          material={entry.material}
          pictureChoice={entry.pictureChoice}
          location={
            // A tool keeps its whole path: the row cuts the steps before the drawer, never the drawer.
            entry.kind === "tool"
              ? entry.locationPath
              : shortPlace(entry.locationPath, entry.kind)
          }
          morePlaces={morePlaces(entry)}
          quantity={entry.quantity}
          min={entry.minQtyInForce}
          minByDefault={isDefaultMinimum(entry)}
          state={entry.state}
          selected={selected !== null && selected === entry.code}
          alignPictures={alignPictures}
        />
      ))}
    </RowList>
  );
}

/**
 * The Place column takes the width its content needs, no more, so on a wide
 * table "Garage / Wall rack +1" shows whole while Name keeps the rest.
 *
 * The table gives up Material and Code (its condensed set) BEFORE it cuts a
 * place. The full set of seven columns shows only when the table is wide
 * enough for the fixed columns, Name at its 200 px minimum and the longest
 * place of the rows shown (`fullSetNeedPx`); a container query on the table's
 * own wrapper decides, and since its condition cannot be computed, the table
 * picks the smallest of a few fixed widths that is at least that need
 * (`inventoryCondenseStep`). A place is cut with an ellipsis only when even
 * the condensed set cannot hold it (Place then gets what leaves Name its
 * minimum); its "+n" never is.
 *
 * The table's width is not known when the page renders (it depends on the
 * window and on the docked panel), so the widths are CSS: `cqw` is a length in
 * the table wrapper's own width (the wrapper is the table's `@container`). The
 * content's width is an estimate from the text: the chip's face is monospace,
 * so a character is one fixed width.
 */
/** What one character of the chip's mono face takes, rounded up (about 7.2 px at 12 px). */
const PLACE_CHAR_PX = 7.3;
/** The chip's 8 px of padding each side, and the space before "+n". */
const PLACE_CHIP_PAD_PX = 16;
const PLACE_MORE_GAP_PX = 4;
/** The cell's own 8 px of padding each side (the dense table), and a little slack. */
const PLACE_CELL_PAD_PX = 16;
const PLACE_SLACK_PX = 4;
/** Never narrower than the header "Place" and a short "Drawer 2" need. */
const PLACE_FLOOR_PX = 88;

/**
 * What the sizing functions below read of a row: where it lives and, when the
 * name, spec and material are given, whether it has a picture (that adds the
 * picture column).
 */
type SizingEntry = Pick<
  InventoryEntry,
  "locationPath" | "kind" | "placeCount"
> &
  Partial<Pick<InventoryEntry, "name" | "spec" | "material" | "pictureChoice">>;

/** Whether any of these rows has a picture, so the table has the column for it. */
function picturesIn(entries: readonly SizingEntry[]): boolean {
  return entries.some(
    (entry) =>
      entry.name !== undefined &&
      hasPicture({
        name: entry.name,
        spec: entry.spec ?? null,
        material: entry.material ?? null,
        kind: entry.kind,
        pictureChoice: entry.pictureChoice ?? null,
      }),
  );
}

/** The width in px a place cell needs to show this entry's chip whole. */
export function placeNeedPx(
  entry: Pick<InventoryEntry, "locationPath" | "kind" | "placeCount">,
): number {
  const text = tablePlace(entry.locationPath, entry.kind);
  if (!text) return 0;
  const more = morePlaces(entry);
  const moreChars = more > 0 ? `+${more}`.length : 0;
  return Math.ceil(
    (text.length + moreChars) * PLACE_CHAR_PX +
      PLACE_CHIP_PAD_PX +
      (more > 0 ? PLACE_MORE_GAP_PX : 0) +
      PLACE_CELL_PAD_PX +
      PLACE_SLACK_PX,
  );
}

/**
 * The seven columns of the design. The table condenses by its own width (a
 * container query on its wrapper), with or without the detail panel beside it:
 * the full set of seven shows when the table is wide enough for it and for the
 * longest place shown (at least 704 px plus the place), and below that Material
 * and Code go (the panel shows both, and so does the item page) and Name still
 * keeps its 200 px. The table therefore never scrolls sideways from 1024 px
 * up: a 1024 px window leaves it about 720 px. The state is not a column of its
 * own: the Quantity cell holds the glyph, the number and, for a low or out
 * part, the short LOW or OUT chip.
 *
 * Name is the free column and Place is sized to its content (see above).
 */
const COLUMNS = {
  picture: {
    key: "picture",
    header: "Picture",
    hideHeader: true,
    // The 40 px picture and the dense table's 8 px of padding each side.
    width: `${ROW_PICTURE_PX + 16}px`,
  },
  name: { key: "name", header: "Name" },
  spec: { key: "spec", header: "Spec", width: "92px" },
  material: {
    key: "material",
    header: "Material",
    width: "128px",
    narrow: { hidden: true },
  },
  quantity: { key: "quantity", header: "Quantity", width: "132px" },
  min: { key: "min", header: "Minimum", width: "68px" },
  place: { key: "place", header: "Place" },
  code: {
    key: "code",
    header: "Code",
    width: "60px",
    narrow: { hidden: true },
  },
} satisfies Record<string, DataTableColumn>;

/** The marker column of the table, as DataTable lays it out. */
const MARKER_PX = 24;

/**
 * What the table keeps for everything but Place: the marker, the other fixed
 * columns of the set shown (`narrow` for the short one) and Name's minimum.
 */
function otherColumnsPx(narrow: boolean, pictures: boolean): number {
  let total = MARKER_PX + DENSE_FREE_COLUMN_MIN_PX;
  for (const column of Object.values(COLUMNS) as DataTableColumn[]) {
    if (column.key === "place") continue;
    if (column.key === "picture" && !pictures) continue;
    if (narrow && column.narrow?.hidden) continue;
    const width = (narrow && column.narrow?.width) || column.width;
    if (width) total += Number.parseInt(width, 10);
  }
  return total;
}

/** Place's CSS width: its content, at most what leaves Name its minimum. */
function placeWidth(
  needPx: number,
  narrow: boolean,
  pictures: boolean,
): string {
  return `min(${needPx}px, 100cqw - ${otherColumnsPx(narrow, pictures)}px)`;
}

/** What the longest place of these rows needs, never under the floor. */
function longestPlaceNeedPx(entries: readonly SizingEntry[]): number {
  return Math.max(PLACE_FLOOR_PX, ...entries.map(placeNeedPx));
}

/**
 * The table width the full set of seven columns needs: the marker, the fixed
 * columns, Name's minimum and the longest place of the rows.
 */
export function fullSetNeedPx(entries: readonly SizingEntry[]): number {
  return (
    otherColumnsPx(false, picturesIn(entries)) + longestPlaceNeedPx(entries)
  );
}

/** The width the table condenses under for these rows (one of the fixed steps). */
export function inventoryCondenseStep(
  entries: readonly SizingEntry[],
): CondenseStep {
  return condenseStepFor(fullSetNeedPx(entries));
}

/**
 * All seven columns, in the order of the design; the table drops two of them
 * when its own width is under what `inventoryCondenseStep` says. `entries` are
 * the rows to be shown: Place is as wide as the longest of them needs.
 */
export function inventoryColumns(
  entries: readonly SizingEntry[] = [],
): DataTableColumn[] {
  const c = COLUMNS;
  const need = longestPlaceNeedPx(entries);
  const pictures = picturesIn(entries);
  const place: DataTableColumn = {
    ...c.place,
    width: placeWidth(need, false, pictures),
    narrow: { width: placeWidth(need, true, pictures) },
  };
  return [
    ...(pictures ? [c.picture] : []),
    c.name,
    c.spec,
    c.material,
    c.quantity,
    c.min,
    place,
    c.code,
  ];
}

/**
 * A place in the table's one-line form: a part shows its box and compartment
 * ("Box 01 / B2"), a tool the drawer or shelf it sits in ("Drawer 2"). The
 * whole path stays in the chip's title.
 */
export function tablePlace(
  path: string | null | undefined,
  kind: ItemKind,
): string | null {
  if (!path) return null;
  const steps = path.split(" / ");
  return steps.slice(kind === "tool" ? -1 : -2).join(" / ");
}

/**
 * The Place cell's chip. The place may be cut with an ellipsis; the "+n" of an
 * item kept in several places is a sibling of the cut text, never inside it,
 * so it stays visible at every width. Nothing around it clips (no `truncate`
 * on the chip itself), and the chip never grows past its column.
 */
function PlaceChip({ entry }: { entry: InventoryEntry }) {
  const more = morePlaces(entry);
  const title =
    more > 0
      ? `${entry.locationPath} and ${more} more ${more === 1 ? "place" : "places"}`
      : (entry.locationPath ?? undefined);
  return (
    <Chip kind="location" className="max-w-full">
      <span title={title} className="min-w-0 truncate">
        {tablePlace(entry.locationPath, entry.kind)}
      </span>
      {more > 0 && (
        <span title={title} className="ml-1 flex-none">
          +{more}
        </span>
      )}
    </Chip>
  );
}

const dash = <span className="type-spec text-muted">–</span>;

/**
 * The desktop table, in the order of the design: name, spec, material,
 * quantity (with the state), minimum, place, code, with a narrow column of
 * pictures in front of Name when any row has one. The row is one link (its name, stretched
 * over the row) that opens the detail panel.
 */
export function InventoryTable({
  entries,
  selected,
  hrefFor,
  replace = false,
  caption = "Inventory",
}: {
  entries: readonly InventoryEntry[];
  selected?: string | null;
  /** The address that selects an entry (the list with `?item=<code>`). */
  hrefFor: (entry: InventoryEntry) => string;
  /** Choosing a row replaces the panel's entry (a panel is already open) instead of adding one. */
  replace?: boolean;
  /** The table's name: "Inventory", or "Also in Machine screws". */
  caption?: string;
}) {
  const condenseBelow = inventoryCondenseStep(entries);
  const rows: DataTableRow[] = entries.map((entry) => ({
    id: entry.id,
    selected: selected !== null && selected === entry.code,
    cells: {
      picture: (
        <PartPicture
          name={entry.name}
          spec={entry.spec}
          material={entry.material}
          kind={entry.kind}
          pictureChoice={entry.pictureChoice}
          slot={{ width: ROW_PICTURE_PX, height: ROW_PICTURE_PX }}
        />
      ),
      name: (
        <RowLink href={hrefFor(entry)} replace={replace}>
          {entry.name}
          {entry.spec && <span className="sr-only"> {entry.spec}</span>}
        </RowLink>
      ),
      spec: entry.spec ? (
        <span className="type-spec block truncate text-muted">
          {entry.spec}
        </span>
      ) : (
        dash
      ),
      material: entry.material ? (
        <span className="type-small block truncate">{entry.material}</span>
      ) : (
        dash
      ),
      quantity: (
        // The stock as one reading: glyph, number and, when low or out, the
        // short chip that says so in words (the minimum is the next column).
        <span className="flex items-center gap-2">
          <StockCell
            quantity={entry.quantity}
            min={entry.minQtyInForce}
            state={entry.state}
          />
          {entry.state === "low" && <Chip kind="low" />}
          {entry.state === "out" && <Chip kind="out" />}
        </span>
      ),
      min:
        entry.minQtyInForce === null ? (
          dash
        ) : isDefaultMinimum(entry) ? (
          // The default says so in words: the number over "default", two lines
          // (20 + 16 px) inside the 56 px row, never wider than the 68 px column.
          <span className="flex flex-col">
            <Qty value={entry.minQtyInForce} size="sm" />
            <span className="type-caption text-muted">default</span>
          </span>
        ) : (
          <Qty value={entry.minQtyInForce} size="sm" />
        ),
      place: entry.locationPath ? <PlaceChip entry={entry} /> : dash,
      code: entry.code ? (
        <span className="type-code text-muted">{entry.code}</span>
      ) : (
        dash
      ),
    },
  }));
  return (
    <DataTable
      caption={caption}
      columns={inventoryColumns(entries)}
      rows={rows}
      density="dense"
      condense
      condenseBelow={condenseBelow}
    />
  );
}
