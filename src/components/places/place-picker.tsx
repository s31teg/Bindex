"use client";

import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { loadBoxMap } from "@/app/(app)/places/actions";
import {
  CompartmentMap,
  type MapCompartment,
} from "@/components/compartment-map";
import { Button, Icon, SearchField, Skeleton } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { FieldFrame } from "@/components/ui/field";
import { binMapAxes, binPlace, spotAt } from "@/lib/bin-grid";
import type { Span } from "@/lib/grid";
import { isMapSpace, type PlaceOption } from "@/lib/place-options";
import { KindIcon } from "./kind-icon";
import { optionKindLabel } from "./model";
import { PlaceName } from "./place-name";

export type PlacePickerProps = {
  /** Form field name; the submitted value is the chosen place's id. */
  name: string;
  label: string;
  places: readonly PlaceOption[];
  defaultValue?: string;
  required?: boolean;
  help?: string;
  error?: string;
  /** Called with the chosen place's id, or "" when nothing is chosen. */
  onChange?: (placeId: string) => void;
  /**
   * Moving a bin: on another drawer's map a tap on a free unit says where the
   * bin goes (the bins there are not targets), instead of a tap on a bin
   * choosing it.
   */
  binSpot?: BinSpot;
  /**
   * Whole places only: no map of a drawer's bins opens to tap one. Used where a
   * bin is moved: it goes to a place, off the grid, and never into a bin (its
   * spot is chosen with Arrange bins).
   */
  wholePlaces?: boolean;
};

/** The bin that is being moved, and the spot on the chosen drawer's grid it is moving to. */
export type BinSpot = {
  name: string;
  /** Its size in cells. */
  rowSpan: number;
  colSpan: number;
  /** The spot tapped (cells), or null. Set to null whenever the place changes. */
  value: Span | null;
  onChange: (spot: Span | null) => void;
  /** The grid the bin is on now: a spot on it is chosen with Arrange bins, not here. */
  exceptId?: string;
};

type BoxMap = {
  rows: number;
  cols: number;
  compartments: MapCompartment[];
  /** "bins" for a Gridfinity grid (cells of 21 mm, half units drawn where a bin has one). */
  gridKind?: "organiser" | "bins";
};

/** The word for a place that has a bin grid: "drawer", "shelf" or, for any other place, "place". */
export function binGridWord(kind: PlaceOption["kind"]): string {
  return kind === "drawer" || kind === "shelf" ? kind : "place";
}

/** The map a bin grid draws: the units a half edge cuts are split, so every bin is a 44 px target. */
export function binMapProps(map: BoxMap) {
  const spans = map.compartments.map<Span>((c) => ({
    rowIdx: c.rowIdx,
    colIdx: c.colIdx,
    rowSpan: c.rowSpan ?? 1,
    colSpan: c.colSpan ?? 1,
  }));
  return { axes: binMapAxes(map.rows, map.cols, spans) };
}

/** Index of the options: by id, with each one's parent and its browsable children. */
function indexPlaces(places: readonly PlaceOption[]) {
  const byId = new Map<string, PlaceOption>();
  const parentOf = new Map<string, string | null>();
  const childrenOf = new Map<string | null, PlaceOption[]>();
  const stack: string[] = [];
  for (const place of places) {
    byId.set(place.id, place);
    const parent = place.depth > 0 ? (stack[place.depth - 1] ?? null) : null;
    stack.length = place.depth;
    stack[place.depth] = place.id;
    parentOf.set(place.id, parent);
    if (isMapSpace(place)) continue;
    const list = childrenOf.get(parent) ?? [];
    list.push(place);
    childrenOf.set(parent, list);
  }
  return { byId, parentOf, childrenOf };
}

/** Words of the query must each appear in the place's path; an exact code matches too. */
export function matchPlaces(
  places: readonly PlaceOption[],
  query: string,
  limit = 20,
): PlaceOption[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const code = query.trim().toUpperCase();
  return places
    .filter(
      (place) =>
        !isMapSpace(place) &&
        (place.code?.toUpperCase() === code ||
          words.every((word) =>
            `${place.path} ${place.description ?? ""}`
              .toLowerCase()
              .includes(word),
          )),
    )
    .slice(0, limit);
}

/**
 * Chooses where something lives. It sits in a normal form and submits the
 * chosen place's id under `name`.
 *
 * Closed, it shows the chosen place by its full path. Opened, it searches by
 * name or drills down the tree (a chevron on a row shows what is inside it).
 * When the chosen place is an organiser box its compartment map appears, and a
 * tap on a cell chooses that compartment. Every part is a native button or
 * field, so Tab, Enter and Escape work; Enter in the search never submits the
 * form.
 */
