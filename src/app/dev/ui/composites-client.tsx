"use client";

import { useState } from "react";
import {
  CompartmentMap,
  compartmentName,
  type MapCompartment,
} from "@/components/compartment-map";
import type { MapAxes } from "@/lib/bin-grid";
import type { Span } from "@/lib/grid";

/** A compartment map with local selection state, to try the keyboard and the taps. */
export function SelectableMap({
  rows,
  cols,
  compartments,
  initial,
  label,
}: {
  rows: number;
  cols: number;
  compartments: readonly MapCompartment[];
  initial: string | null;
  label: string;
}) {
  const [selected, setSelected] = useState<string | null>(initial);
  const current = compartments.find((c) => c.id === selected);
  return (
    <div className="flex flex-col gap-2">
      <CompartmentMap
        rows={rows}
        cols={cols}
        compartments={compartments}
        selectedId={selected}
        onSelect={setSelected}
        label={label}
      />
      <p className="type-caption m-0 text-muted" aria-live="polite">
        Selected:{" "}
        {current ? (current.itemName ?? compartmentName(current)) : "none"}
      </p>
    </div>
  );
}

/**
 * A bin grid's map with local state: a tap on a bin selects it, a tap on a free
 * area chooses it (ink), to try the keyboard over whole and split units.
 */
export function SelectableBinMap({
  rows,
  cols,
  bins,
  axes,
  label,
  rowPx = 44,
  windowed = false,
}: {
  rows: number;
  cols: number;
  bins: readonly MapCompartment[];
  axes: MapAxes;
  label: string;
  rowPx?: 44 | 60;
  windowed?: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Span[]>([]);
  return (
    <div className="flex flex-col gap-2">
      <CompartmentMap
        rows={rows}
        cols={cols}
        compartments={bins}
        axes={axes}
        rowPx={rowPx}
        windowed={windowed}
        selectedId={selected}
        onSelect={(id) => {
          setSelected((current) => (current === id ? null : id));
          setChosen([]);
        }}
        onFree={(span) => {
          setSelected(null);
          setChosen([span]);
        }}
        chosen={chosen}
        label={label}
      />
      <p className="type-caption m-0 text-muted" aria-live="polite">
        Selected: {selected ?? (chosen.length > 0 ? "free area" : "none")}
      </p>
    </div>
  );
}
