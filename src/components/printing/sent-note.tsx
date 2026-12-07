"use client";

import { Check, TriangleAlert } from "lucide-react";
import type { Ref } from "react";
import { Button, Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { OK_BAR, ON_OK_BUTTON } from "@/components/ui/toast";
import { type LabelSize, sizeWords } from "@/lib/labels/sizes";
import { isSentNote } from "./after-print";
import { type ActionOutcome, type Note, NoteLines } from "./note";
import { useBusyNote } from "./use-busy-note";

type NoteAction = (input: unknown) => Promise<ActionOutcome<Note>>;

// The two classes of the green bar live in `ui/toast.tsx`, because the toast (a `ui` component) draws its green kind
// from them too; they keep their names here for the notice and the scanner's green note.
export { OK_BAR as SENT_BAR, ON_OK_BUTTON };

/** What a roll refusal can do: calibrate, and say the roll is in. */
export type RollActions = {
  calibrate: NoteAction;
  setRoll: NoteAction;
};

export type PrintResultProps = {
  note: Note | null;
  /**
   * Show the short sentence with "Keep open" (a popup that closes by itself)
   * instead of today's sentence and detail line.
   */
  short: boolean;
  /** The popup is about to close: "Keep open" shows. */
  closing: boolean;
  onKeepOpen: () => void;
  /** The roll refusal's two buttons; without them it shows the steps only. */
  rollActions?: RollActions;
  /** Replaces the result (the roll was said to be in). */
  onNote: (note: Note) => void;
  /** The roll was said to be in: the print button of that size can take focus. */
  onRollSaved?: (size: LabelSize) => void;
  /** The region itself, for scrolling a new result into view. */
  ref?: Ref<HTMLDivElement>;
};

/**
 * The result area under the print buttons. One region that is always there,
 * so a change is announced: a sent label is the green bar (the only green in
 * the app), a refusal for the wrong roll is the checklist with its two
 * buttons, and anything else is the usual note. A failure or a refusal is
 * never green.
 */
export function PrintResult({
  note,
  short,
  closing,
  onKeepOpen,
  rollActions,
  onNote,
  onRollSaved,
  ref,
}: PrintResultProps) {
  const sent = isSentNote(note);
  const refusal = note?.roll && "printerId" in note.roll ? note.roll : null;
  const failed = note?.tone === "fail";
  return (
    <div
      ref={ref}
      role={failed ? "alert" : "status"}
      // A refusal is long and has a result of its own (Calibrate): only what is added is read.
      aria-atomic={refusal ? "false" : "true"}
      className={sent ? OK_BAR : "flex flex-col gap-1"}
    >
      {sent ? (
        <>
          <Icon icon={Check} size={20} className="flex-none" />
          <div className="flex min-w-0 flex-1 flex-col">
            <p className="type-body-strong m-0 break-words">
              {short ? note.sent.short : note.text}
            </p>
            {!short &&
              note.details?.map((line) => (
                <p key={line} className="type-caption m-0 break-words">
                  {line}
                </p>
              ))}
          </div>
          {short && closing && (
            <button
              type="button"
              onClick={onKeepOpen}
              className={cx(ON_OK_BUTTON, "h-11")}
            >
              Keep open
            </button>
          )}
        </>
      ) : note && refusal ? (
        <RollRefusal
          text={note.text}
          printerId={refusal.printerId}
          load={refusal.load}
          actions={rollActions}
          onNote={onNote}
          onRollSaved={onRollSaved}
        />
      ) : (
        note && <NoteLines note={note} />
      )}
    </div>
  );
}

/**
 * The refusal when the printer holds the other roll: what to do, in the
 * order the maker's guide gives it, with the two buttons the steps name.
 * Calibrate sends the printer's own calibration; "The 50 × 40 mm roll is in"
 * says which roll it holds, and prints nothing.
 */
function RollRefusal({
  text,
  printerId,
  load,
  actions,
  onNote,
  onRollSaved,
}: {
  text: string;
  printerId: string;
  load: LabelSize;
  actions?: RollActions;
  onNote: (note: Note) => void;
  onRollSaved?: (size: LabelSize) => void;
}) {
  const { busy, note, run } = useBusyNote();
  const words = sizeWords(load);
  return (
    <>
      <p className="type-small flex items-start gap-2 font-semibold text-ink">
        <Icon icon={TriangleAlert} size={16} className="mt-0.5" />
        <span className="min-w-0 break-words">{text}</span>
      </p>
      <div className="type-small flex flex-col gap-2 pl-6 text-ink">
        <p className="m-0">To print {words}:</p>
        <ol className="m-0 flex list-decimal flex-col gap-1 pl-5">
          <li>Load the {words} roll.</li>
          <li>
            Calibrate: hold PAUSE and CANCEL on the printer for 2 seconds, or
            press <strong>Calibrate</strong>. The printer feeds a few labels.
          </li>
          <li>
            Press <strong>The {words} roll is in</strong>, then print.
          </li>
        </ol>
        {actions && (
          <div className="flex flex-col gap-2 pt-1">
            <Button
              variant="secondary"
              block
              disabled={busy !== null && busy !== "calibrate"}
              busy={busy === "calibrate"}
              busyLabel="Calibrating…"
              onClick={() =>
                run("calibrate", () =>
                  actions.calibrate({ printerId, roll: load }),
                )
              }
            >
              Calibrate
            </Button>
            <Button
              variant="secondary"
              block
              disabled={busy !== null && busy !== "roll"}
              busy={busy === "roll"}
              busyLabel="Saving…"
              onClick={() =>
                void run("roll", () =>
                  actions.setRoll({ printerId, roll: load }),
                ).then((result) => {
                  if (result && result.tone !== "fail") {
                    onNote(result);
                    onRollSaved?.(load);
                  }
                })
              }
            >
              The {words} roll is in
            </Button>
          </div>
        )}
        {note && <NoteLines note={note} />}
      </div>
    </>
  );
}
