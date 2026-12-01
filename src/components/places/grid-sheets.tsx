"use client";

import { Merge, Split, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { BottomSheet, Button, Chip, Qty, Select } from "@/components/ui";
import { isDefaultMinimum } from "@/lib/stock-state";
import type { SplitPlan } from "@/server/services/locations";
import {
  type BoxCompartment,
  type CompartmentItem,
  joinNames,
  type ResizeSheetPlan,
  resizeConfirmLabel,
  resizeSheetIntro,
  resizeSheetMerged,
  resizeSheetTitle,
  resizeSheetWarning,
} from "./model";

/** The cell's name in a tile, in front of a part: "B1". */
function Tile({ name }: { name: string }) {
  return (
    <span className="type-caps-title box-border flex h-11 min-w-11 flex-none items-center justify-center whitespace-nowrap rounded-md border border-wall px-1 text-ink">
      <span className="sr-only">Compartment </span>
      {name}
    </span>
  );
}

function PartLine({
  name,
  spec,
  qty,
  low,
  min,
  byDefault = false,
}: {
  name: string;
  spec: string | null;
  qty: number;
  low?: boolean;
  /** The minimum in force. */
  min?: number | null;
  /** `min` is the default minimum: the chip says "default" in place of "min". */
  byDefault?: boolean;
}) {
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="type-body-strong truncate">{name}</span>
        {spec && <span className="type-spec truncate text-muted">{spec}</span>}
      </span>
      <span className="flex flex-none flex-col items-end gap-1">
        <Qty value={qty} minChars={3} />
        {low && (
          <Chip kind="low" min={min ?? undefined} byDefault={byDefault} />
        )}
      </span>
    </>
  );
}

export type MergeSheetProps = {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  busy: boolean;
  /** "B1-B2". */
  range: string;
  /** The chosen compartments that hold parts. */
  holders: readonly BoxCompartment[];
  /** The refusal, when the server said no. */
  error?: string | null;
};

/**
 * "Merge B1-B2?": shown only when two or more of the chosen compartments hold
 * a part. It lists what will share the compartment and what Undo and a later
 * split do, so the merge is a choice and not a surprise.
 */
export function MergeSheet({
  open,
  onClose,
  onConfirm,
  busy,
  range,
  holders,
  error,
}: MergeSheetProps) {
  const names = holders.map((c) => c.name);
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={`Merge ${range}?`}
      description={`${joinNames(names)} ${names.length === 2 ? "both" : "all"} hold parts. After the merge they share one compartment:`}
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="lg"
            variant="primary"
            icon={Merge}
            busy={busy}
            busyLabel="Merging…"
            onClick={onConfirm}
          >
            {`Merge ${range}`}
          </Button>
        </>
      }
    >
      <ul className="m-0 flex list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-wall bg-surface p-0">
        {holders.flatMap((c) =>
          c.items.map((item) => (
            <li
              key={`${c.id}-${item.itemId}`}
              className="m-0 flex min-h-18 items-center gap-3 px-4 py-3"
            >
              <Tile name={c.name} />
              <PartLine
                name={item.name}
                spec={item.spec}
                qty={item.qty}
                low={item.state === "low"}
                min={item.minQtyInForce}
                byDefault={isDefaultMinimum(item)}
              />
            </li>
          )),
        )}
      </ul>
      <p className="type-small m-0 text-muted">
        {`Undo right after puts everything back as it was. If you split ${range} later, you choose where each part goes.`}
      </p>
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

export type SplitSheetProps = {
  open: boolean;
  onClose: () => void;
  /** The placements the owner chose, one entry per cell a part goes to. */
  onConfirm: (
    placements: { itemId: string; cellId: string; qty: number }[],
  ) => void;
  busy: boolean;
  /** "B1-B2". */
  range: string;
  /** The compartment being split, with the parts it holds. */
  compartment: Pick<BoxCompartment, "name" | "items">;
  /** What the split would do (read before the sheet opened). */
  plan: SplitPlan | null;
  error?: string | null;
};

/** The quantities of an "as before" choice: "12 and 8", "3, 4 and 5". */
function quantitiesText(parts: readonly { qty: number }[]): string {
  return joinNames(parts.map((p) => String(p.qty)));
}

/**
 * "Split B1-B2?": one row per part, each with a "Goes to" choice and Bindex's
 * suggestion already chosen. A part that came from two or more cells and has
 * not changed since the merge also offers (and has chosen) "as before".
 */
