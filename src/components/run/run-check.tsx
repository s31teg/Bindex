"use client";

import { useId, useState } from "react";
import { ActionBar } from "@/components/action-bar";
import { ResultNote } from "@/components/printing/note";
import { Button } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import type { Placing, RunLine } from "@/lib/item-run";
import type { PlaceOption } from "@/lib/place-options";
import { formatSpec } from "@/lib/spec";
import {
  blockingIssue,
  checkIntro,
  FIELD_NOTE,
  issueCanShare,
  issueSentence,
  NO_PLACE_LINE,
  quantityText,
  REFUSED_NOTE,
  type RunAction,
  type RunState,
} from "./run-model";

/** Where a line goes, in the words of its row: a compartment, a place, or the sentence about no place. */
export function lineWhere(
  line: RunLine,
  placing: Placing,
  place: PlaceOption | null,
  compartmentNames: Readonly<Record<string, string>>,
): { text: string; placed: boolean } {
  if (place === null) return { text: NO_PLACE_LINE, placed: false };
  if (place.gridKind === null) return { text: place.name, placed: true };
  const at = placing.placed[line.key];
  if (!at) return { text: NO_PLACE_LINE, placed: false };
  return {
    text:
      compartmentNames[at.locationId] ??
      (place.gridKind === "bins" ? "a bin" : "a compartment"),
    placed: true,
  };
}

function QuantityField({
  line,
  value,
  onChange,
}: {
  line: RunLine;
  value: string;
  onChange: (text: string) => void;
}) {
  return (
    <input
      value={value}
      inputMode="numeric"
      autoComplete="off"
      aria-label={`Quantity of ${line.label}`}
      onChange={(event) => onChange(event.target.value)}
      onFocus={(event) => event.target.select()}
      className="type-code box-border h-11 w-20 flex-none rounded-md border border-wall bg-surface px-2 text-right text-[16px] text-ink"
    />
  );
}

/**
 * Step 4: check and add. One row for each new item with the field for how
 * many there are (0 means it lives there, empty), the sentences of what the
 * server refused with their ways out, and the Add button. The label is never
 * printed here.
 */
export function RunCheck({
  lines,
  state,
  placing,
  place,
  busy,
  addBlocked,
  dispatch,
  onAdd,
  onBack,
  onChooseAgain,
}: {
  lines: readonly RunLine[];
  state: RunState;
  placing: Placing;
  place: PlaceOption | null;
  busy: boolean;
  /** A refused place that cannot be shared into: Add waits for "Choose again". */
  addBlocked: boolean;
  dispatch: (action: RunAction) => void;
  onAdd: () => void;
  onBack: () => void;
  /** Back to step 3 with the line waiting again. */
  onChooseAgain: (key: string) => void;
}) {
  const allId = useId();
  const sentenceId = useId();
  const [all, setAll] = useState("");
  const where = lines.map((line) =>
    lineWhere(line, placing, place, state.compartmentNames),
  );
  const anyPlaced = where.some((w) => w.placed);
  const placeName = anyPlaced && place ? place.name : null;
  const issueOf = new Map(
    state.issues.map((entry) => [entry.key, entry.issue]),
  );
  const refused = state.issues.length > 0;
  const blocking = blockingIssue(state.issues);
  const notAccepted = Object.keys(state.fieldErrors).length > 0;

  return (
    <>
      <div className="flex flex-col gap-4 pb-4">
        <p className="type-body m-0">
          {checkIntro(lines.length, placeName, anyPlaced)}
        </p>
        {anyPlaced && (
          <div className="flex items-end gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <label htmlFor={allId} className="type-small-strong">
                Starting quantity for all
              </label>
              <input
                id={allId}
                value={all}
                inputMode="numeric"
                autoComplete="off"
                onChange={(event) => setAll(quantityText(event.target.value))}
                className="type-code box-border h-11 w-full rounded-md border border-wall bg-surface px-3 text-[16px] text-ink"
              />
            </div>
            <Button
              variant="secondary"
              onClick={() =>
                dispatch({
                  type: "quantity-all",
                  keys: lines
                    .filter((_, index) => where[index]?.placed)
                    .map((line) => line.key),
                  text: all,
                })
              }
            >
              Set
            </Button>
          </div>
        )}
        <ul
          aria-label="New items"
          className="m-0 box-border flex w-full list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-wall bg-surface p-0 text-ink"
        >
          {lines.map((line, index) => {
            const here = where[index];
            const issue = issueOf.get(line.key);
            const fieldError = state.fieldErrors[line.key];
            const placeName = issue
              ? issue.code === "place_gone"
                ? (state.compartmentNames[issue.place] ?? issue.place)
                : issue.place
              : "";
            return (
              <li
                key={line.key}
                className={cx(
                  "m-0 flex min-h-16 flex-col justify-center gap-2 px-4 py-3",
                  (issue || fieldError) && "bg-surface-2",
                )}
              >
                <div className="flex items-center gap-3">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="type-body-strong break-words">
                      {line.name}
                    </span>
                    <span className="type-spec break-words text-muted">
                      {formatSpec(line.short)} · {here?.text}
                    </span>
                  </div>
                  {here?.placed && (
                    <QuantityField
                      line={line}
                      value={state.quantities[line.key] ?? "0"}
                      onChange={(text) =>
                        dispatch({ type: "quantity", key: line.key, text })
                      }
                    />
                  )}
                </div>
                {issue && (
                  <div className="flex flex-col items-start gap-2">
                    <p
                      role="alert"
                      id={blocking?.key === line.key ? sentenceId : undefined}
                      className="type-small m-0 font-semibold text-danger-text"
                    >
                      {issueSentence(issue, placeName)}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {issueCanShare(issue) && (
                        <Button
                          variant="secondary"
                          onClick={() => {
                            dispatch({
                              type: "placing",
                              action: { type: "share", key: line.key },
                              queue: lines.map((l) => l.key),
                            });
                            dispatch({ type: "fixed", key: line.key });
                          }}
                        >
                          Put it there too
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        onClick={() => onChooseAgain(line.key)}
                      >
                        Choose again
                      </Button>
                    </div>
                  </div>
                )}
                {fieldError && (
                  <p
                    role="alert"
                    className="type-small m-0 font-semibold text-danger-text"
                  >
                    {fieldError}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
        <p className="type-small m-0 text-muted">
          Labels are not printed here. Open an item afterwards to print its
          label.
        </p>
        {(refused || notAccepted || state.note) && (
          <ResultNote
            note={{
              tone: "fail",
              text: refused
                ? REFUSED_NOTE
                : notAccepted
                  ? FIELD_NOTE
                  : (state.note ?? ""),
            }}
          />
        )}
      </div>
      <ActionBar placement="flow" label="Step 4 actions">
        <Button size="lg" variant="secondary" onClick={onBack}>
          Back
        </Button>
        <Button
          size="lg"
          variant="primary"
          busy={busy}
          busyLabel="Adding…"
          disabled={addBlocked}
          aria-describedby={addBlocked ? sentenceId : undefined}
          onClick={onAdd}
        >
          {`Add ${lines.length} ${lines.length === 1 ? "item" : "items"}`}
        </Button>
      </ActionBar>
    </>
  );
}
