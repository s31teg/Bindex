"use client";

import { useRef, useState } from "react";
import { type Note, ResultNote } from "@/components/printing/note";
import { useBusyNote } from "@/components/printing/use-busy-note";
import { Button, Card, TextField } from "@/components/ui";
import {
  DEFAULT_MIN_QTY_ERROR,
  DEFAULT_MIN_QTY_HELP,
  entryIs,
  type LowPreview,
  parseDefaultMinimum,
  previewSentence,
} from "@/lib/default-minimum";
import { saveDefaultMinimumAction } from "./actions";

/**
 * The card, drawn from what it is given: the text in the field, the stored
 * number, what the server counted and the state of a save. It keeps no state,
 * so every state of recipe 7.39 can be drawn on its own.
 *
 * The preview sits directly under the field, ahead of the help, as the first
 * line of the field's own description: on a 320 px phone with the number pad
 * open the help alone is four lines, and a preview drawn after it would sit
 * under the pad. A field that is not valid shows its error in the place of
 * both, so the preview is then absent, as the recipe says (no preview).
 */
export function DefaultMinimumView({
  text,
  onTextChange,
  stored,
  preview,
  busy = false,
  note = null,
  onSave,
}: {
  text: string;
  onTextChange: (text: string) => void;
  /** The number now stored, or null when there is no default. */
  stored: number | null;
  preview: LowPreview;
  busy?: boolean;
  note?: Note | null;
  onSave: (value: number | null) => void;
}) {
  const typed = parseDefaultMinimum(text);
  const valid = "value" in typed;
  const unchanged = valid && typed.value === stored;
  const sentence = previewSentence(preview, stored, typed);
  return (
    <Card eyebrow="Default minimum">
      <TextField
        label="Parts are low at or below"
        name="defaultMinQty"
        mono
        inputMode="numeric"
        enterKeyHint="done"
        autoComplete="off"
        // From 1024 px the field is 240 px wide (the input's own class), while the
        // wrapper, which holds the label, the preview and the help, uses the card's
        // width up to a comfortable line (65ch). Below 1024 px both are the card's width.
        className="lg:max-w-60"
        wrapperClassName="lg:max-w-prose"
        value={text}
        onChange={(event) => onTextChange(event.target.value)}
        help={
          <>
            <span className="type-small mb-2 block text-ink">{sentence}</span>
            <span className="block">{DEFAULT_MIN_QTY_HELP}</span>
          </>
        }
        error={"error" in typed ? DEFAULT_MIN_QTY_ERROR : undefined}
      />
      {/*
        The announcement of the count. The visible preview lives in the field's
        description, which is unmounted while the entry is invalid and mounted
        again with its text when it is valid again, and a live region that is
        inserted together with its text is often not read. This one stays
        mounted, so a change of its text is announced.
      */}
      <span className="sr-only" aria-live="polite" data-preview-announcement>
        {sentence}
      </span>
      <div>
        <Button
          variant="primary"
          busy={busy}
          busyLabel="Saving…"
          held={!valid || unchanged}
          onClick={() => {
            if ("value" in typed) onSave(typed.value);
          }}
        >
          Save
        </Button>
      </div>
      <ResultNote note={note} />
    </Card>
  );
}

/** Reorder settings: the one number below which a part with no minimum of its own is low. */
export function DefaultMinimumForm({
  stored,
  preview,
}: {
  stored: number | null;
  preview: LowPreview;
}) {
  const [text, setText] = useState(stored === null ? "" : String(stored));
  const { busy, note, run, setNote } = useBusyNote();
  // What the field holds now, for an answer that comes back after a change (see onSave).
  const latestText = useRef(text);
  return (
    <DefaultMinimumView
      text={text}
      onTextChange={(next) => {
        latestText.current = next;
        setText(next);
        // The note states the stored number: once the field no longer shows it, it goes.
        setNote(null);
      }}
      stored={stored}
      preview={preview}
      busy={busy === "save"}
      note={note}
      onSave={(value) =>
        void run("save", () =>
          saveDefaultMinimumAction({ defaultMinQty: value }),
        ).then(() => {
          // The field stays editable while a save runs. An answer that comes back
          // beside another number than the one it states goes at once, as the
          // recipe says of any change to the field.
          if (!entryIs(latestText.current, value)) setNote(null);
        })
      }
    />
  );
}
