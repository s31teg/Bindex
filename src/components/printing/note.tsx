import { Check, TriangleAlert } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import type { LabelSize } from "@/lib/labels/sizes";

/**
 * What an action reports, in words. "fail" is also what a thrown service error
 * becomes, so a failure never looks like success: it has its own icon and the
 * word "failed" or a sentence that says what to do.
 */
export type Note = {
  tone: "ok" | "warn" | "fail";
  text: string;
  /** Short lines under the sentence: facts, or what the printer replied. */
  details?: string[];
  /**
   * Labels a batch left waiting because of their size, in words. They are also
   * in `details`; a toast has no detail lines, so it carries these.
   */
  left?: string[];
  /** Label and value pairs, for a result with structure (the connection test). */
  facts?: [label: string, value: string][];
  /** A follow-up link, for "Open waiting labels" or "Set the label address". */
  link?: { href: string; label: string };
  /**
   * A label that was sent: the short sentence ("Label sent to ZD420-203dpi.")
   * a popup shows while it closes, and raises as a toast after.
   */
  sent?: { short: string };
  /**
   * A label refused because the printer holds the other roll: which printer,
   * and which roll to load to print the size that was asked for. With
   * `several`, no printer holds that roll.
   */
  roll?:
    | { printerId: string; printerName: string; load: LabelSize }
    | { load: LabelSize; several: true };
};

/** The shape of a server action's result, without importing server code. */
export type ActionOutcome<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: {
        message: string;
        /** One message per invalid input, from the validation. */
        fields?: Record<string, string>;
      };
    };

/**
 * True when the only thing wrong is the password, which the form's own
 * "Your password" field shows under the field. The result line would repeat
 * it ("Not saved. Enter your password: ...", the wrong verb for a command that
 * was to be sent), so a form that has such a field skips the line.
 */
export function onlyPasswordWrong(outcome: ActionOutcome<unknown>): boolean {
  if (outcome.ok) return false;
  const names = Object.keys(outcome.error.fields ?? {});
  return names.length === 1 && names[0] === "password";
}

/**
 * A note from an action outcome. A thrown error becomes a failure note; a
 * validation error says which values to fix instead of "Invalid input".
 */
export function noteFrom(outcome: ActionOutcome<Note>): Note {
  if (outcome.ok) return outcome.data;
  const fields = Object.values(outcome.error.fields ?? {});
  return {
    tone: "fail",
    text:
      fields.length > 0
        ? `Not saved. ${fields.join(". ")}${fields.at(-1)?.endsWith(".") ? "" : "."}`
        : outcome.error.message,
  };
}

export type ResultNoteProps = {
  note: Note | null;
  className?: string;
};

/**
 * The result line under a control. role="status" (polite) for success and
 * warnings, role="alert" for failures. The region is always rendered so a
 * change is announced.
 */
export function ResultNote({ note, className }: ResultNoteProps) {
  const failed = note?.tone === "fail";
  return (
    <div
      role={failed ? "alert" : "status"}
      aria-atomic="true"
      className={cx("flex flex-col gap-1", className)}
    >
      {note && <NoteLines note={note} />}
    </div>
  );
}

/**
 * What a note says, without the live region around it: the sentence with its
 * icon, the facts, the details and the link. ResultNote wraps it; the print
 * result of a label popup wraps it in its own region, so a note that turns
 * into the green "sent" bar or the roll refusal does not replace the region.
 */
export function NoteLines({ note }: { note: Note }) {
  const failed = note.tone === "fail";
  return (
    <>
      <p
        className={cx(
          "type-small flex items-start gap-2",
          failed ? "font-semibold text-danger-text" : "text-ink",
        )}
      >
        <Icon
          icon={note.tone === "ok" ? Check : TriangleAlert}
          size={16}
          className="mt-0.5"
        />
        <span className="min-w-0 break-words">{note.text}</span>
      </p>
      {note.facts && note.facts.length > 0 && (
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 pl-6">
          {note.facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="type-small text-muted">{label}</dt>
              <dd className="type-code m-0 text-right text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {note.details?.map((line) => (
        <p key={line} className="type-caption pl-6 text-muted break-words">
          {line}
        </p>
      ))}
      {note.link && (
        <p className="type-small pl-6">
          <Link
            href={note.link.href as Route}
            className="inline-flex min-h-11 items-center text-accent underline underline-offset-2"
          >
            {note.link.label}
          </Link>
        </p>
      )}
    </>
  );
}
