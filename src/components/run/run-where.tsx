"use client";

import { useEffect, useMemo, useState } from "react";
import { loadBoxMap } from "@/app/(app)/places/actions";
import { ActionBar } from "@/components/action-bar";
import {
  CompartmentMap,
  compartmentName,
  type MapCompartment,
} from "@/components/compartment-map";
import { CompartmentMapKey } from "@/components/compartment-map-key";
import { binGridWord, binMapProps } from "@/components/places/place-picker";
import { BottomSheet, Button, Select, Skeleton } from "@/components/ui";
import {
  emptyCount,
  fillCandidates,
  nextLine,
  type Placing,
  type RunCompartment,
  type RunLine,
} from "@/lib/item-run";
import type { PlaceOption } from "@/lib/place-options";
import type { RunAction } from "./run-model";

type BoxMap = {
  rows: number;
  cols: number;
  compartments: MapCompartment[];
  gridKind?: "organiser" | "bins";
};

/** What a space on the map is called: a bin by its name ("Bin 1"), a compartment by its cell ("B2"). */
function spaceName(c: MapCompartment): string {
  return c.name ?? compartmentName(c);
}

/** What a space on the map is: a bin on a Gridfinity grid, a compartment in an organiser box. */
export type RunNoun = "compartment" | "bin";

/** A place's label in the Select: its name, then where it is ("Box 06 · Office / Shelf A"). */
export function placeOptionLabel(place: PlaceOption): string {
  const above = place.path.slice(
    0,
    Math.max(0, place.path.length - place.name.length - 3),
  );
  return above ? `${place.name} · ${above}` : place.name;
}

/** The map's compartments as the placing reducer sees them. */
export function toRunCompartments(
  compartments: readonly MapCompartment[],
): RunCompartment[] {
  return compartments.map((c) => ({
    id: c.id,
    name: spaceName(c),
    rowIdx: c.rowIdx,
    colIdx: c.colIdx,
    used: c.state !== "empty",
    holds: c.itemName ?? null,
  }));
}

/** The map with a run mark on every compartment a line is placed in (the latest line, where two share). */
export function markRun(
  compartments: readonly MapCompartment[],
  placing: Placing,
  lines: readonly RunLine[],
): MapCompartment[] {
  const byKey = new Map(lines.map((line) => [line.key, line]));
  const marks = new Map<string, NonNullable<MapCompartment["run"]>>();
  const entries = Object.entries(placing.placed).sort(
    (a, b) => a[1].order - b[1].order,
  );
  for (const [key, value] of entries) {
    const line = byKey.get(key);
    if (!line) continue;
    marks.set(value.locationId, {
      order: value.order,
      size: line.short,
      name: line.name,
    });
  }
  return compartments.map((c) => {
    const run = marks.get(c.id);
    return run ? { ...c, run } : c;
  });
}

/** The strip's words while lines wait and when none does. */
export function stripText(
  lines: readonly RunLine[],
  placing: Placing,
  noun: RunNoun = "compartment",
): string {
  const key = nextLine(placing);
  const line = lines.find((l) => l.key === key);
  if (line) {
    const at = placing.queue.indexOf(line.key) + 1;
    return `Tap a ${noun} for ${line.name} ${line.spec ?? line.short} (${at} of ${lines.length}).`;
  }
  const without = placing.queue.filter((k) => !placing.placed[k]).length;
  return without === 0
    ? `All ${lines.length} have a place.`
    : `All ${lines.length} are set: ${without} without a place.`;
}

/** How many lines still wait for a place. */
export function waitingCount(placing: Placing): number {
  return placing.queue.filter(
    (key) => !placing.placed[key] && !placing.skipped.has(key),
  ).length;
}

/** The count line under the map. */
export function countLine(
  empty: number,
  placed: number,
  waiting: number,
  noun: RunNoun = "compartment",
): string {
  if (empty === 0 && waiting > 0) {
    return `No empty ${noun} left. Tap one that holds something to share it, or Skip.`;
  }
  const base = `${empty} empty ${empty === 1 ? noun : `${noun}s`}`;
  return placed > 0 ? `${base} · ${placed} placed` : base;
}

