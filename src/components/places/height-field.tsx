"use client";

import { Select } from "@/components/ui";
import { heightOptions } from "@/lib/bin-grid";
import { heightFromValue, heightValue } from "./bin-model";

/** "Not recorded", then 1U to 30U with the stacking lip: made once, they never change. */
const OPTIONS = heightOptions();

/**
 * A bin's height as a native Select (so iOS shows its picker; 16 px text, 44 px
 * or more tall): "Not recorded", "1U · 7 mm, 11 with lip" ... "30U · 210 mm, 214
 * with lip". The second number is what a ruler reads on a bin with a stacking
 * lip, so a measured bin is not entered a unit too tall. The label says what the
 * choice is for: "Height of the new bin", "Height of Bin 4", "Height".
 */
export function HeightField({
  label,
  value,
  onChange,
  help,
  disabled = false,
  busy = false,
}: {
  label: string;
  /** Units of 7 mm, or null for "Not recorded". */
  value: number | null;
  onChange: (heightUnits: number | null) => void;
  help?: string;
  disabled?: boolean;
  /** A change is being saved. */
  busy?: boolean;
}) {
  return (
    <Select
      label={label}
      help={help}
      value={heightValue(value)}
      disabled={disabled}
      aria-busy={busy || undefined}
      onChange={(event) => onChange(heightFromValue(event.target.value))}
    >
      {OPTIONS.map((option) => (
        <option key={option.value ?? "none"} value={heightValue(option.value)}>
          {option.label}
        </option>
      ))}
    </Select>
  );
}
