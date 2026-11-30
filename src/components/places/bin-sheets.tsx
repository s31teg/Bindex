"use client";

import { Plus } from "lucide-react";
import { BottomSheet, Button } from "@/components/ui";
import { heightText } from "@/lib/bin-grid";
import { HeightField } from "./height-field";

/**
 * The sentence of the Fill sheet: "Bins 13 to 39 go on every free unit, row by
 * row. Use this only when each free unit really holds a 1×1 bin." With a height
 * the sentence follows the field ("... row by row, each 6U high."), and when free
 * halves are left it says they stay free.
 */
export function fillSentence(
  plan: { count: number; first: number; last: number; halvesStay: boolean },
  heightUnits: number | null,
): string {
  const range =
    plan.count === 1
      ? `Bin ${plan.first} goes`
      : `Bins ${plan.first} to ${plan.last} go`;
  const h = heightText(heightUnits);
  const where = `on every free unit, row by row${h ? `, each ${h} high` : ""}.`;
  const use = `Use this only when each free unit really holds a 1×1 bin.`;
  return `${range} ${where} ${use}${plan.halvesStay ? " Free halves stay free." : ""}`;
}

/**
 * "Add 27 bins of 1×1?": Fill asks first. It has its own height field,
 * starting at the height for new bins, so a drawer can be filled at 3U without
 * choosing a unit first; a change there is also the height for the next new bins.
 */
export function FillSheet({
  open,
  onClose,
  onConfirm,
  busy,
  plan,
  height,
  onHeight,
  error,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  busy: boolean;
  plan: { count: number; first: number; last: number; halvesStay: boolean };
  height: number | null;
  onHeight: (heightUnits: number | null) => void;
  error?: string | null;
}) {
  const noun = plan.count === 1 ? "bin" : "bins";
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={`Add ${plan.count} ${noun} of 1×1?`}
      description={fillSentence(plan, height)}
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="lg"
            variant="primary"
            icon={Plus}
            busy={busy}
            busyLabel="Adding…"
            onClick={onConfirm}
          >
            {`Add ${plan.count} ${noun}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <HeightField
          label="Height of the new bins"
          value={height}
          onChange={onHeight}
        />
        {error && (
          <p
            role="alert"
            className="type-small m-0 font-semibold text-danger-text"
          >
            {error}
          </p>
        )}
      </div>
    </BottomSheet>
  );
}

/**
 * "Change Bin 5 to F1-G1?": a change of size that takes in empty bins asks
 * first, because they are removed (their labels still open them). This is the
 * drawer's way of merging two 1×1 bins into one 2×1.
 */
export function ChangeSizeSheet({
  open,
  onClose,
  onConfirm,
  busy,
  binName,
  place,
  removes,
  error,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  busy: boolean;
  binName: string;
  /** The new place: "F1-G1". */
  place: string;
  /** The empty bins in the way: name and place. */
  removes: readonly { name: string; place: string | null }[];
  error?: string | null;
}) {
  const names = removes.map((b) => `${b.name} (${b.place ?? "off the grid"})`);
  const sentence =
    names.length === 1
      ? `${names[0]} is in the way. It is empty, so it is removed. Its label still opens it.`
      : `${names.join(", ")} are in the way. They are empty, so they are removed. Their labels still open them.`;
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={`Change ${binName} to ${place}?`}
      description={sentence}
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="lg"
            variant="primary"
            busy={busy}
            busyLabel="Changing…"
            onClick={onConfirm}
          >
            Change size
          </Button>
        </>
      }
    >
      {error && (
        <p
          role="alert"
          className="type-small m-0 font-semibold text-danger-text"
        >
          {error}
        </p>
      )}
    </BottomSheet>
  );
}