/**
 * Step 3: where they go. The place Select, and for a box its own compartment
 * map to tap in order. The map is read when the step opens and when the box
 * changes, never kept between visits. A plain place or "No place yet" shows no
 * map and one line.
 */
export function RunWhere({
  lines,
  places,
  place,
  placing,
  dispatch,
  onBack,
  onCheck,
}: {
  lines: readonly RunLine[];
  places: readonly PlaceOption[];
  /** The place chosen, or null for "No place yet". */
  place: PlaceOption | null;
  placing: Placing;
  dispatch: (action: RunAction) => void;
  onBack: () => void;
  onCheck: () => void;
}) {
  const queue = useMemo(() => lines.map((line) => line.key), [lines]);
  const box = place && place.gridKind !== null ? place : null;
  const isBox = box !== null;
  const noun: RunNoun = box?.gridKind === "bins" ? "bin" : "compartment";
  const holder = box?.gridKind === "bins" ? binGridWord(box.kind) : "box";
  const boxId = box ? box.id : null;
  const [attempt, setAttempt] = useState(0);
  const [map, setMap] = useState<
    | { boxId: string; status: "ready"; map: BoxMap }
    | { boxId: string; status: "failed" }
    | null
  >(null);
  const [changing, setChanging] = useState<string | null>(null);

  // Read the box's map now, and again when the box changes or Try again is pressed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is the retry
  useEffect(() => {
    if (!boxId) {
      setMap(null);
      return;
    }
    let cancelled = false;
    setMap(null);
    loadBoxMap({ boxId })
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setMap({ boxId, status: "ready", map: result.data });
          dispatch({
            type: "seen",
            names: Object.fromEntries(
              result.data.compartments.map((c: MapCompartment) => [
                c.id,
                spaceName(c),
              ]),
            ),
          });
        } else setMap({ boxId, status: "failed" });
      })
      .catch(() => {
        if (!cancelled) setMap({ boxId, status: "failed" });
      });
    return () => {
      cancelled = true;
    };
  }, [boxId, attempt, dispatch]);

  const ready =
    map && map.boxId === boxId && map.status === "ready" ? map.map : null;
  const failed = map && map.boxId === boxId && map.status === "failed";
  const compartments = useMemo(
    () => (ready ? toRunCompartments(ready.compartments) : []),
    [ready],
  );
  const marked = useMemo(
    () => (ready ? markRun(ready.compartments, placing, lines) : []),
    [ready, placing, lines],
  );
  const placed = Object.keys(placing.placed).length;
  const waiting = waitingCount(placing);
  const empty = emptyCount(placing, compartments);
  const fillable = fillCandidates(placing, compartments).length;
  const pendingCompartment = placing.pending
    ? compartments.find((c) => c.id === placing.pending?.locationId)
    : null;
  const pendingLine = placing.pending
    ? lines.find((line) => line.key === placing.pending?.key)
    : null;

  function choosePlace(id: string) {
    if (placed > 0 && (place?.id ?? "") !== id) {
      setChanging(id);
      return;
    }
    dispatch({ type: "place", placeId: id === "" ? null : id, queue });
  }

  const boxLike = isBox && ready;
  return (
    <>
      <div className="flex flex-col gap-4 pb-4">
        <Select
          label="Where they go"
          value={place?.id ?? ""}
          onChange={(event) => choosePlace(event.target.value)}
        >
          <option value="">No place yet</option>
          {places.map((option) => (
            <option key={option.id} value={option.id}>
              {placeOptionLabel(option)}
            </option>
          ))}
        </Select>

        {place === null && (
          <p className="type-small m-0 text-muted">
            They will have no place yet. You can put them somewhere later.
          </p>
        )}
        {place !== null && !isBox && (
          <p className="type-small m-0 text-muted">
            All {lines.length} go in {place.name}.
          </p>
        )}
        {isBox && !ready && !failed && <Skeleton className="h-72 w-full" />}
        {box && failed && (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="type-small m-0 font-semibold text-danger-text">
              The {noun}s of {box.name} could not be loaded. Try again, or
              choose No place yet.
            </p>
            <Button
              variant="secondary"
              onClick={() => setAttempt((value) => value + 1)}
            >
              Try again
            </Button>
          </div>
        )}
        {box && ready && (
          <>
            <p className="type-small m-0 text-muted">
              Tap the {noun}s in order.
            </p>
            <CompartmentMap
              rows={ready.rows}
              cols={ready.cols}
              compartments={marked}
              label={
                noun === "bin"
                  ? `${box.name} bins, back at the top`
                  : `${box.name} compartments`
              }
              {...(ready.gridKind === "bins"
                ? { ...binMapProps(ready), windowed: true }
                : {})}
              cellClassName="scroll-mb-[calc(var(--action-bar-offset,0px)+8rem)]"
              onSelect={(id) => {
                const compartment = compartments.find((c) => c.id === id);
                if (compartment) {
                  dispatch({
                    type: "placing",
                    action: { type: "tap", compartment },
                    queue,
                  });
                }
              }}
            />
            <CompartmentMapKey run free={noun === "bin"} />
            <p className="type-small m-0" aria-live="polite">
              {countLine(empty, placed, waiting, noun)}
            </p>
          </>
        )}
        {boxLike && (
          <div className="sticky bottom-[var(--action-bar-offset,0px)] z-10 flex flex-col gap-1">
            <output
              aria-live="polite"
              className="type-small box-border block rounded-md bg-inverse px-3 py-2 text-on-inverse"
            >
              {stripText(lines, placing, noun)}
            </output>
            <button
              type="button"
              disabled={waiting === 0 || fillable === 0}
              onClick={() =>
                dispatch({
                  type: "placing",
                  action: { type: "fill", compartments },
                  queue,
                })
              }
              className="type-button flex min-h-11 items-center justify-center border-0 bg-bg text-accent underline underline-offset-4 disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
            >
              {noun === "bin"
                ? "Fill the empty bins in order"
                : "Fill the empty ones in order"}
            </button>
          </div>
        )}
      </div>

      <ActionBar placement="flow" label="Step 3 actions">
        {isBox ? (
          <>
            <Button
              size="lg"
              variant="secondary"
              disabled={placing.history.length === 0 && !placing.pending}
              onClick={() =>
                dispatch({
                  type: "placing",
                  action: { type: "undo" },
                  queue,
                })
              }
            >
              Undo
            </Button>
            <Button
              size="lg"
              variant="secondary"
              disabled={waiting === 0}
              onClick={() =>
                dispatch({
                  type: "placing",
                  action: { type: "skip" },
                  queue,
                })
              }
            >
              Skip
            </Button>
          </>
        ) : (
          <Button size="lg" variant="secondary" onClick={onBack}>
            Back
          </Button>
        )}
        <Button size="lg" variant="primary" onClick={onCheck}>
          {isBox && waiting > 0 ? `Check: ${waiting} without a place` : "Check"}
        </Button>
      </ActionBar>

      <BottomSheet
        open={placing.pending !== null}
        onClose={() =>
          dispatch({ type: "placing", action: { type: "cancel" }, queue })
        }
        title={`${pendingCompartment?.name ?? "It"} holds ${placing.pending?.holds || "something"}.`}
        description={
          pendingLine
            ? `Put ${pendingLine.name} ${pendingLine.spec ?? pendingLine.short} there as well?`
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              size="lg"
              onClick={() =>
                dispatch({
                  type: "placing",
                  action: { type: "confirm" },
                  queue,
                })
              }
            >
              Put it there too
            </Button>
            <Button
              variant="primary"
              size="lg"
              onClick={() =>
                dispatch({
                  type: "placing",
                  action: { type: "cancel" },
                  queue,
                })
              }
            >
              Choose another
            </Button>
          </>
        }
      />

      <BottomSheet
        open={changing !== null}
        onClose={() => setChanging(null)}
        title={`Choose another ${holder}?`}
        description={`The ${placed} ${placed === 1 ? noun : `${noun}s`} you tapped ${placed === 1 ? "is" : "are"} cleared.`}
        footer={
          <>
            <Button
              variant="secondary"
              size="lg"
              onClick={() => {
                dispatch({
                  type: "place",
                  placeId: changing === "" ? null : changing,
                  queue,
                });
                setChanging(null);
              }}
            >
              Choose another
            </Button>
            <Button
              variant="primary"
              size="lg"
              onClick={() => setChanging(null)}
            >
              Keep this {holder}
            </Button>
          </>
        }
      />
    </>
  );
}
