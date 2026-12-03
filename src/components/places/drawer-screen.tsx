"use client";

import { LayoutGrid, Package, Printer, Wrench } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  type CSSProperties,
  type ReactNode,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { putInBin, undoPutInBin } from "@/app/(app)/places/bin-actions";
import { binMapWidth, CompartmentMap } from "@/components/compartment-map";
import { CompartmentMapKey } from "@/components/compartment-map-key";
import {
  PlaceHitRow,
  type PlaceHitRowProps,
} from "@/components/inventory/place-hit-row";
import {
  anyPartPicture,
  hasPartPicture,
  PartPicture,
  PictureRoom,
} from "@/components/part-picture";
import { RowMarker } from "@/components/row-list";
import {
  Button,
  Card,
  Chip,
  Icon,
  Qty,
  StockGlyph,
  useToast,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import {
  binMapAxes,
  binPlace,
  binSizeAndHeight,
  freeCells,
  isWholeBin,
} from "@/lib/bin-grid";
import type { LocationKind } from "@/lib/domain";
import { looseSummary } from "@/lib/loose";
import type { PlaceOption } from "@/lib/place-options";
import { isDefaultMinimum } from "@/lib/stock-state";
import { usePlaceEditing } from "./add-here";
import type { ArchivedPlace } from "./add-here-model";
import { addHereBlock } from "./add-here-model";
import { useAddressChoice } from "./address-choice";
import {
  type BinData,
  type BinGridData,
  binFacts,
  binPlaceLine,
  freeUnitsPhrase,
  placedSpans,
  toBinMap,
} from "./bin-model";
import { CheckAction } from "./check-action";
import { BinLabelSheet } from "./item-label-sheet";
import { ItemLine } from "./item-line";
import { LooseContentsCard } from "./loose-contents-card";
import { hasLoose, type LooseCardData, type VisionState } from "./loose-model";
import { looseEyebrowOf } from "./loose-words";
import {
  type CompartmentItem,
  itemsPhrase,
  keepTogether,
  placeHref,
  tileCode,
} from "./model";
import {
  PLACE_ACTIONS,
  PlaceActions,
  PlaceEditButton,
  ROW_BUTTON_CLASS,
  RowLabel,
} from "./place-actions";
import { type EditablePlace, PlaceEditPanel } from "./place-edit";
import { PrintLabelSheet } from "./print-label-sheet";
import { useRunner } from "./use-runner";

export type DrawerScreenProps = {
  drawer: EditablePlace & { code: string | null; kind: LocationKind };
  grid: BinGridData;
  /** Items kept in the drawer itself, outside any bin. */
  kept: CompartmentItem[];
  /** The `?bin=` value from the address: a bin's code, name or id. */
  initialBin: string | null;
  moveOptions: readonly PlaceOption[];
  /** /check/start?place=<code>; null on an archived page, which carries no such address. */
  checkHref: string | null;
  /**
   * The archived place this page answers to, when the drawer is archived or
   * inside an archived place: Check then says so and changes nothing
   * (design-spec amendment 50).
   */
  archived?: ArchivedPlace | null;
  /** The drawer's own label block, rendered by the page under its own Suspense; shown in a sheet. */
  labelSlot: ReactNode;
  /** "Inside Drawer 2": the other places in this one, rendered by the page. */
  insideSlot?: ReactNode;
  /**
   * Loose contents (design-spec amendment 42): the drawer's own card and the
   * part of each bin's card, by the bin's id. Left out, the page is drawn
   * without them.
   */
  looseContents?: {
    vision: VisionState;
    drawer: LooseCardData;
    bins: Record<string, LooseCardData>;
    /** The Inventory search that led here: matching lines are marked. */
    find?: string;
  };
};

/** A link-style action in a card (amendment 20): Index Blue, underlined, 44 px tall. */
const LINK_ACTION =
  "type-button inline-flex min-h-11 items-center self-start text-accent underline underline-offset-4";

/** The picture before an item's name in the list under the map: 40 px square. */
const LIST_PICTURE = { width: 40, height: 40 } as const;

/** A bin by its code, name or id. */
function findBin(
  bins: readonly BinData[],
  value: string | null | undefined,
): BinData | undefined {
  const wanted = value?.trim();
  if (!wanted) return undefined;
  const upper = wanted.toUpperCase();
  return (
    bins.find((b) => b.id === wanted) ??
    bins.find((b) => b.code?.toUpperCase() === upper) ??
    bins.find((b) => b.name.toUpperCase() === upper)
  );
}

/** "3 tools · 12 bins · 27 free units": what the drawer holds, its bins and its free space. */
export function drawerSummary(
  items: readonly Pick<CompartmentItem, "itemId" | "state" | "kind">[],
  binCount: number,
  freeCellCount: number,
): string {
  const distinct = (state?: CompartmentItem["state"]) =>
    new Set(
      items
        .filter((r) => state === undefined || r.state === state)
        .map((r) => r.itemId),
    ).size;
  const kinds = new Set(items.map((i) => i.kind));
  const noun =
    kinds.size === 1 ? (kinds.has("tool") ? "tool" : "part") : "item";
  const parts: string[] = [];
  if (items.length === 0) parts.push("No items");
  else {
    parts.push(itemsPhrase(distinct(), noun));
    if (distinct("low") > 0) parts.push(`${distinct("low")} low`);
    if (distinct("out") > 0) parts.push(`${distinct("out")} out`);
  }
  parts.push(`${binCount} bin${binCount === 1 ? "" : "s"}`);
  parts.push(freeUnitsPhrase(freeCellCount));
  return parts.join(" · ");
}

/**
 * The tools and parts of the bins, one row per item, with its place line
 * ("Bin 1 · A1-A5"). A row chooses its bin, as a cell does.
 */
function InTheBins({
  bins,
  selectedId,
  onSelect,
}: {
  bins: readonly BinData[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const headingId = useId();
  const filled = bins.filter((b) => b.items.length > 0);
  if (filled.length === 0) return null;
  const alignPictures = anyPartPicture(filled.flatMap((b) => b.items));
  return (
    <section className="flex flex-col gap-2" aria-labelledby={headingId}>
      <h2 id={headingId} className="type-caps-label m-0 text-muted">
        In the bins
      </h2>
      <ul className="m-0 flex list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-wall bg-surface p-0">
        {filled.flatMap((b) =>
          b.items.map((item) => {
            const current = b.id === selectedId;
            return (
              <li key={`${b.id}-${item.itemId}`} className="m-0 flex">
                <button
                  type="button"
                  aria-pressed={current}
                  onClick={() => onSelect(b.id)}
                  className={cx(
                    "relative box-border flex min-h-18 min-w-0 flex-1 items-center gap-3 border-0 px-4 py-3 text-left text-ink focus-visible:outline-offset-[-2px] active:bg-surface-2",
                    current ? "bg-accent-quiet" : "bg-surface",
                  )}
                >
                  {current && <RowMarker />}
                  <PartPicture
                    name={item.name}
                    spec={item.spec}
                    material={item.material}
                    kind={item.kind}
                    pictureChoice={item.pictureChoice}
                    slot={LIST_PICTURE}
                    className="max-[359px]:hidden"
                    fallback={
                      alignPictures && (
                        <PictureRoom className="max-[359px]:hidden" />
                      )
                    }
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span
                      className={cx(
                        "type-body-strong",
                        hasPartPicture(item) || alignPictures
                          ? "line-clamp-2 [overflow-wrap:anywhere]"
                          : "truncate",
                      )}
                    >
                      {item.name}
                    </span>
                    {item.spec && (
                      <span className="type-spec truncate text-muted">
                        {item.spec}
                      </span>
                    )}
                    <span className="type-small truncate text-muted">
                      {binPlaceLine(b)}
                    </span>
                  </span>
                  <span className="flex flex-none flex-col items-end gap-1">
                    <span className="flex items-center gap-2">
                      <StockGlyph state={item.state} size={20} />
                      <Qty value={item.qty} minChars={3} />
                    </span>
                    {item.state === "low" && (
                      <Chip
                        kind="low"
                        min={item.minQtyInForce ?? undefined}
                        byDefault={isDefaultMinimum(item)}
                      />
                    )}
                    {item.state === "out" && <Chip kind="out" />}
                  </span>
                </button>
              </li>
            );
          }),
        )}
      </ul>
    </section>
  );
}

/**
 * The row of a bin in "Loose in the bins": its photo or code tile, its name and
 * where it sits ("Bin 4 · D1-E2"; a bin off the grid has its name only), then
 * what its list says ("Power bank, USB sticks, SD cards and 2 more") or "Photo,
 * no list yet". Null for a bin with neither a photo nor a line.
 */
export function looseBinRow(
  bin: Pick<BinData, "id" | "code" | "name" | "place">,
  contents: Pick<LooseCardData, "photo" | "lines">,
): PlaceHitRowProps | null {
  if (contents.photo === null && contents.lines.length === 0) return null;
  const summary =
    contents.lines.length > 0
      ? looseSummary(contents.lines, 3)
      : "Photo, no list yet";
  // The names may be cut at a phone's width; "and 2 more" is a tail of its own and always shows.
  const hidden = Math.max(contents.lines.length - 3, 0);
  return {
    href: `${placeHref(bin)}#loose`,
    photo: contents.photo ? { thumbUrl: contents.photo.thumbUrl } : null,
    tile: tileCode("box", bin.name),
    title: bin.place ? `${bin.name} \u00b7 ${bin.place}` : bin.name,
    detail: hidden > 0 ? contents.lines.slice(0, 3).join(", ") : summary,
    ...(hidden > 0 ? { more: `and ${hidden} more`, moreJoin: " " } : {}),
    label: `${bin.name}: ${summary}`,
    detailWeight: "regular",
  };
}

/**
 * "Loose in the bins": every bin of the drawer that has a photo or a list, as a
 * place row (design-spec 7.34) that opens the bin's page at its card. Nothing
 * is drawn when no bin has loose contents.
 */
function LooseInTheBins({
  bins,
  contents,
}: {
  bins: readonly BinData[];
  contents: Record<string, LooseCardData>;
}) {
  const headingId = useId();
  const rows = bins.flatMap((bin) => {
    const own = contents[bin.id];
    const row = own ? looseBinRow(bin, own) : null;
    return row ? [row] : [];
  });
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-labelledby={headingId}>
      <h2 id={headingId} className="type-caps-label m-0 text-muted">
        Loose in the bins
      </h2>
      <ul className="m-0 flex list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-wall bg-surface p-0">
        {rows.map((row) => (
          <PlaceHitRow key={row.href} {...row} />
        ))}
      </ul>
    </section>
  );
}

/**
 * A drawer, shelf or other place with a Gridfinity grid (design/screens.md M20,
 * frames B3, B8, C1): the map of its bins with free units dashed and "Front"
 * under it, the bin chosen, what is kept in the drawer itself with "Put in a
 * bin", the bins off the grid, and the row of three (Print, Check, Edit). What
 * the place can take is the page's "Add here" sheet. "Put in a bin" scrolls
 * the map into view and asks for a tap on the bin: one ledger move, with Undo.
 */
export function DrawerScreen({
  drawer,
  grid,
  kept,
  initialBin,
  moveOptions,
  checkHref,
  archived = null,
  labelSlot,
  insideSlot,
  looseContents,
}: DrawerScreenProps) {
  const pathname = usePathname();
  const toast = useToast();
  const mapRef = useRef<HTMLDivElement>(null);
  const put = useRunner();
  const [editing, setEditing] = usePlaceEditing();
  const [selectedId, setSelectedId] = useState<string | null>(
    () => findBin(grid.bins, initialBin)?.id ?? null,
  );
  /** "Put in a bin": the item whose bin is being chosen. */
  const [putting, setPutting] = useState<CompartmentItem | null>(null);
  const [freeNote, setFreeNote] = useState<string | null>(null);

  // The bin chosen is the one the address names (see useAddressChoice), as the box's compartment is.
  useAddressChoice("bin", initialBin, (named) =>
    setSelectedId(findBin(grid.bins, named)?.id ?? null),
  );

  const placed = useMemo(() => placedSpans(grid.bins), [grid.bins]);
  const axes = useMemo(
    () => binMapAxes(grid.rows, grid.cols, placed),
    [grid.rows, grid.cols, placed],
  );
  const free = useMemo(
    () => freeCells(grid.rows, grid.cols, placed),
    [grid.rows, grid.cols, placed],
  );
  const mapCells = useMemo(() => toBinMap(grid.bins), [grid.bins]);
  const everyBin = useMemo(
    () => [...grid.bins, ...grid.offGrid],
    [grid.bins, grid.offGrid],
  );
  const allItems = useMemo(
    () => [...everyBin.flatMap((b) => b.items), ...kept],
    [everyBin, kept],
  );
  const selected = grid.bins.find((b) => b.id === selectedId) ?? null;
  const selectedAligned = anyPartPicture(selected?.items ?? []);
  const arrangeHref = `/places/${drawer.code ?? drawer.id}/bins`;

  /**
   * Chooses a bin (or none) and writes it into the address without a page
   * load, so the address always names the bin shown: a tap and "Put in a bin"
   * both go through here.
   */
  function choose(next: string | null) {
    setSelectedId(next);
    const bin = grid.bins.find((b) => b.id === next);
    window.history.replaceState(
      null,
      "",
      bin
        ? `${pathname}?bin=${encodeURIComponent(bin.code ?? bin.name)}`
        : pathname,
    );
  }

  function select(id: string) {
    if (putting) {
      const bin = grid.bins.find((b) => b.id === id);
      if (bin) putItemIn(putting, bin);
      return;
    }
    choose(id === selectedId ? null : id);
    setFreeNote(null);
  }

  function startPutting(item: CompartmentItem) {
    setPutting(item);
    setFreeNote(null);
    // Scroll the map into view: the strip above it says what to tap.
    mapRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  function putItemIn(item: CompartmentItem, bin: BinData) {
    put.run(
      () =>
        putInBin({
          itemId: item.itemId,
          fromLocationId: drawer.id,
          toLocationId: bin.id,
        }),
      (answer) => {
        setPutting(null);
        choose(bin.id);
        toast.show({
          message: `Put ${item.name} in ${bin.name}.`,
          action: {
            label: "Undo",
            onAction: () => {
              void undoPutInBin({
                itemId: item.itemId,
                fromLocationId: drawer.id,
                toLocationId: bin.id,
                movementId: answer.movementId,
              }).then((result) =>
                toast.show(
                  result.ok
                    ? { message: "Undone." }
                    : { kind: "error", message: result.error.message },
                ),
              );
            },
          },
        });
      },
    );
  }

  const selectedName = selected ? keepTogether(selected.name) : null;
  const selectedFacts = selected ? binFacts(selected) : null;
  const selectedLoose = selected
    ? (looseContents?.bins[selected.id] ?? null)
    : null;
  const drawerLoose = looseContents?.drawer ?? null;
  const drawerCard =
    looseContents && drawerLoose ? (
      <LooseContentsCard
        place={{ id: drawer.id, code: drawer.code, name: drawer.name }}
        contents={drawerLoose}
        vision={looseContents.vision}
        variant="page"
        eyebrow={looseEyebrowOf(drawer.name)}
        // Add here is the page's one primary: the card keeps every button secondary.
        quiet
        {...(looseContents.find ? { find: looseContents.find } : {})}
      />
    ) : null;

  return (
    <div
      className="flex flex-col gap-4 min-[90rem]:flex-row min-[90rem]:flex-wrap min-[90rem]:items-start"
      style={
        { "--map-width": `${binMapWidth(grid.cols, axes)}px` } as CSSProperties
      }
    >
      <div
        className="flex min-w-0 flex-col gap-3 min-[90rem]:min-w-[min(100%,var(--map-width))] min-[90rem]:flex-[1_1_var(--map-width)]"
        ref={mapRef}
      >
        {putting && (
          <output
            data-put-strip=""
            className="type-small m-0 flex items-center justify-between gap-3 rounded-md bg-inverse px-3 py-3 text-on-inverse"
          >
            <span className="min-w-0">Tap the bin for {putting.name}.</span>
            <button
              type="button"
              onClick={() => setPutting(null)}
              className="type-button inline-flex min-h-11 flex-none items-center border-0 bg-transparent p-0 text-on-inverse underline underline-offset-4"
            >
              Cancel
            </button>
          </output>
        )}
        <CompartmentMap
          rows={grid.rows}
          cols={grid.cols}
          compartments={mapCells}
          axes={axes}
          selectedId={selectedId}
          onSelect={select}
          {...(putting
            ? {
                onFree: (span) =>
                  setFreeNote(
                    `${binPlace(span)} is ${isWholeBin(span) ? "a free unit" : "free"}. Tap a bin, or add one in Arrange bins.`,
                  ),
              }
            : {})}
          label={`${drawer.name} bins, back at the top`}
        />
        {freeNote && (
          <p className="type-small m-0 text-muted" aria-live="polite">
            {freeNote}
          </p>
        )}
        <CompartmentMapKey free />
        <Button href={arrangeHref} icon={LayoutGrid} block>
          {grid.bins.length === 0 ? "Add bins" : "Arrange bins"}
        </Button>
        <InTheBins bins={grid.bins} selectedId={selectedId} onSelect={select} />
        {looseContents && (
          <LooseInTheBins bins={everyBin} contents={looseContents.bins} />
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-4 min-[90rem]:max-w-96 min-[90rem]:flex-[100_1_16rem]">
        {grid.bins.length > 0 && selected && (
          <Card eyebrow="Bin" headingLevel={2}>
            <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="type-h3">{selectedName}</span>
              <span className="type-code text-muted">{selectedFacts}</span>
            </p>
            {selected.items.length === 0 ? (
              // "Empty." only when the bin holds no loose contents either.
              selectedLoose && hasLoose(selectedLoose) ? null : (
                <p className="type-body m-0 text-muted">Empty.</p>
              )
            ) : (
              <div className="flex flex-col gap-4 divide-y divide-line [&>*:not(:first-child)]:pt-4">
                {selected.items.map((item) => (
                  <ItemLine
                    key={item.itemId}
                    item={item}
                    alignPictures={selectedAligned}
                    locationId={selected.id}
                    placeName={`${drawer.name} / ${selected.name}`}
                  />
                ))}
              </div>
            )}
            {selectedLoose && looseContents && (
              <LooseContentsCard
                place={{
                  id: selected.id,
                  code: selected.code,
                  name: selected.name,
                }}
                contents={selectedLoose}
                vision={looseContents.vision}
                variant="bin-card"
              />
            )}
            <BinLabelSheet
              binId={selected.id}
              binName={selected.name}
              from={`${pathname}?bin=${encodeURIComponent(selected.code ?? selected.id)}`}
            />
            <Link href={placeHref(selected) as Route} className={LINK_ACTION}>
              Open {selected.name}
            </Link>
          </Card>
        )}

        {drawerLoose && hasLoose(drawerLoose) && drawerCard}

        {kept.length > 0 && (
          <section className="flex flex-col gap-2" aria-labelledby="kept-in">
            <h2 id="kept-in" className="type-caps-label m-0 text-muted">
              Kept in {drawer.name} itself
            </h2>
            <ul className="m-0 flex list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-wall bg-surface p-0">
              {kept.map((item) => (
                <li
                  key={item.itemId}
                  className="m-0 flex min-h-18 items-center gap-3 px-4 py-3"
                >
                  <PartPicture
                    name={item.name}
                    spec={item.spec}
                    material={item.material}
                    kind={item.kind}
                    pictureChoice={item.pictureChoice}
                    slot={LIST_PICTURE}
                    fallback={
                      <span className="box-border flex size-11 flex-none items-center justify-center rounded-md border border-wall text-ink">
                        <Icon
                          icon={item.kind === "tool" ? Wrench : Package}
                          size={20}
                        />
                      </span>
                    }
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="type-body-strong truncate">
                      {item.name}
                    </span>
                    <span className="type-small truncate text-muted">
                      {item.spec ?? drawer.name}
                    </span>
                  </span>
                  <Button
                    aria-label={`Put ${item.name} in a bin`}
                    aria-pressed={putting?.itemId === item.itemId}
                    disabled={grid.bins.length === 0}
                    onClick={() => startPutting(item)}
                  >
                    Put in a bin
                  </Button>
                </li>
              ))}
            </ul>
            {grid.bins.length === 0 && (
              <p className="type-small m-0 text-muted">
                Add bins first, then put them in.
              </p>
            )}
          </section>
        )}

        {grid.offGrid.length > 0 && (
          <section className="flex flex-col gap-2" aria-labelledby="off-grid">
            <h2 id="off-grid" className="type-caps-label m-0 text-muted">
              Off the grid in {drawer.name}
            </h2>
            <ul className="m-0 flex list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-wall bg-surface p-0">
              {grid.offGrid.map((bin) => (
                <li key={bin.id} className="m-0 flex">
                  <Link
                    href={placeHref(bin) as Route}
                    className="box-border flex min-h-18 min-w-0 flex-1 items-center gap-3 px-4 py-3 text-ink no-underline active:bg-surface-2"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="type-body-strong truncate">
                        {bin.name}
                      </span>
                      <span className="type-code truncate text-muted">
                        {binSizeAndHeight(bin, bin.heightUnits)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <Link href={arrangeHref as Route} className={LINK_ACTION}>
              Arrange bins
            </Link>
          </section>
        )}

        {insideSlot}

        {drawerLoose && !hasLoose(drawerLoose) && drawerCard}

        <p className="type-body-strong m-0" aria-live="polite">
          {drawerSummary(allItems, everyBin.length, free.length)}
        </p>

        <PlaceActions>
          <PrintLabelSheet
            label={
              <RowLabel
                icon={Printer}
                short={PLACE_ACTIONS.print.short}
                long={PLACE_ACTIONS.print.label}
              />
            }
            name={PLACE_ACTIONS.print.label}
            title="Place label"
            className={ROW_BUTTON_CLASS}
          >
            {labelSlot}
          </PrintLabelSheet>
          <CheckAction href={checkHref} blocked={addHereBlock(archived)} />
          <PlaceEditButton
            open={editing}
            onToggle={() => setEditing(!editing)}
            noun="place"
            pressed
          />
        </PlaceActions>

        {editing && (
          <PlaceEditPanel place={drawer} moveOptions={moveOptions}>
            <Link href={arrangeHref as Route} className={LINK_ACTION}>
              Arrange bins, and the grid size
            </Link>
          </PlaceEditPanel>
        )}
      </div>
    </div>
  );
}
