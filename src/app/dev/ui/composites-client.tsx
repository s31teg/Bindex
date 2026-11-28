"use client";

import { useState } from "react";
import {
  CompartmentMap,
  compartmentName,
  type MapCompartment,
} from "@/components/compartment-map";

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
