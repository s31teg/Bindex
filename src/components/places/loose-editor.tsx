"use client";

import { Plus, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { saveLooseListAction } from "@/app/(app)/places/loose-actions";
import {
  BottomSheet,
  Button,
  Checkbox,
  Icon,
  TextField,
} from "@/components/ui";
import type { LooseNote } from "@/lib/loose";
import {
  addTyped,
  type EditorRow,
  editorRows,
  overLimit,
  tickedCount,
  toggleRow,
} from "./loose-model";
import { submitList } from "./loose-save";
import {
  ADD_HELP,
  ADD_LABEL,
  ALREADY_THERE,
  CONFLICT_NOTICE,
  EDITOR_EMPTY,
  EDITOR_LEGEND,
  editorDescription,
  editorTitle,
  LINE_TOO_LONG,
  LIST_FULL,
  noteSentence,
  untickToSave,
} from "./loose-words";

/** What the checklist opens with: the list as it was read, and the waiting suggestion when there is one. */
export type EditorSession = {
  /** A new number each time the sheet opens, so its rows start again. */
  id: number;
  mode: "type" | "edit" | "review";
  lines: string[];
  rev: number;
  /** The reading the sheet shows: its names are rows, its note is a sentence. */
  suggestion: { names: string[]; note: LooseNote | null } | null;
  /**
   * The `at` of the waiting suggestion this list is made from, sent with Save
   * list so the suggestion goes. Also set when it named nothing and the owner
   * types the list instead.
   */
  reviewed: string | null;
};

export type LooseEditorProps = {
  open: boolean;
  session: EditorSession;
  placeId: string;
  placeName: string;
  onClose: () => void;
  /** The list was saved: `empty` when nothing was ticked. */
  onSaved: (empty: boolean) => void;
};

type Notice = "already" | "full" | { tooLong: string } | null;

function initial(session: EditorSession) {
  return {
    rows: editorRows(session.lines, session.suggestion),
    rev: session.rev,
    text: "",
    notice: null as Notice,
    conflict: false,
    error: null as string | null,
  };
}

/**
 * M24, the checklist sheet "What is in Bin 4": ticked means on the list after
 * Save list, and nothing changes before. Claude's names arrive ticked and
 * captioned "New", so leaving one out is one tap. "Add a thing" takes several
 * names split by commas or new lines and ticks a name that is already a row.
 * Save sends the ticked rows in order with the `rev` the sheet opened with and,
 * when it showed a suggestion, the suggestion's `at`; on a 409 the sheet stays
 * open with its ticks and the next Save uses the `rev` the answer carries.
 */
export function LooseEditor({
  open,
  session,
  placeId,
  placeName,
  onClose,
  onSaved,
}: LooseEditorProps) {
  const [state, setState] = useState(() => initial(session));
  const [seen, setSeen] = useState(session.id);
  const [busy, setBusy] = useState(false);
  const fieldBox = useRef<HTMLDivElement>(null);
  const focusField = () => fieldBox.current?.querySelector("input")?.focus();
  // A sheet that opens again starts from the list it is given.
  if (seen !== session.id) {
    setSeen(session.id);
    setState(initial(session));
  }

  // "Type a list" opens with the field focused (the shell puts focus on the title first).
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the sheet opens
  useEffect(() => {
    if (open && session.mode === "type") focusField();
  }, [open, session.id]);

  const { rows, text, notice, conflict, error } = state;
  const ticked = tickedCount(rows);
  const over = overLimit(rows);
  const empty = ticked === 0;

  function add() {
    if (text.trim() === "") return;
    const result = addTyped(rows, text);
    setState({
      ...state,
      rows: result.rows,
      text: result.tooLong ? text : "",
      notice: result.tooLong
        ? { tooLong: result.tooLong }
        : result.full
          ? "full"
          : result.already
            ? "already"
            : null,
    });
    focusField();
  }

  async function save() {
    if (busy || over > 0) return;
    setBusy(true);
    setState((s) => ({ ...s, error: null, conflict: false }));
    const outcome = await submitList(saveLooseListAction, {
      placeId,
      rows,
      rev: state.rev,
      reviewed: session.reviewed,
    });
    setBusy(false);
    if (outcome.kind === "saved") {
      onSaved(outcome.empty);
    } else if (outcome.kind === "conflict") {
      setState((s) => ({ ...s, rev: outcome.rev, conflict: true }));
    } else {
      setState((s) => ({ ...s, error: outcome.message }));
    }
  }

  const suggestion = session.suggestion;
  const note = suggestion?.note ? noteSentence(suggestion.note) : null;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={editorTitle(placeName)}
      description={editorDescription(
        suggestion ? suggestion.names.length : null,
      )}
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="lg"
            busy={busy}
            busyLabel="Saving…"
            disabled={over > 0}
            onClick={() => void save()}
          >
            {empty ? "Save empty list" : "Save list"}
          </Button>
        </>
      }
    >
      {note && <p className="type-small m-0 text-muted">{note}</p>}
      <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
        <legend className="type-caps-label mb-1 p-0 text-muted">
          {EDITOR_LEGEND}
        </legend>
        {rows.length === 0 ? (
          <p className="type-small m-0 text-muted">{EDITOR_EMPTY}</p>
        ) : (
          rows.map((row: EditorRow) => (
            <Checkbox
              key={row.key}
              checked={row.ticked}
              onChange={() =>
                setState((s) => ({ ...s, rows: toggleRow(s.rows, row.key) }))
              }
            >
              <span className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {row.text}
                </span>
                {row.caption && (
                  <span className="type-caption flex-none text-muted">
                    {row.caption}
                  </span>
                )}
              </span>
            </Checkbox>
          ))
        )}
      </fieldset>
      {over > 0 && (
        <p className="type-small m-0 text-ink">{untickToSave(over)}</p>
      )}
      <div ref={fieldBox} className="flex items-start gap-2">
        <TextField
          label={ADD_LABEL}
          value={text}
          enterKeyHint="done"
          autoCapitalize="sentences"
          autoComplete="off"
          wrapperClassName="min-w-0 flex-1"
          help={ADD_HELP}
          onChange={(event) =>
            setState((s) => ({ ...s, text: event.target.value, notice: null }))
          }
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        {/* The label (20 px) and its gap (8 px) sit above the 48 px field: the 44 px button is centred on the field. */}
        <Button icon={Plus} className="mt-[30px]" onClick={add}>
          Add
        </Button>
      </div>
      {notice && (
        <output className="type-small m-0 block text-ink">
          {notice === "already"
            ? ALREADY_THERE
            : notice === "full"
              ? LIST_FULL
              : LINE_TOO_LONG(notice.tooLong)}
        </output>
      )}
      {conflict && (
        <p
          role="alert"
          className="type-small m-0 flex items-start gap-2 font-semibold text-danger-text"
        >
          <Icon icon={TriangleAlert} size={16} className="mt-0.5" />
          <span className="min-w-0">{CONFLICT_NOTICE}</span>
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="type-small m-0 flex items-start gap-2 font-semibold text-danger-text"
        >
          <Icon icon={TriangleAlert} size={16} className="mt-0.5" />
          <span className="min-w-0">{error}</span>
        </p>
      )}
    </BottomSheet>
  );
}
