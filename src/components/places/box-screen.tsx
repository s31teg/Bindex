"use client";

import { Info, Merge, Printer } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useId, useMemo, useRef, useState } from "react";
import { CompartmentMap } from "@/components/compartment-map";
import { CompartmentMapKey } from "@/components/compartment-map-key";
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
  EmptyState,
  Icon,
  Qty,
  StockGlyph,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import type { PlaceOption } from "@/lib/place-options";
import { isDefaultMinimum } from "@/lib/stock-state";
import { AddHereSheet, usePlaceEditing } from "./add-here";
import { type ArchivedPlace, addHerePage } from "./add-here-model";
import { useAddressChoice } from "./address-choice";
import { CheckAction } from "./check-action";
import { ItemLine } from "./item-line";
import { LooseContentsCard } from "./loose-contents-card";
import type { LooseCardData, VisionState } from "./loose-model";
import {
  type BoxCompartment,
  boxSummary,
  type CompartmentItem,
  findCompartment,
  isMerged,
  keepTogether,
  mergedFromText,
  toMapCompartments,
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
import { BlockedPutHere, PutHere } from "./put-here";

export type BoxScreenProps = {
  box: EditablePlace & {
    code: string | null;
    rows: number;
    cols: number;
  };
  compartments: BoxCompartment[];
  /** Items stocked on the box itself, outside any compartment. */
  loose: CompartmentItem[];
  /** The `?cell=` value from the address: a compartment's code, name or id. */
  initialCell: string | null;
  moveOptions: readonly PlaceOption[];
  /** /check/start?place=<code>; null on an archived page, which carries no such address. */
  checkHref: string | null;
  /** The label block, rendered by the page under its own Suspense; shown in a sheet. */
  labelSlot: ReactNode;
  /** Whether packaging photos are read on this server: what "Put something here" promises. */
  visionEnabled: boolean;
  /**
   * A scanned label of a cell a merge hid: the compartment that covers it now
   * and the sentence that says so, shown above the map, where it is in view on arrival, with that compartment chosen.
   */
  hiddenNotice?: { coverId: string; text: string } | null;
  /**
   * The archived place this page answers to, when the box is archived or inside
   * an archived place: Add here and Check then say so and change nothing
   * (design-spec amendment 50).
   */
  archived?: ArchivedPlace | null;
  /**
   * The box's own loose contents (design-spec amendment 42): its card sits
   * after "Kept in the box itself". Left out, the page is drawn without it.
   */
  looseContents?: {
    vision: VisionState;
    data: LooseCardData;
    /** The Inventory search that led here: matching lines are marked. */
    find?: string;
  };
};

/** A link-style action in a card (amendment 20): Index Blue, underlined, 44 px tall. */
const LINK_ACTION =
  "type-button inline-flex min-h-11 items-center self-start text-accent underline underline-offset-4";

/** The picture before an item's name in the list under the map: 40 px square. */
const LIST_PICTURE = { width: 40, height: 40 } as const;

function newItemHref(code: string | null, id: string): string {
  return `/inventory/new?place=${encodeURIComponent(code ?? id)}`;
}

/**
 * What each compartment holds, one row per item: the spec (or the name when
 * there is no spec), the quantity and its state in words. A row selects its
 * compartment, like a cell does.
 */
function ContentsList({
  compartments,
  selectedId,
  onSelect,
}: {
  compartments: readonly BoxCompartment[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const headingId = useId();
  const filled = compartments.filter((c) => c.items.length > 0);
  if (filled.length === 0) return null;
  // One picture in the list gives every row the picture's room, so the names line up.
  const alignPictures = anyPartPicture(filled.flatMap((c) => c.items));
  return (
    <section className="flex flex-col gap-2" aria-labelledby={headingId}>
      <h2 id={headingId} className="type-caps-label m-0 text-muted">
        In the compartments
      </h2>
      <ul className="m-0 flex list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-wall bg-surface p-0">
        {filled.flatMap((c) =>
          c.items.map((item) => {
            const current = c.id === selectedId;
            return (
              <li key={`${c.id}-${item.itemId}`} className="m-0 flex">
                <button
                  type="button"
                  aria-pressed={current}
                  onClick={() => onSelect(c.id)}
                  className={cx(
                    // The inventory row's layout, 72 px, with the compartment's code tile in front.
                    "relative box-border flex min-h-18 min-w-0 flex-1 items-center gap-3 border-0 px-4 py-3 text-left text-ink focus-visible:outline-offset-[-2px] active:bg-surface-2",
                    current ? "bg-accent-quiet" : "bg-surface",
                  )}
                >
                  {current && <RowMarker />}
                  <span className="type-caps-title box-border flex h-11 min-w-11 flex-none items-center justify-center whitespace-nowrap rounded-md border border-wall px-1 text-ink">
                    <span className="sr-only">Compartment </span>
                    {c.name}
                  </span>
                  <PartPicture
                    name={item.name}
                    spec={item.spec}
                    material={item.material}
                    kind={item.kind}
                    pictureChoice={item.pictureChoice}
                    slot={LIST_PICTURE}
                    // Under 360 px the name needs the room more.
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
                        // The picture, or its kept room, takes 52 px of the name's room: the name wraps to two lines before it is cut.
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
 * An organiser box: the compartment map, the selected compartment (from
 * `?cell=`, kept in the address as you tap), the summary line, the row of
 * three (Print, Check, Edit) and an edit mode for the box itself, with the
 * sheet "Add to <box>" that the page's Add here opens (Run of sizes, and
 * Something in the chosen compartment). Selecting a cell changes the address
 * without a page load, so a link to it still works.
 */
export function BoxScreen({
  box,
  compartments,
  loose,
  initialCell,
  moveOptions,
  checkHref,
  labelSlot,
  visionEnabled,
  hiddenNotice = null,
  archived = null,
  looseContents,
}: BoxScreenProps) {
  const pathname = usePathname();
  const [editing, setEditing] = usePlaceEditing();
  const mapColumn = useRef<HTMLDivElement>(null);
  const actionColumn = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    () => findCompartment(compartments, initialCell)?.id ?? null,
  );

  // The compartment chosen is the one the address names (see useAddressChoice): a tap writes it there, so
  // Back shows the one chosen last, and a scanned label or a link shows its own.
  useAddressChoice("cell", initialCell, (named) =>
    setSelectedId(findCompartment(compartments, named)?.id ?? null),
  );

  const mapCells = useMemo(
    () => toMapCompartments(compartments),
    [compartments],
  );
  const selected = compartments.find((c) => c.id === selectedId) ?? null;
  // In the card of a compartment, and in the one of the box itself, a picture in one row gives every row its room.
  const selectedAligned = anyPartPicture(selected?.items ?? []);
  const looseAligned = anyPartPicture(loose);
  const allItems = useMemo(
    () => [...compartments.flatMap((c) => c.items), ...loose],
    [compartments, loose],
  );

  function select(id: string) {
    const next = id === selectedId ? null : id;
    setSelectedId(next);
    const cell = compartments.find((c) => c.id === next);
    const url = cell
      ? `${pathname}?cell=${encodeURIComponent(cell.code ?? cell.name)}`
      : pathname;
    window.history.replaceState(null, "", url);
  }

  const selectedName = selected ? keepTogether(selected.name) : null;
  const gridHref = `/places/${box.code ?? box.id}/grid`;
  const gridHrefFor = (c: BoxCompartment) =>
    `${gridHref}?cell=${encodeURIComponent(c.code ?? c.name)}`;
  const add = addHerePage({
    keys: ["add-run", "put-here"],
    code: box.code ?? box.id,
    compartment: selected ? { name: selectedName ?? selected.name } : null,
    compartments: compartments.length,
    archived,
  });

  // A row that cannot act yet sends the person to where they can: the map's one tab stop, or the row's Edit.
  function showBlockedTarget(target: "map" | "edit") {
    if (target === "map") {
      const stop = mapColumn.current?.querySelector<HTMLElement>(
        '[data-cell-id][tabindex="0"]',
      );
      stop?.scrollIntoView({ block: "center" });
      stop?.focus({ preventScroll: true });
      return;
    }
    actionColumn.current
      ?.querySelector<HTMLElement>("[data-place-edit]")
      ?.focus();
  }

  return (
    <div className="flex flex-col gap-4 min-[90rem]:grid min-[90rem]:grid-cols-[minmax(0,1fr)_24rem] min-[90rem]:items-start">
      <div ref={mapColumn} className="flex min-w-0 flex-col gap-3">
        {hiddenNotice && selected?.id === hiddenNotice.coverId && (
          <output
            data-hidden-notice=""
            className="type-small m-0 flex items-start gap-2 text-ink"
          >
            <Icon icon={Info} size={20} className="flex-none" />
            <span className="min-w-0">{hiddenNotice.text}</span>
          </output>
        )}
        <CompartmentMap
          rows={box.rows}
          cols={box.cols}
          compartments={mapCells}
          selectedId={selectedId}
          onSelect={select}
          label={`${box.name} compartments`}
        />
        <CompartmentMapKey />
        <Button href={gridHref} icon={Merge} block>
          Merge or split compartments
        </Button>
        <ContentsList
          compartments={compartments}
          selectedId={selectedId}
          onSelect={select}
        />
      </div>

      <div ref={actionColumn} className="flex min-w-0 flex-col gap-4">
        <Card
          eyebrow={selected ? `Compartment ${selectedName}` : "Compartment"}
          headingLevel={2}
        >
          {selected && isMerged(selected) && (
            <p className="type-body m-0 text-muted">
              {selected.items.length === 0 ? "Empty · merged" : "Merged"} from{" "}
              {mergedFromText(selected)}
            </p>
          )}
          {selected ? (
            selected.items.length === 0 ? (
              isMerged(selected) ? null : (
                <p className="type-body m-0 text-muted">
                  {selectedName} is empty.
                </p>
              )
            ) : (
              <div className="flex flex-col gap-4 divide-y divide-line [&>*:not(:first-child)]:pt-4">
                {selected.items.map((item) => (
                  <ItemLine
                    key={item.itemId}
                    item={item}
                    alignPictures={selectedAligned}
                    locationId={selected.id}
                    placeName={`${box.name} / ${selectedName}`}
                  />
                ))}
              </div>
            )
          ) : (
            <p className="type-body m-0 text-muted">
              Tap a compartment to see what is in it.
            </p>
          )}
          {selected &&
            (add.blocked ? (
              <BlockedPutHere />
            ) : (
              <PutHere
                locationId={selected.id}
                placeName={`${box.name} / ${selectedName}`}
                placeCode={selected.code}
                newItemHref={newItemHref(selected.code, selected.id)}
                visionEnabled={visionEnabled}
                sheet="put-here"
              />
            ))}
          {selected && (
            <a href={gridHrefFor(selected)} className={LINK_ACTION}>
              {isMerged(selected)
                ? `Split ${selected.name}`
                : "Merge with other cells"}
            </a>
          )}
        </Card>

        {loose.length > 0 && (
          <Card eyebrow="Kept in the box itself" headingLevel={2}>
            <div className="flex flex-col gap-4 divide-y divide-line [&>*:not(:first-child)]:pt-4">
              {loose.map((item) => (
                <ItemLine
                  key={item.itemId}
                  item={item}
                  alignPictures={looseAligned}
                  locationId={box.id}
                  placeName={box.name}
                />
              ))}
            </div>
          </Card>
        )}

        {looseContents && (
          <LooseContentsCard
            place={{ id: box.id, code: box.code, name: box.name }}
            contents={looseContents.data}
            vision={looseContents.vision}
            variant="page"
            // Add here is the page's one primary: the card keeps every button secondary.
            quiet
            {...(looseContents.find ? { find: looseContents.find } : {})}
          />
        )}

        <p className="type-body-strong m-0" aria-live="polite">
          {boxSummary(allItems)}
        </p>

        <PlaceActions>
          <PrintLabelSheet
            label={
              <RowLabel
                icon={Printer}
                short={PLACE_ACTIONS["print-box"].short}
                long={PLACE_ACTIONS["print-box"].label}
              />
            }
            name={PLACE_ACTIONS["print-box"].label}
            title="Box label"
            className={ROW_BUTTON_CLASS}
          >
            {labelSlot}
          </PrintLabelSheet>
          <CheckAction href={checkHref} blocked={add.blocked} />
          <PlaceEditButton
            open={editing}
            onToggle={() => setEditing(!editing)}
            noun="box"
            pressed
          />
        </PlaceActions>

        {editing && (
          <PlaceEditPanel place={box} moveOptions={moveOptions}>
            <Link href={gridHref as Route} className={LINK_ACTION}>
              Merge or split compartments, and the grid size
            </Link>
          </PlaceEditPanel>
        )}

        {compartments.length === 0 && (
          <EmptyState title="This box has no compartments">
            Edit the box and resize the grid to add some.
          </EmptyState>
        )}

        <AddHereSheet
          placeName={box.name}
          rows={add.rows}
          blocked={add.blocked}
          onBlocked={showBlockedTarget}
        />
      </div>
    </div>
  );
}
