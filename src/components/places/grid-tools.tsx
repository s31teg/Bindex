"use client";

import { Merge, Split } from "lucide-react";
import { useState } from "react";
import {
  mergeCompartments,
  resizeBox,
  splitCompartment,
} from "@/app/(app)/places/actions";
import { Button, Card, TextField, useToast } from "@/components/ui";
import { GRID_LIMITS, type Span } from "@/lib/grid";
import { EditMap } from "./edit-map";
import {
  type BoxCompartment,
  compartmentsIn,
  growSelection,
  itemsPhrase,
  rectName,
} from "./model";
import { mergeRefusal, resizeRefusal } from "./refusals";
import { FormError, useRunner } from "./use-runner";

export type GridToolsProps = {
  boxId: string;
  boxName: string;
  rows: number;
  cols: number;
  compartments: readonly BoxCompartment[];
};

/**
 * Box editing: the editable map (tap cells to grow a rectangle), Merge and
 * Split for it, and the grid size. A refusal is shown as short copy that
 * names the cells (see refusals.ts).
 */
export function GridTools({
  boxId,
  boxName,
  rows,
  cols,
  compartments,
}: GridToolsProps) {
  const toast = useToast();
  const [rect, setRect] = useState<Span | null>(null);
  const [rowsText, setRowsText] = useState(String(rows));
  const [colsText, setColsText] = useState(String(cols));
  const merge = useRunner();
  const split = useRunner();
  const resize = useRunner();

  const covered = compartmentsIn(rect, compartments);
  const only = covered.length === 1 ? covered[0] : undefined;
  const splittable = only && (only.rowSpan > 1 || only.colSpan > 1);
  const withStock = covered.filter((c) => c.items.length > 0).length;

  function tap(compartment: BoxCompartment) {
    merge.clear();
    split.clear();
    if (rect && covered.length === 1 && covered[0]?.id === compartment.id) {
      setRect(null);
      return;
    }
    setRect(growSelection(rect, compartment, compartments));
  }

  return (
    <div className="flex flex-col gap-4">
      <Card eyebrow="Compartments" headingLevel={3}>
        <p className="type-body m-0 text-muted">
          Tap cells to select a rectangle, then merge them into one compartment.
          A merged compartment can be split again.
        </p>
        <EditMap
          rows={rows}
          cols={cols}
          compartments={compartments}
          rect={rect}
          onTap={tap}
          label={`${boxName} compartments, editing`}
        />
        <p className="type-small m-0" aria-live="polite">
          {rect
            ? `Selected ${rectName(rect)}: ${itemsPhrase(covered.length, "compartment")}${withStock > 0 ? `, ${withStock} holding stock` : ""}.`
            : "Nothing selected."}
        </p>
        <FormError
          failure={merge.failure ?? split.failure}
          message={merge.failure ? mergeRefusal(merge.failure) : undefined}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            icon={Merge}
            disabled={!rect || covered.length < 2}
            busy={merge.pending}
            busyLabel="Merging…"
            onClick={() =>
              rect &&
              merge.run(
                () => mergeCompartments({ boxId, ...rect }),
                (made) => {
                  setRect(null);
                  toast.show({ message: `Merged into ${made.name}.` });
                },
              )
            }
          >
            {rect && covered.length >= 2 ? `Merge ${rectName(rect)}` : "Merge"}
          </Button>
          <Button
            icon={Split}
            disabled={!splittable}
            busy={split.pending}
            busyLabel="Splitting…"
            onClick={() =>
              only &&
              split.run(
                () => splitCompartment({ compartmentId: only.id }),
                (result) => {
                  setRect(null);
                  toast.show({
                    message: `Split ${only.name} into ${result.cells} cells.`,
                  });
                },
              )
            }
          >
            {splittable ? `Split ${only?.name}` : "Split"}
          </Button>
          <Button
            variant="ghost"
            disabled={!rect}
            onClick={() => setRect(null)}
          >
            Clear selection
          </Button>
        </div>
      </Card>

      <Card eyebrow="Grid size" headingLevel={3}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            resize.run(
              () =>
                resizeBox({
                  id: boxId,
                  rows: Number(rowsText),
                  cols: Number(colsText),
                }),
              (result) => {
                setRect(null);
                toast.show({
                  message: `Resized to ${colsText} × ${rowsText}. Added ${result.added}, removed ${result.removed}.`,
                });
              },
            );
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <TextField
              label="Columns"
              type="number"
              inputMode="numeric"
              min={GRID_LIMITS.minCols}
              max={GRID_LIMITS.maxCols}
              value={colsText}
              onChange={(event) => setColsText(event.target.value)}
              error={resize.failure?.fields.cols}
            />
            <TextField
              label="Rows"
              type="number"
              inputMode="numeric"
              min={GRID_LIMITS.minRows}
              max={GRID_LIMITS.maxRows}
              value={rowsText}
              onChange={(event) => setRowsText(event.target.value)}
              error={resize.failure?.fields.rows}
            />
          </div>
          <p className="type-small m-0 text-muted">
            Growing adds empty compartments. Shrinking removes the compartments
            past the new edge, only when they never held stock.
          </p>
          <FormError
            failure={
              resize.failure &&
              !resize.failure.fields.cols &&
              !resize.failure.fields.rows
                ? resize.failure
                : null
            }
            message={resize.failure ? resizeRefusal(resize.failure) : undefined}
          />
          <div>
            <Button type="submit" busy={resize.pending} busyLabel="Resizing…">
              Resize grid
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
