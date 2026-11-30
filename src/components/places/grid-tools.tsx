"use client";

import { Merge, Plus, Split } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  addCompartment,
  mergeCompartments,
  resizeBox,
  resizePlan,
  splitCompartment,
  splitPlan,
} from "@/app/(app)/places/actions";
import type { MergeAnswer, SplitAnswer } from "@/app/(app)/places/handlers";
import { ActionBar } from "@/components/action-bar";
import { Button, Card, TextField, useToast } from "@/components/ui";
import { type Cell, GRID_LIMITS, type Span, spanName } from "@/lib/grid";
import type { ResizePlan, SplitPlan } from "@/server/services/locations";
import { EditMap } from "./edit-map";
import { MergeSheet, ResizeSheet, SplitSheet } from "./grid-sheets";
import {
  type BoxCompartment,
  describeChoice,
  type GridCell,
  type GridChange,
  growSelection,
  mergeToast,
  RESIZE_HELP,
  resizeChanged,
  resizeShrinks,
  resizeStaleText,
  splitToast,
  tapCell,
  uncoveredCell,
  undoCall,
  undoLineText,
  undoneMergeToast,
  undoneSplitToast,
  undoStaleText,
} from "./model";
import {
  archivedLine,
  gridRefusal,
  type RefusalLine,
  rereadsBox,
  resizeRefusal,
  splitSheetRefusal,
  undoRefusal,
} from "./refusals";
import { UndoLine } from "./undo-line";
import { type Failure, useRunner } from "./use-runner";

export type GridToolsProps = {
  boxId: string;
  boxName: string;
  rows: number;
  cols: number;
  compartments: readonly BoxCompartment[];
  /** Cells no compartment covers (a compartment was deleted through the API). */
  uncovered: readonly Cell[];
  /** A compartment (code, name or id) to start with chosen: the card's "Split" and "Merge with other cells" open the page with it. */
  initialCell?: string | null;
  /** The archived place (the box or one above it) that stops every change; the page says so on arrival. */
  archivedBy?: { name: string; href: string } | null;
};

/** A refusal or failure as a line: the sentence, and its way out as a link. */
function RefusalView({ line }: { line: RefusalLine | null }) {
  return (
    <div aria-live="polite" className="empty:hidden">
      {line && (
        <p
          role="alert"
          className="type-small m-0 flex flex-col items-start gap-1 font-semibold text-danger-text"
        >
          <span>{line.text}</span>
          {line.link && (
            <a
              href={line.link.href}
              className="type-button inline-flex min-h-11 items-center text-accent underline underline-offset-4"
            >
              {line.link.label}
            </a>
          )}
        </p>
      )}
    </div>
  );
}

function lineFor(
  failure: Failure | null,
  say: (refusal: Failure) => RefusalLine = gridRefusal,
): RefusalLine | null {
  return failure ? say(failure) : null;
}

/**
 * The grid page of an organiser box (design/screens.md M14): two taps on
 * opposite corners choose a rectangle, a strip says what is chosen, and the one
 * primary under the thumb says what will happen: Merge, Split or Add. Every
 * change saves at once and comes with Undo, in its toast and in a line that
 * stays on the page. Two or more compartments holding parts ask first (the
 * merge sheet); a compartment holding parts asks where each part goes (the
 * split sheet). The Grid size card lives here too.
 */