export function PlacePicker({
  name,
  label,
  places,
  defaultValue,
  required,
  help,
  error,
  onChange,
  binSpot,
  wholePlaces,
}: PlacePickerProps) {
  const triggerId = useId();
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const guardRef = useRef<HTMLInputElement>(null);
  const hiddenRef = useRef<HTMLInputElement>(null);
  const firstValue = useRef(true);
  const panelRef = useRef<HTMLDivElement>(null);
  const focusSearch = useRef(false);
  const [value, setValue] = useState(defaultValue ?? "");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [trail, setTrail] = useState<string[]>([]);
  const index = useMemo(() => indexPlaces(places), [places]);

  const chosen = value ? index.byId.get(value) : undefined;
  // The place whose map is shown: a place with a grid, or the place a chosen
  // compartment or bin is a cell of. A bin with no spot on a grid is a plain place.
  const boxId = wholePlaces
    ? null
    : chosen
      ? chosen.gridKind !== null
        ? chosen.id
        : isMapSpace(chosen)
          ? chosen.boxId
          : null
      : null;
  const box = boxId ? index.byId.get(boxId) : undefined;

  // The map of the chosen box (or of the box holding the chosen compartment).
  const maps = useRef(new Map<string, BoxMap>());
  const [mapState, setMapState] = useState<
    { boxId: string; map: BoxMap } | { boxId: string; failed: true } | null
  >(null);
  useEffect(() => {
    if (!boxId) {
      setMapState(null);
      return;
    }
    const cached = maps.current.get(boxId);
    if (cached) {
      setMapState({ boxId, map: cached });
      return;
    }
    let cancelled = false;
    setMapState(null);
    loadBoxMap({ boxId })
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          maps.current.set(boxId, result.data);
          setMapState({ boxId, map: result.data });
        } else {
          setMapState({ boxId, failed: true });
        }
      })
      .catch(() => {
        if (!cancelled) setMapState({ boxId, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [boxId]);

  // Tell the form (and anything listening around it) that the field changed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on every new value, not on mount
  useEffect(() => {
    if (firstValue.current) {
      firstValue.current = false;
      return;
    }
    for (const type of ["input", "change"]) {
      hiddenRef.current?.dispatchEvent(new Event(type, { bubbles: true }));
    }
    onChange?.(value);
    binSpot?.onChange(null);
  }, [value]);

  // With `required`, an empty choice must stop the form and say so.
  useEffect(() => {
    guardRef.current?.setCustomValidity(value ? "" : "Choose a place.");
  }, [value]);

  // Opened from the keyboard: land in the search field, ready to type.
  useEffect(() => {
    if (open && focusSearch.current) {
      panelRef.current
        ?.querySelector<HTMLInputElement>("input[type=search]")
        ?.focus();
    }
    focusSearch.current = false;
  }, [open]);

  function openPanel() {
    const ancestors: string[] = [];
    let at = chosen
      ? (index.parentOf.get(
          isMapSpace(chosen) ? (chosen.boxId ?? chosen.id) : chosen.id,
        ) ?? null)
      : null;
    while (at) {
      ancestors.unshift(at);
      at = index.parentOf.get(at) ?? null;
    }
    setTrail(ancestors);
    setQuery("");
    setOpen(true);
  }

  function closePanel() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function choose(id: string) {
    setValue(id);
    setOpen(false);
    setQuery("");
    triggerRef.current?.focus();
  }

  const here = trail.length > 0 ? trail[trail.length - 1] : null;
  const level = index.childrenOf.get(here ?? null) ?? [];
  const found = query.trim() ? matchPlaces(places, query) : null;
  const hereName = here ? index.byId.get(here)?.path : undefined;
  const mapFor = mapState && mapState.boxId === boxId ? mapState : null;

  return (
    <FieldFrame
      id={triggerId}
      label={label}
      help={help}
      error={error}
      className="min-w-0"
    >
      <input ref={hiddenRef} type="hidden" name={name} value={value} />
      {required && (
        <input
          ref={guardRef}
          type="text"
          required
          tabIndex={-1}
          aria-hidden="true"
          value={value}
          onChange={() => {}}
          onInvalid={() => {
            if (!open) openPanel();
          }}
          className="sr-only"
        />
      )}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-label={`${label}: ${chosen ? chosen.path : "no place chosen"}`}
        aria-expanded={open}
        aria-controls={panelId}
        aria-describedby={
          error ? `${triggerId}-error` : help ? `${triggerId}-help` : undefined
        }
        onClick={(event) => {
          if (open) closePanel();
          else {
            // detail is 0 for Enter and Space, 1 or more for a tap or click.
            focusSearch.current = event.detail === 0;
            openPanel();
          }
        }}
        className={cx(
          "box-border flex min-h-12 w-full items-center gap-3 rounded-md bg-surface px-3 py-2 text-left text-ink active:bg-surface-2",
          error
            ? "border-2 border-danger-text px-[11px]"
            : "border border-wall",
        )}
      >
        {chosen ? (
          <>
            <KindIcon kind={chosen.kind} className="text-muted" />
            <span className="type-body min-w-0 flex-1">
              <span className="sr-only">{optionKindLabel(chosen)}: </span>
              {chosen.path}
            </span>
          </>
        ) : (
          <span className="type-body min-w-0 flex-1 text-muted">
            Choose a place
          </span>
        )}
        <Icon
          icon={ChevronDown}
          size={20}
          className={cx("text-muted", open && "rotate-180")}
        />
      </button>

      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape closes the panel; every control inside is a native button or field
        <div
          id={panelId}
          ref={panelRef}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              closePanel();
            }
          }}
          className="box-border flex flex-col gap-3 rounded-md border border-wall bg-surface p-3"
        >
          <SearchField
            label="Search places"
            placeholder="Name or code"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
            onClear={() => setQuery("")}
          />
          {found ? (
            found.length === 0 ? (
              <p className="type-small m-0 text-muted">
                No place matches "{query.trim()}".
              </p>
            ) : (
              <ul
                aria-label="Matching places"
                className="m-0 flex list-none flex-col divide-y divide-line p-0"
              >
                {found.map((place) => (
                  <li key={place.id} className="m-0 flex">
                    <PickRow
                      place={place}
                      chosen={place.id === value}
                      onChoose={() => choose(place.id)}
                      detail={place.path}
                    />
                  </li>
                ))}
              </ul>
            )
          ) : (
            <>
              {here ? (
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    icon={ChevronLeft}
                    onClick={() => setTrail((t) => t.slice(0, -1))}
                  >
                    Back
                  </Button>
                  <p className="type-small m-0 min-w-0 flex-1 truncate text-muted">
                    Inside {hereName}
                  </p>
                </div>
              ) : (
                <p className="type-caps-label m-0 text-muted">All places</p>
              )}
              {level.length === 0 ? (
                <p className="type-small m-0 text-muted">
                  Nothing inside {hereName ?? "here"}.
                </p>
              ) : (
                <ul
                  aria-label={here ? `Inside ${hereName}` : "All places"}
                  className="m-0 flex list-none flex-col divide-y divide-line p-0"
                >
                  {level.map((place) => {
                    const inside = index.childrenOf.get(place.id) ?? [];
                    return (
                      <li key={place.id} className="m-0 flex items-stretch">
                        <PickRow
                          place={place}
                          chosen={place.id === value}
                          onChoose={() => choose(place.id)}
                        />
                        {inside.length > 0 && (
                          <button
                            type="button"
                            aria-label={`Show places inside ${place.name}`}
                            onClick={() => setTrail((t) => [...t, place.id])}
                            className="flex size-12 flex-none items-center justify-center rounded-md border-0 bg-transparent text-ink active:bg-surface-2"
                          >
                            <Icon icon={ChevronRight} />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
          <div className="flex justify-end gap-2">
            {!required && value && (
              <Button variant="ghost" onClick={() => choose("")}>
                Clear
              </Button>
            )}
            <Button onClick={closePanel}>Close</Button>
          </div>
        </div>
      )}

      {box && (
        <PickerMap
          box={box}
          chosen={chosen}
          state={mapFor}
          onSelect={(id) => setValue(id)}
          onUseWhole={() => setValue(box.id)}
          spot={
            binSpot && box.gridKind === "bins" && box.id !== binSpot.exceptId
              ? binSpot
              : undefined
          }
        />
      )}
    </FieldFrame>
  );
}

/**
 * The map under the picker: the place that has one (`box`), what is chosen in
 * it, and what was loaded (`state`: null while loading, `failed`, or the map).
 * An organiser box shows its compartments; a drawer, shelf or other place with
 * a Gridfinity grid shows its bins, free units inert, and "Use the whole drawer"
 * keeps the item in the place itself.
 */
export function PickerMap({
  box,
  chosen,
  state,
  onSelect,
  onUseWhole,
  spot,
}: {
  box: PlaceOption;
  chosen: PlaceOption | undefined;
  state: { map: BoxMap } | { failed: true } | null;
  onSelect: (id: string) => void;
  onUseWhole: () => void;
  /** A bin is moving here: free units are the targets, bins are not. */
  spot?: BinSpot;
}) {
  const [note, setNote] = useState<string | null>(null);
  const isBins = box.gridKind === "bins";
  const wholeWord = isBins ? binGridWord(box.kind) : "box";
  const cellChosen = chosen ? isMapSpace(chosen) : false;
  return (
    <div className="flex flex-col gap-2">
      {state === null ? (
        <Skeleton className="h-40 w-full" />
      ) : "failed" in state ? (
        <p className="type-small m-0 text-muted">
          {isBins
            ? `The bins of ${box.name} could not be loaded. The whole ${wholeWord} is chosen.`
            : `The compartments of ${box.name} could not be loaded. The whole box is chosen.`}
        </p>
      ) : (
        <>
          <p
            className="type-small m-0 text-muted"
            aria-live={isBins ? "polite" : undefined}
          >
            {spot
              ? spot.value
                ? `${spot.name} goes to ${binPlace(spot.value)}.`
                : (note ??
                  `Tap where ${spot.name} goes, or leave it off the grid.`)
              : isBins
                ? cellChosen
                  ? `${chosen?.name} chosen.`
                  : `Tap a bin, or keep the whole ${wholeWord}.`
                : cellChosen
                  ? `Compartment ${chosen?.name} chosen.`
                  : "Tap a compartment, or keep the whole box."}
          </p>
          <CompartmentMap
            rows={state.map.rows}
            cols={state.map.cols}
            compartments={state.map.compartments}
            selectedId={cellChosen && !spot ? (chosen?.id ?? null) : null}
            {...(spot
              ? {
                  onFree: (area: Span) => {
                    const placed = spotAt(
                      spot,
                      { rowIdx: area.rowIdx, colIdx: area.colIdx },
                      state.map,
                      state.map.compartments.map((c) => ({
                        name: c.name ?? "A bin",
                        span: {
                          rowIdx: c.rowIdx,
                          colIdx: c.colIdx,
                          rowSpan: c.rowSpan ?? 1,
                          colSpan: c.colSpan ?? 1,
                        },
                      })),
                    );
                    if (placed.kind === "ok") {
                      setNote(null);
                      spot.onChange(placed.rect);
                    } else {
                      spot.onChange(null);
                      setNote(
                        placed.kind === "outside"
                          ? `${spot.name} does not fit there: it would go past the edge of the grid.`
                          : `${spot.name} does not fit there: ${placed.by[0]} is in the way.`,
                      );
                    }
                  },
                  outline: spot.value
                    ? { span: spot.value, text: binPlace(spot.value) }
                    : null,
                }
              : { onSelect })}
            label={
              isBins
                ? `${box.name} bins, back at the top`
                : `${box.name} compartments`
            }
            {...(state.map.gridKind === "bins" ? binMapProps(state.map) : {})}
          />
          {cellChosen && !spot && (
            <WholeBoxLink word={wholeWord} onUse={onUseWhole} />
          )}
        </>
      )}
    </div>
  );
}

/**
 * "Use the whole box" ("Use the whole drawer" under a bin grid's map): a
 * link-style action (accent, underlined) under the map, at the map's left edge,
 * with the same 44 px target as "Add link" in the supplier card.
 */
export function WholeBoxLink({
  onUse,
  word = "box",
}: {
  onUse: () => void;
  word?: string;
}) {
  return (
    <button
      type="button"
      onClick={onUse}
      className="type-small-strong inline-flex min-h-11 w-fit items-center gap-2 rounded-md text-accent underline underline-offset-4"
    >
      Use the whole {word}
    </button>
  );
}

export function PickRow({
  place,
  chosen,
  onChoose,
  detail,
}: {
  place: PlaceOption;
  chosen: boolean;
  onChoose: () => void;
  detail?: string;
}) {
  return (
    <button
      type="button"
      onClick={onChoose}
      aria-current={chosen ? "true" : undefined}
      className={cx(
        "box-border flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-md border-0 px-2 py-2 text-left text-ink active:bg-surface-2",
        chosen ? "bg-accent-quiet" : "bg-transparent",
      )}
    >
      <KindIcon kind={place.kind} size={20} className="text-muted" />
      <span className="flex min-w-0 flex-1 flex-col">
        <PlaceName
          kind={place.kind}
          bin={place.bin}
          name={place.name}
          description={place.description}
        />
        {detail && detail !== place.name && (
          <span className="type-small truncate text-muted">{detail}</span>
        )}
      </span>
      {chosen && (
        <span className="type-caption flex-none text-muted">Chosen</span>
      )}
    </button>
  );
}
