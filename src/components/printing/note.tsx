import { Check, TriangleAlert } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";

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
  /** Label and value pairs, for a result with structure (the connection test). */
  facts?: [label: string, value: string][];
  /** A follow-up link, for "Open waiting labels" or "Set the label address". */
  link?: { href: string; label: string };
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
      {note && (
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
      )}
    </div>
  );
}