export function GridTools({
  boxId,
  boxName,
  rows,
  cols,
  compartments,
  uncovered,
  initialCell,
  archivedBy = null,
}: GridToolsProps) {
  const toast = useToast();
  const router = useRouter();
  const cells = useMemo<GridCell[]>(
    () => [...compartments, ...uncovered.map(uncoveredCell)],
    [compartments, uncovered],
  );
  const [rect, setRect] = useState<Span | null>(() => {
    const wanted = initialCell?.trim().toUpperCase();
    const start = wanted
      ? compartments.find(
          (c) =>
            c.id === initialCell ||
            c.code?.toUpperCase() === wanted ||
            c.name.toUpperCase() === wanted,
        )
      : undefined;
    return start
      ? {
          rowIdx: start.rowIdx,
          colIdx: start.colIdx,
          rowSpan: start.rowSpan,
          colSpan: start.colSpan,
        }
      : null;
  });
  const [last, setLast] = useState<GridChange | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [splitSheet, setSplitSheet] = useState<{
    compartment: BoxCompartment;
    plan: SplitPlan;
  } | null>(null);
  const [resizeSheet, setResizeSheet] = useState<ResizePlan | null>(null);
  const stripRef = useRef<HTMLOutputElement>(null);
  const resizeButtonRef = useRef<HTMLDivElement>(null);
  const [rowsText, setRowsText] = useState(String(rows));
  const [colsText, setColsText] = useState(String(cols));
  const merge = useRunner();
  const split = useRunner();
  const plan = useRunner();
  const add = useRunner();
  const undo = useRunner();
  const resize = useRunner();
  const resizeAsk = useRunner();
  const resizeConfirm = useRunner();
  // A refusal of the plan or of the resize shows in the card; the sheet shows its own.
  const resizeFailure = resize.failure ?? resizeAsk.failure;

  // The card streams in after the page's root, so a size may have been typed
  // into its fields before this component hydrated, when no handler heard it.
  // The fields show what is typed, but the state still holds the size the page
  // was drawn with, and the next render would put that back. Once, on mount,
  // the state takes what the fields show.
  const sizeFormRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const fields = sizeFormRef.current?.elements;
    const typedRows = fields?.namedItem("rows");
    const typedCols = fields?.namedItem("cols");
    if (typedRows instanceof HTMLInputElement) setRowsText(typedRows.value);
    if (typedCols instanceof HTMLInputElement) setColsText(typedCols.value);
  }, []);
  // After an undo or a refresh the page has another size: show it. Only when
  // the size really changed: on mount the fields already show what they show.
  const shownSizeRef = useRef({ rows, cols });
  useEffect(() => {
    if (
      shownSizeRef.current.rows === rows &&
      shownSizeRef.current.cols === cols
    )
      return;
    shownSizeRef.current = { rows, cols };
    setRowsText(String(rows));
    setColsText(String(cols));
  }, [rows, cols]);
  // A box read again after a refused resize shows as it is now even when its
  // size is the one the fields had: they are set again, once.
  const rereadRef = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the compartments are new with every read of the box.
  useEffect(() => {
    if (!rereadRef.current) return;
    rereadRef.current = false;
    setRowsText(String(rows));
    setColsText(String(cols));
  }, [compartments]);

  // The box changed somewhere else since this page was read: the resize was
  // refused and changed nothing. Read the box again, so the map, Columns and
  // Rows show it as it is now (one read for each refusal: the failure is a new
  // object each time).
  const resizeFailed = resize.failure;
  useEffect(() => {
    if (!resizeFailed || !resizeChanged(resizeFailed)) return;
    rereadRef.current = true;
    setRect(null);
    router.refresh();
  }, [resizeFailed, router]);
  // The same for an Undo, which also drops its line: that change cannot be
  // taken back now. The toast of the change goes too (its Undo would be refused
  // again), and the keyboard's place moves to the strip, as after an Undo that
  // worked, because the line it was on is gone.
  const undoFailed = undo.failure;
  useEffect(() => {
    if (!undoFailed || !resizeChanged(undoFailed)) return;
    rereadRef.current = true;
    setLast(null);
    setRect(null);
    toast.dismiss();
    stripRef.current?.focus();
    router.refresh();
  }, [undoFailed, router, toast]);

  // A refusal whose sentence names compartments as they are now (an Undo of a
  // merge refused because a part changed; a resize or its question refused with
  // the used compartments listed): read the box again, once for each refusal,
  // so the map shows what the sentence names. Columns and Rows keep what was
  // typed (rereadRef stays false); the effect on [rows, cols] resets them only
  // if the size really changed. The sheets' own refusals do not read again.
  const undoRereads = undo.failure;
  useEffect(() => {
    if (!undoRereads || !rereadsBox(undoRereads)) return;
    router.refresh();
  }, [undoRereads, router]);
  useEffect(() => {
    if (!resizeFailure || !rereadsBox(resizeFailure)) return;
    router.refresh();
  }, [resizeFailure, router]);

  const choice = describeChoice(rect, cells);
  const chosenCompartments = choice.covered.filter(
    (c): c is BoxCompartment => !c.uncovered,
  );
  const busy = merge.pending || split.pending || plan.pending || add.pending;
  const refusal: RefusalLine | null =
    lineFor(undo.failure, undoLine) ??
    lineFor(merge.failure) ??
    lineFor(split.failure) ??
    lineFor(plan.failure) ??
    lineFor(add.failure);

  /** A refused Undo: the box changed since the page was read, or the merge's own words. */
  function undoLine(failure: Failure): RefusalLine {
    return resizeChanged(failure)
      ? { text: undoStaleText(boxName) }
      : undoRefusal(failure);
  }

  function clearFailures() {
    merge.clear();
    split.clear();
    plan.clear();
    add.clear();
    undo.clear();
  }

  function choose(cell: GridCell) {
    clearFailures();
    setRect((current) => tapCell(current, cell, cells));
  }

  /** Undoes the last change; the toast's Undo and the line's do the same. */
  function undoLast(entry: GridChange) {
    clearFailures();
    const call = undoCall(entry, boxId);
    const done = (message: string) => () => {
      setLast(null);
      setRect(null);
      // The Undo that was pressed (in the line or in the toast) goes away: keep
      // the keyboard's place on the page, at the strip, instead of losing it.
      stripRef.current?.focus();
      toast.show({ message });
    };
    if (call.action === "split") {
      undo.run(
        () => splitCompartment(call.input),
        done(undoneMergeToast(entry.kind === "merge" ? entry.names : [])),
      );
    } else if (call.action === "merge") {
      undo.run(
        () => mergeCompartments(call.input),
        done(undoneSplitToast(entry.kind === "split" ? entry.rangeText : "")),
      );
    } else {
      undo.run(() => resizeBox(call.input), done("Undone."));
    }
  }

  function remember(entry: GridChange, message: string) {
    setLast(entry);
    toast.show({
      message,
      action: { label: "Undo", onAction: () => undoLast(entry) },
    });
  }

  function doMerge() {
    if (!rect) return;
    const merged = rect;
    const covered = chosenCompartments;
    const range = spanName(merged);
    merge.run(
      () => mergeCompartments({ boxId, ...merged }),
      (made: MergeAnswer) => {
        setMergeOpen(false);
        // The new compartment stays chosen, so Split is under the thumb too.
        setRect(merged);
        remember(
          {
            kind: "merge",
            text: undoLineText("merged", range),
            compartmentId: made.undo.split.compartmentId,
            placements: made.undo.split.placements,
            names: covered.map((c) => c.name),
          },
          mergeToast(range, covered),
        );
      },
    );
  }

  function finishSplit(
    compartment: BoxCompartment,
    answer: SplitAnswer,
    rangeText: string,
  ) {
    setSplitSheet(null);
    setRect(null);
    const names = new Map(answer.cells.map((c) => [c.id, c.name]));
    const parts = new Map(
      compartment.items.map((i) => [
        i.itemId,
        { name: i.name, spec: i.spec, qty: i.qty },
      ]),
    );
    remember(
      {
        kind: "split",
        text: undoLineText("split", rangeText),
        rect: answer.undo.merge,
        rangeText,
      },
      splitToast(
        rangeText,
        {
          cells: answer.cells,
          restored: answer.restored,
          created: answer.created,
          moved: answer.moved,
          names,
          own: names.get(compartment.id),
        },
        parts,
      ),
    );
  }

  function doSplit(
    compartment: BoxCompartment,
    placements?: { itemId: string; cellId: string; qty: number }[],
  ) {
    split.run(
      () =>
        splitCompartment({
          compartmentId: compartment.id,
          ...(placements ? { placements } : {}),
        }),
      (answer: SplitAnswer) =>
        finishSplit(compartment, answer, compartment.name),
    );
  }

  function startMerge() {
    if (choice.holders.length >= 2) {
      clearFailures();
      setMergeOpen(true);
    } else doMerge();
  }

  function startSplit() {
    const only = chosenCompartments[0];
    if (!only) return;
    // Nothing in it: it splits at once. Parts in it: the sheet asks where each goes.
    if (only.items.length === 0) {
      doSplit(only);
      return;
    }
    plan.run(
      () => splitPlan({ compartmentId: only.id }),
      (found: SplitPlan) => {
        // Nothing to bring back (merged before cells were hidden): the parts
        // stay in the top-left cell, as they always did, and there is no choice.
        if (found.cells.length < 2) doSplit(only);
        else setSplitSheet({ compartment: only, plan: found });
      },
    );
  }

  /** After a resize: the grid page shows the new size; only a pure grow can be undone. */
  function finishResize(
    result: {
      added: number;
      removed: number;
      addedIds: string[];
      before: { rows: number; cols: number };
    },
    size: { rows: number; cols: number },
  ) {
    // The size the server found under its lock, not the one this page was drawn
    // with: a box made smaller elsewhere is undone to the size it really had.
    const before = result.before;
    setResizeSheet(null);
    setRect(null);
    const message = `Resized to ${size.cols} × ${size.rows}. Added ${result.added}, removed ${result.removed}.`;
    // Only a resize that removed nothing can be taken back: a removed cell's code is gone.
    if (result.removed === 0 && result.added > 0) {
      remember(
        {
          kind: "resize",
          text: `Undo: resized to ${size.cols} × ${size.rows}`,
          ...before,
          addedIds: result.addedIds,
        },
        message,
      );
    } else {
      setLast(null);
      toast.show({ message });
    }
  }

  /** The sheet's danger button: the resize, only if the same compartments still go. */
  function confirmResize(found: ResizePlan) {
    resizeConfirm.run(
      () =>
        resizeBox({
          id: boxId,
          rows: found.rows,
          cols: found.cols,
          expectRemoved: found.removes.map((c) => c.id),
        }),
      (result) => finishResize(result, found),
    );
  }

  function startAdd() {
    const only = choice.covered[0];
    if (!only?.uncovered) return;
    add.run(
      () => addCompartment({ boxId, rowIdx: only.rowIdx, colIdx: only.colIdx }),
      (made) => {
        setRect(null);
        toast.show({ message: `Added compartment ${made.name}.` });
      },
    );
  }

  const primaryAction = choice.action;
  const canAct =
    primaryAction !== "none" && primaryAction !== "blocked" && !archivedBy;
  const primaryIcon =
    primaryAction === "split" ? Split : primaryAction === "add" ? Plus : Merge;
  const busyLabel =
    primaryAction === "split"
      ? "Splitting…"
      : primaryAction === "add"
        ? "Adding…"
        : "Merging…";

  return (
    <div className="flex flex-col gap-4 lg:max-w-[720px]">
      <p className="type-small m-0 text-muted">
        Tap a cell, then the opposite corner, to choose a rectangle. Merge it
        into one compartment, or choose a merged one to split it. Every change
        is saved at once and can be undone.
      </p>

      {archivedBy && <RefusalView line={archivedLine(archivedBy)} />}

      <EditMap
        rows={rows}
        cols={cols}
        cells={cells}
        rect={rect}
        onTap={choose}
        onExtend={(cell) =>
          setRect((current) => growSelection(current, cell, cells))
        }
        onClear={() => setRect(null)}
        label={`${boxName} compartments, choosing`}
      />

      <output
        ref={stripRef}
        tabIndex={-1}
        aria-live="polite"
        className="type-small sticky bottom-[var(--action-bar-offset,0px)] z-10 box-border block rounded-md bg-inverse px-3 py-3 text-on-inverse lg:static"
      >
        {choice.strip}
      </output>

      {/* Fixed to the bottom on a phone (so where it stands here changes nothing); from 1024 px it is an inline row, directly under the strip. */}
      <ActionBar placement="flow" label="Merge or split actions">
        <Button
          size="lg"
          variant="secondary"
          disabled={rect === null}
          onClick={() => {
            clearFailures();
            setRect(null);
          }}
        >
          Clear
        </Button>
        <Button
          size="lg"
          variant="primary"
          icon={primaryIcon}
          disabled={!canAct}
          busy={busy}
          busyLabel={busyLabel}
          onClick={() => {
            if (primaryAction === "merge") startMerge();
            else if (primaryAction === "split") startSplit();
            else if (primaryAction === "add") startAdd();
          }}
        >
          {choice.label}
        </Button>
      </ActionBar>

      {last && (
        <UndoLine
          text={last.text}
          busy={undo.pending}
          onUndo={() => undoLast(last)}
        />
      )}

      <RefusalView line={refusal} />

      <Card eyebrow="Grid size" headingLevel={2}>
        <form
          ref={sizeFormRef}
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            // An archived box changes nothing: the line above says what to do.
            if (archivedBy) return;
            resizeAsk.clear();
            resize.clear();
            const wanted = { rows: Number(rowsText), cols: Number(colsText) };
            // Every resize says which compartments it expects to go. Growing, or
            // no change: none, so nothing is asked; if the box has changed
            // since this page was read and the resize would remove some, the
            // server refuses and the page reads the box again.
            if (!resizeShrinks({ rows, cols }, wanted)) {
              resize.run(
                () => resizeBox({ id: boxId, ...wanted, expectRemoved: [] }),
                (result) => finishResize(result, wanted),
              );
              return;
            }
            // Shrinking: the server says what would go before anything does.
            resizeAsk.run(
              () => resizePlan({ id: boxId, ...wanted }),
              (found: ResizePlan) => {
                if (found.removes.length === 0) {
                  resize.run(
                    () =>
                      resizeBox({ id: boxId, ...wanted, expectRemoved: [] }),
                    (result) => finishResize(result, wanted),
                  );
                } else {
                  resizeConfirm.clear();
                  // Enter in a field submits from the field: the sheet gives focus
                  // back to where it was, which must be the button.
                  resizeButtonRef.current?.querySelector("button")?.focus();
                  setResizeSheet(found);
                }
              },
            );
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <TextField
              label="Columns"
              name="cols"
              type="number"
              inputMode="numeric"
              min={GRID_LIMITS.minCols}
              max={GRID_LIMITS.maxCols}
              value={colsText}
              onChange={(event) => setColsText(event.target.value)}
              error={resizeFailure?.fields.cols}
            />
            <TextField
              label="Rows"
              name="rows"
              type="number"
              inputMode="numeric"
              min={GRID_LIMITS.minRows}
              max={GRID_LIMITS.maxRows}
              value={rowsText}
              onChange={(event) => setRowsText(event.target.value)}
              error={resizeFailure?.fields.rows}
            />
          </div>
          <p className="type-small m-0 text-muted">{RESIZE_HELP}</p>
          {resizeFailure &&
            !resizeFailure.fields.cols &&
            !resizeFailure.fields.rows && (
              <p
                role="alert"
                className="type-small m-0 font-semibold text-danger-text"
              >
                {resizeChanged(resizeFailure)
                  ? resizeStaleText(boxName)
                  : resizeRefusal(resizeFailure)}
              </p>
            )}
          <div ref={resizeButtonRef}>
            <Button
              type="submit"
              busy={resize.pending || resizeAsk.pending}
              busyLabel="Resizing…"
              disabled={Boolean(archivedBy)}
            >
              Resize grid
            </Button>
          </div>
        </form>
      </Card>

      <MergeSheet
        open={mergeOpen}
        onClose={() => setMergeOpen(false)}
        onConfirm={doMerge}
        busy={merge.pending}
        range={rect ? spanName(rect) : ""}
        holders={choice.holders}
        error={
          mergeOpen && merge.failure ? gridRefusal(merge.failure).text : null
        }
      />
      <ResizeSheet
        open={resizeSheet !== null}
        onClose={() => setResizeSheet(null)}
        onConfirm={() => resizeSheet && confirmResize(resizeSheet)}
        busy={resizeConfirm.pending}
        boxName={boxName}
        plan={resizeSheet}
        error={
          resizeSheet && resizeConfirm.failure
            ? resizeRefusal(resizeConfirm.failure)
            : null
        }
      />
      <SplitSheet
        open={splitSheet !== null}
        onClose={() => setSplitSheet(null)}
        onConfirm={(placements) =>
          splitSheet && doSplit(splitSheet.compartment, placements)
        }
        busy={split.pending}
        range={splitSheet?.compartment.name ?? ""}
        compartment={splitSheet?.compartment ?? { name: "", items: [] }}
        plan={splitSheet?.plan ?? null}
        error={
          splitSheet && split.failure
            ? splitSheetRefusal(split.failure).text
            : null
        }
      />
    </div>
  );
}
