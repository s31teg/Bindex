"use client";

import { Check } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { ActionBar } from "@/components/action-bar";
import { PartPicture } from "@/components/part-picture";
import {
  BottomSheet,
  Button,
  ChoiceChips,
  Icon,
  Skeleton,
  TextField,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { controlClasses } from "@/components/ui/field";
import type { NameSource } from "@/lib/item-run";
import {
  addRow,
  cellLabels,
  defaultMaterial,
  defaultName,
  lineSpec,
  nameGroupOf,
  type RunKindId,
  type RunLine,
  type TickGrid,
} from "@/lib/item-run";
import {
  changeQuestion,
  changeSplit,
  groupLabel,
  type LineProblems,
  nameProblem,
  RETRIED_NOTE,
  RUN_FULL,
  type RunAction,
  type RunState,
  type SplitControl,
  sourceLine,
} from "./run-model";

/** The 40 px picture in a column head. */
const HEAD_PICTURE = { width: 40, height: 40 } as const;

/** What "Add a length" and the like ask for, by kind (4.10); null where a kind has no such field. */
export function addField(
  kind: RunKindId,
  split: { type?: string },
): {
  label: string;
  unit: string | null;
  placeholder: string;
  numeric: boolean;
} | null {
  switch (kind) {
    case "machine-screw":
      return {
        label: "Add a length",
        unit: "mm",
        placeholder: "14",
        numeric: true,
      };
    case "nut":
    case "washer":
      return {
        label: "Add a thread",
        unit: null,
        placeholder: "M12",
        numeric: false,
      };
    case "insert":
      return {
        label: "Add a size",
        unit: null,
        placeholder: "M3×5×4",
        numeric: false,
      };
    case "ferrule":
      return {
        label: "Add a size",
        unit: "mm²",
        placeholder: "0.75",
        numeric: false,
      };
    case "crimp-terminal":
      if (split.type === "butt") return null;
      if (split.type === "female" || split.type === "male") {
        return {
          label: "Add a tab",
          unit: "mm",
          placeholder: "6.3",
          numeric: false,
        };
      }
      return {
        label: "Add a stud",
        unit: null,
        placeholder: "M4",
        numeric: false,
      };
    default:
      return null;
  }
}

export type GridView =
  | { status: "loading" }
  | { status: "error" }
  | {
      status: "ready";
      grid: TickGrid;
      /** The names the rule proposes, by group. */
      proposed: Record<
        string,
        { name: string; source: NameSource; from?: string }
      >;
      /** The groups of the ticked lines, in order. */
      groups: string[];
      problems: LineProblems;
      lines: RunLine[];
    };

/** The box a person ticks: a 44 px target with a 20 px box inside, ink and a check when ticked. */
function TickBox({
  label,
  ticked,
  onToggle,
}: {
  label: string;
  ticked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={ticked}
      aria-label={`${label}, ${ticked ? "ticked" : "not ticked"}`}
      onClick={onToggle}
      className="mx-auto flex size-11 items-center justify-center border-0 bg-transparent p-0 text-ink active:bg-surface-2"
    >
      <span
        aria-hidden="true"
        className={cx(
          "box-border flex size-5 items-center justify-center rounded-[3px] border-2",
          ticked
            ? "border-inverse bg-inverse text-on-inverse"
            : "border-wall bg-surface",
        )}
      >
        {ticked && <Icon icon={Check} size={16} />}
      </span>
    </button>
  );
}

/** One column head: the picture of a sample part (where Bindex draws one), the label, and the spoken name. */
function ColumnHead({ grid, col }: { grid: TickGrid; col: number }) {
  const axis = grid.cols[col];
  const row = grid.rows[0];
  if (!axis) return null;
  const group = nameGroupOf(grid.kind, row?.key ?? "", axis.key);
  const sample = {
    name: defaultName(grid.kind, grid.split, group),
    spec: row
      ? lineSpec(grid.kind, grid.split, row.key, axis.key, row.label)
      : null,
    material: defaultMaterial(grid.kind, grid.split),
  };
  return (
    <th
      scope="col"
      className="h-11 min-w-14 border-b border-line px-1 pt-2 pb-1 align-bottom font-normal text-ink"
    >
      <span className="flex flex-col items-center gap-1">
        <PartPicture
          name={sample.name}
          spec={sample.spec}
          material={sample.material}
          kind="part"
          slot={HEAD_PICTURE}
        />
        <span aria-hidden="true" className="type-small-strong">
          {axis.label}
        </span>
        <span className="sr-only">{axis.spoken}</span>
      </span>
    </th>
  );
}

/**
 * The tick grid, shaped like the variant table: the owner's rows and the
 * everyday sizes down the side, the kind's columns across, a box to tick in
 * every free cell, a number where the owner already has one, and an "All" row.
 */
function TickTable({
  grid,
  ticked,
  dispatch,
}: {
  grid: TickGrid;
  ticked: ReadonlySet<string>;
  dispatch: (action: RunAction) => void;
}) {
  const labels = cellLabels(grid);
  const scrolls = grid.cols.length > 5;
  return (
    <div className="flex flex-col gap-2">
      <div className="relative overflow-x-auto overscroll-x-contain rounded-lg border border-wall bg-surface">
        <table className="w-full border-separate border-spacing-0 text-ink">
          <caption className="sr-only">
            Sizes to tick for this kind and split
          </caption>
          <thead>
            <tr>
              <td className="sticky left-0 z-10 w-1 border-r border-b border-line border-r-wall bg-surface">
                <span className="type-small-strong block px-2 text-right">
                  {grid.kind === "machine-screw" ? `${grid.split.thread}×` : ""}
                </span>
              </td>
              {grid.cols.map((col, c) => (
                <ColumnHead key={col.key} grid={grid} col={c} />
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.rows.map((row, r) => (
              <tr key={row.key}>
                <th
                  scope="row"
                  className="type-code sticky left-0 z-10 w-1 min-w-14 whitespace-nowrap border-r border-b border-line border-r-wall bg-surface px-2 text-right font-normal"
                >
                  <span aria-hidden="true" className="block">
                    {row.label}
                  </span>
                  {row.sub && (
                    <span aria-hidden="true" className="block">
                      {row.sub}
                    </span>
                  )}
                  <span className="sr-only">{row.spoken}</span>
                </th>
                {grid.cells[r]?.map((cell, c) => {
                  const label = labels.get(cell.key) ?? cell.key;
                  return (
                    <td
                      key={cell.key}
                      className="min-h-13 border-b border-line p-0 text-center"
                    >
                      {cell.state === "free" ? (
                        <TickBox
                          label={label}
                          ticked={ticked.has(cell.key)}
                          onToggle={() =>
                            dispatch({ type: "tick", key: cell.key, grid })
                          }
                        />
                      ) : cell.state === "have" ? (
                        <span
                          role="img"
                          aria-label={`${label}, you have ${cell.have?.quantity ?? 0}`}
                          className="type-qty-sm flex min-h-13 items-center justify-center"
                        >
                          {cell.have?.quantity ?? 0}
                        </span>
                      ) : (
                        <span
                          role="img"
                          aria-label={`${row.spoken}, ${grid.cols[c]?.spoken}, not offered`}
                          className="type-spec flex min-h-13 items-center justify-center text-muted"
                        >
                          –
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <th
                scope="row"
                className="type-small-strong sticky left-0 z-10 w-1 min-w-14 whitespace-nowrap border-r border-line border-r-wall bg-surface px-2 text-right"
              >
                <span aria-hidden="true">All</span>
                <span className="sr-only">Whole column</span>
              </th>
              {grid.cols.map((col, c) => {
                const free = grid.cells.flatMap((row) =>
                  row[c]?.state === "free" ? [row[c]?.key as string] : [],
                );
                const all = free.length > 0 && free.every((k) => ticked.has(k));
                return (
                  <td key={col.key} className="p-0 text-center">
                    <button
                      type="button"
                      disabled={free.length === 0}
                      aria-label={`${all ? "Untick" : "Tick"} all ${col.spoken}`}
                      onClick={() =>
                        dispatch({ type: "tick-column", col: c, grid })
                      }
                      className="type-button mx-auto flex min-h-11 min-w-11 items-center justify-center rounded-md border-0 bg-transparent px-2 text-ink underline underline-offset-4 active:bg-surface-2 disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
                    >
                      All
                    </button>
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
      {scrolls && (
        <p className="type-small m-0 text-muted lg:hidden">
          Swipe sideways for more columns.
        </p>
      )}
    </div>
  );
}

/** "Add a length [ ] mm [Add]": a row for a size that is not offered. */
function AddRowField({
  kind,
  grid,
  added,
  dispatch,
}: {
  kind: RunKindId;
  grid: TickGrid;
  added: readonly string[];
  dispatch: (action: RunAction) => void;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const field = addField(kind, grid.split);
  if (!field) return null;

  function submit(event: FormEvent) {
    event.preventDefault();
    const result = addRow(kind, grid.split, text);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    if (!added.includes(result.rowKey)) {
      dispatch({ type: "add-row", rowKey: result.rowKey });
    }
    setText("");
    setError(null);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2" noValidate>
      <label htmlFor={id} className="type-small-strong">
        {field.label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
          }}
          inputMode={field.numeric ? "numeric" : "text"}
          enterKeyHint="done"
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          placeholder={field.placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={cx(
            controlClasses(Boolean(error), false),
            "h-12 min-w-0 flex-1",
          )}
        />
        {field.unit && (
          <span className="type-body flex-none text-muted">{field.unit}</span>
        )}
        <Button type="submit" variant="secondary">
          Add
        </Button>
      </div>
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="type-caption m-0 font-semibold text-danger-text"
        >
          {error}
        </p>
      )}
    </form>
  );
}

/** One name group: its words, the name, [Change], and the line that says where the name came from. */
function NameRow({
  grid,
  group,
  proposed,
  edit,
  problem,
  dispatch,
}: {
  grid: TickGrid;
  group: string;
  proposed: { name: string; source: NameSource; from?: string };
  edit: string | undefined;
  problem: string | null;
  dispatch: (action: RunAction) => void;
}) {
  const [open, setOpen] = useState(false);
  const label = groupLabel(grid, group);
  const name = edit?.trim() ? edit.trim() : proposed.name;
  const source = sourceLine(proposed, Boolean(edit?.trim()));
  return (
    <div className="flex flex-col gap-1">
      <div className="flex min-h-11 items-center gap-3">
        <span className="type-caps-label w-16 flex-none text-muted">
          {label}
        </span>
        <span className="type-body min-w-0 flex-1 break-words">{name}</span>
        <Button
          variant="secondary"
          aria-expanded={open}
          aria-label={`${open ? "Done with" : "Change"} the name for ${label}`}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Done" : "Change"}
        </Button>
      </div>
      {open && (
        <TextField
          label={`Name for ${label}`}
          value={edit ?? proposed.name}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(event) =>
            dispatch({ type: "name", group, text: event.target.value })
          }
        />
      )}
      {source && <p className="type-small m-0 text-muted">{source}</p>}
      {problem && (
        <p
          role="alert"
          className="type-caption m-0 font-semibold text-danger-text"
        >
          {problem}
        </p>
      )}
    </div>
  );
}

/**
 * Step 2: which sizes. The chips that choose a split, the tick grid, a row to
 * add a size that is not offered, the names the new lines get and the
 * material. "Next" is disabled while nothing is ticked and while a name or the
 * material would make a line read as another size.
 */
export function RunWhich({
  kind,
  controls,
  gridView,
  state,
  dispatch,
  onRetry,
  onBack,
  onNext,
  onCheck,
}: {
  kind: RunKindId;
  /** The chips; empty before the grid is loaded and for the kinds with none. */
  controls: SplitControl[];
  gridView: GridView;
  state: RunState;
  dispatch: (action: RunAction) => void;
  onRetry: () => void;
  onBack: () => void;
  onNext: () => void;
  /** Straight to step 4 (after a lost answer). */
  onCheck: () => void;
}) {
  const [asking, setAsking] = useState<{
    control: SplitControl;
    value: string;
    label: string;
  } | null>(null);
  const ready = gridView.status === "ready" ? gridView : null;
  const count = ready ? ready.lines.length : 0;
  const blocked =
    ready !== null &&
    (Object.keys(ready.problems.names).length > 0 ||
      ready.problems.material !== null);

  function choose(control: SplitControl, value: string) {
    if (value === control.value) return;
    const label =
      control.options.find((option) => option.value === value)?.label ?? value;
    if (ready && state.ticked.size > 0) {
      setAsking({ control, value, label });
      return;
    }
    apply(control, value);
  }

  function apply(control: SplitControl, value: string) {
    if (!ready) return;
    dispatch({
      type: "split",
      split: changeSplit(ready.grid.split, control.id, value),
    });
  }

  const keepLabel = asking
    ? (asking.control.options.find(
        (option) => option.value === asking.control.value,
      )?.label ?? asking.control.value)
    : "";
  const question = asking
    ? changeQuestion(asking.label, state.ticked.size)
    : null;

  if (state.retried) {
    // An Add got no answer: nothing here changes until an answer comes.
    return (
      <>
        <div className="flex flex-col gap-4 pb-4">
          <output className="type-body m-0 block">{RETRIED_NOTE}</output>
        </div>
        <ActionBar placement="flow" label="Step 2 actions">
          <Button size="lg" variant="secondary" onClick={onBack}>
            Back
          </Button>
          <Button size="lg" variant="primary" onClick={onCheck}>
            Check and add
          </Button>
        </ActionBar>
      </>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-4 pb-4">
        {controls.map((control) => (
          <div key={control.id} className="flex flex-col gap-1">
            <span aria-hidden="true" className="type-small-strong">
              {control.label}
            </span>
            <ChoiceChips
              label={control.label}
              value={control.value}
              items={control.options}
              onChange={(value) => choose(control, value)}
            />
          </div>
        ))}
        <p className="type-small m-0 text-muted">
          Tick the sizes to add. A number shows one already in Bindex, with its
          count.
        </p>

        {gridView.status === "loading" && <Skeleton className="h-72 w-full" />}
        {gridView.status === "error" && (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="type-small m-0 font-semibold text-danger-text">
              The sizes could not be loaded.
            </p>
            <Button variant="secondary" onClick={onRetry}>
              Try again
            </Button>
          </div>
        )}
        {ready && (
          <>
            <TickTable
              grid={ready.grid}
              ticked={state.ticked}
              dispatch={dispatch}
            />
            <AddRowField
              key={`${kind}|${JSON.stringify(ready.grid.split)}`}
              kind={kind}
              grid={ready.grid}
              added={state.added}
              dispatch={dispatch}
            />
            {ready.groups.length > 0 && (
              <section className="flex flex-col gap-3" aria-label="Names">
                <h2 className="type-h3 m-0">Names</h2>
                {ready.groups.map((group) => {
                  const proposed = ready.proposed[group];
                  if (!proposed) return null;
                  const problem = ready.problems.names[group];
                  return (
                    <NameRow
                      key={group}
                      grid={ready.grid}
                      group={group}
                      proposed={proposed}
                      edit={state.nameEdits[group]}
                      problem={problem ? nameProblem(problem) : null}
                      dispatch={dispatch}
                    />
                  );
                })}
              </section>
            )}
            <TextField
              label="Material (optional)"
              value={state.material}
              autoComplete="off"
              enterKeyHint="done"
              error={ready.problems.material?.sentence}
              onChange={(event) =>
                dispatch({ type: "material", text: event.target.value })
              }
            />
            {count === 0 && (
              <p className="type-small m-0 text-muted">
                Tick at least one size.
              </p>
            )}
            {state.ticked.size >= 48 && (
              <p className="type-small m-0 text-muted">{RUN_FULL}</p>
            )}
          </>
        )}
      </div>
      <ActionBar placement="flow" label="Step 2 actions">
        <Button size="lg" variant="secondary" onClick={onBack}>
          Back
        </Button>
        <Button
          size="lg"
          variant="primary"
          disabled={count === 0 || blocked}
          onClick={onNext}
        >
          {count > 0 ? `Next: ${count} ticked` : "Next"}
        </Button>
      </ActionBar>
      <BottomSheet
        open={asking !== null}
        onClose={() => setAsking(null)}
        title={question?.title ?? ""}
        description={question?.description}
        footer={
          <>
            <Button
              variant="secondary"
              size="lg"
              onClick={() => {
                if (asking) apply(asking.control, asking.value);
                setAsking(null);
              }}
            >
              Change
            </Button>
            <Button variant="primary" size="lg" onClick={() => setAsking(null)}>
              Keep {keepLabel}
            </Button>
          </>
        }
      />
    </>
  );
}
