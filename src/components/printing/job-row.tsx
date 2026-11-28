import { Check, CircleAlert, Globe, Hourglass, X } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";

export type JobStatus = "pending" | "sent" | "failed" | "browser" | "cancelled";

/** One print job as the list shows it: plain data. */
export type JobView = {
  id: number;
  /** The item's or place's name; "Deleted item" when it is gone. */
  title: string;
  /** "Part label", "Place label", "Tool label". */
  kindWords: string;
  copies: number;
  status: JobStatus;
  /** Why it failed, from the printer driver. */
  error: string | null;
  /** When it was asked for, in words: "Today 14:02". */
  when: string;
  printerName: string | null;
};

export const STATUS_WORDS: Record<JobStatus, string> = {
  pending: "Not confirmed",
  failed: "Not sent",
  sent: "Sent",
  browser: "Browser",
  cancelled: "Cancelled",
};

const STATUS_ICON = {
  pending: Hourglass,
  failed: CircleAlert,
  sent: Check,
  browser: Globe,
  cancelled: X,
} as const;

/** The status as a symbol and words; the waiting ones sit on the amber fill. */
export function JobStatusMark({ status }: { status: JobStatus }) {
  const waiting = status === "failed" || status === "pending";
  return (
    <span
      data-job-status={status}
      title={status === "browser" ? "Printed from the browser" : undefined}
      className={cx(
        "type-chip inline-flex h-6 flex-none items-center gap-1 whitespace-nowrap rounded-sm px-2",
        waiting ? "bg-warn-fill text-on-warn-fill" : "bg-surface-2 text-ink",
      )}
    >
      <Icon icon={STATUS_ICON[status]} size={16} />
      {STATUS_WORDS[status]}
      {status === "browser" && <span className="sr-only"> print</span>}
    </span>
  );
}

/** Why a waiting label is waiting, in a sentence. */
export function waitingReason(job: JobView): string | null {
  if (job.status === "failed") {
    return job.error ?? "The printer did not take it.";
  }
  if (job.status === "pending") {
    return "It was sent but never confirmed. Check the printer before you retry: the label may already have printed.";
  }
  return null;
}

export type JobRowProps = {
  job: JobView;
  /** Buttons: Retry, Cancel, Print in browser instead. */
  actions?: ReactNode;
  className?: string;
};

/** A row of the waiting or recent list: what, when, the status in words, and why. */
export function JobRow({ job, actions, className }: JobRowProps) {
  const reason = waitingReason(job);
  return (
    <li
      className={cx(
        "flex min-h-18 flex-col justify-center gap-2 border-line border-t px-4 py-3 first:border-t-0",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="type-body-strong break-words">{job.title}</span>
          <span className="type-small text-muted">
            {job.kindWords}
            {job.copies > 1 ? ` · ${job.copies} copies` : ""} · {job.when}
            {job.printerName ? ` · ${job.printerName}` : ""}
          </span>
        </div>
        <JobStatusMark status={job.status} />
      </div>
      {reason && <p className="type-small break-words text-ink">{reason}</p>}
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </li>
  );
}