export function SplitSheet({
  open,
  onClose,
  onConfirm,
  busy,
  range,
  compartment,
  plan,
  error,
}: SplitSheetProps) {
  // What each part is called on the page, by item.
  const itemOf = useMemo(
    () =>
      new Map<string, CompartmentItem>(
        compartment.items.map((i) => [i.itemId, i]),
      ),
    [compartment.items],
  );
  // The parts in the order the page lists them (by name, then by size).
  const parts = useMemo(() => {
    const order = new Map(compartment.items.map((i, n) => [i.itemId, n]));
    return [...(plan?.parts ?? [])].sort(
      (a, b) =>
        (order.get(a.itemId) ?? Number.MAX_SAFE_INTEGER) -
        (order.get(b.itemId) ?? Number.MAX_SAFE_INTEGER),
    );
  }, [plan, compartment.items]);
  const cellName = useMemo(
    () => new Map(plan?.cells.map((c) => [c.id, c.name]) ?? []),
    [plan],
  );
  const initial = useMemo(
    () =>
      Object.fromEntries(
        (plan?.parts ?? []).map((p) => [
          p.itemId,
          p.asBefore ? "before" : p.cellId,
        ]),
      ),
    [plan],
  );
  // The owner's changes on top of the suggestion; a new plan starts again.
  const [chosen, setChosen] = useState<{
    plan: SplitPlan | null;
    values: Record<string, string>;
  }>({ plan: null, values: {} });
  const values = chosen.plan === plan ? chosen.values : {};
  const choiceOf = (itemId: string) => values[itemId] ?? initial[itemId] ?? "";

  function confirm() {
    if (!plan) return;
    onConfirm(
      plan.parts.flatMap((p) => {
        const value = choiceOf(p.itemId);
        if (value === "before" && p.asBefore) {
          return p.asBefore.map((s) => ({
            itemId: p.itemId,
            cellId: s.cellId,
            qty: s.qty,
          }));
        }
        return [{ itemId: p.itemId, cellId: value, qty: p.qty }];
      }),
    );
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={`Split ${range}?`}
      description="Each part goes to one cell. Bindex has chosen where it was before the merge."
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="lg"
            variant="primary"
            icon={Split}
            busy={busy}
            busyLabel="Splitting…"
            onClick={confirm}
          >
            {`Split ${range}`}
          </Button>
        </>
      }
    >
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {parts.map((p) => {
          const item = itemOf.get(p.itemId);
          return (
            <li
              key={p.itemId}
              className="m-0 flex flex-col gap-3 rounded-lg border border-wall bg-surface p-3"
            >
              <div className="flex items-center gap-3">
                <Tile name={compartment.name} />
                <PartLine
                  name={item?.name ?? "Part"}
                  spec={item?.spec ?? null}
                  qty={p.qty}
                  low={item?.state === "low"}
                  min={item?.minQtyInForce}
                  byDefault={item ? isDefaultMinimum(item) : false}
                />
              </div>
              <Select
                label="Goes to"
                value={choiceOf(p.itemId)}
                onChange={(event) => {
                  const value = event.target.value;
                  setChosen({
                    plan,
                    values: { ...values, [p.itemId]: value },
                  });
                }}
              >
                {p.asBefore && (
                  <option value="before">
                    {`${joinNames(p.asBefore.map((s) => cellName.get(s.cellId) ?? "?"))}, as before (${quantitiesText(p.asBefore)})`}
                  </option>
                )}
                {(plan?.cells ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </li>
          );
        })}
      </ul>
      <p className="type-small m-0 text-muted">
        If a part belongs in both cells, choose one now and move some across
        afterwards.
      </p>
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

export type ResizeSheetProps = {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  busy: boolean;
  boxName: string;
  /** What the shrink would remove (read before the sheet opened). */
  plan: ResizeSheetPlan | null;
  /** The refusal, when the server said no. */
  error?: string | null;
};

const NO_PLAN: ResizeSheetPlan = { rows: 0, cols: 0, removes: [] };

/**
 * "Remove 5 compartments?": shown when "Resize grid" would remove compartments.
 * It names them, says that their short codes go with them and that this cannot
 * be undone, and has the one danger button. Cancel changes nothing.
 */
export function ResizeSheet({
  open,
  onClose,
  onConfirm,
  busy,
  boxName,
  plan,
  error,
}: ResizeSheetProps) {
  const shown = plan ?? NO_PLAN;
  const merged = resizeSheetMerged(shown);
  const first = resizeSheetIntro(boxName, shown);
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={resizeSheetTitle(shown)}
      description={merged ? `${first} ${merged}` : first}
      detail={resizeSheetWarning(shown)}
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="lg"
            variant="danger"
            icon={Trash2}
            busy={busy}
            busyLabel="Removing…"
            onClick={onConfirm}
          >
            {resizeConfirmLabel(shown)}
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
