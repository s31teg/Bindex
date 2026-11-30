import "server-only";
import type { JobView } from "@/components/printing/job-row";
import {
  describePrinterState,
  readStoredStatus,
} from "@/components/printing/printer-state";
import {
  parseJobTemplate,
  sizeLine,
  sizeWords,
  type TemplateKind,
} from "@/lib/labels";
import type { Database } from "@/server/db/types";
import { type JobSummary, listJobs } from "@/server/printing/jobs";
import { getDefaultPrinter } from "@/server/printing/printers";
import { loadRollState, rollOf } from "@/server/printing/roll-state";

const KIND_WORDS: Record<TemplateKind, string> = {
  part: "Part label",
  place: "Place label",
  tool: "Tool label",
};

/** "Part label"; a 50 × 40 mm label adds its size: "Part label · 50 × 40 mm". */
function kindWordsOf(template: string): string {
  const { kind, size } = parseJobTemplate(template);
  const words = kind ? KIND_WORDS[kind] : "Label";
  return size === "35x15" ? words : `${words} · ${sizeWords(size)}`;
}

const TIME = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});
const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

const dayKey = (date: Date) =>
  `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/** "Today 14:02", "Yesterday 09:10", "12 Nov". */
export function whenWords(date: Date, now: Date): string {
  if (dayKey(date) === dayKey(now)) return `Today ${TIME.format(date)}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dayKey(date) === dayKey(yesterday)) {
    return `Yesterday ${TIME.format(date)}`;
  }
  return DAY.format(date);
}

export function toJobView(job: JobSummary, now: Date): JobView {
  return {
    id: job.id,
    title: job.itemName ?? job.locationName ?? "Deleted item or place",
    kindWords: kindWordsOf(job.template),
    copies: job.copies,
    status: job.status,
    error: job.error,
    when: whenWords(job.createdAt, now),
    printerName: job.printerName,
  };
}

export const RECENT_PAGE = 20;

/** What /labels shows: the waiting labels, one page of recent prints, and the default printer. */
export async function loadLabelsPage(
  db: Database,
  options: { before?: number | null },
) {
  const now = new Date();
  const [waiting, recent, printer, rolls] = await Promise.all([
    listJobs(db, { status: ["failed", "pending"], limit: 200 }),
    listJobs(db, {
      status: ["sent", "browser", "cancelled"],
      limit: RECENT_PAGE,
      cursor: options.before ?? null,
    }),
    getDefaultPrinter(db),
    loadRollState(db),
  ]);
  return {
    // Oldest waiting first: the order Retry all sends them in.
    waiting: [...waiting.jobs].reverse().map((job) => toJobView(job, now)),
    recent: recent.jobs.map((job) => toJobView(job, now)),
    nextCursor: recent.nextCursor,
    printer: printer
      ? {
          id: printer.id,
          name: printer.name,
          size: sizeLine(
            Number(printer.labelWidthMm),
            Number(printer.labelHeightMm),
            rolls.enabled ? rollOf(rolls, printer) : null,
          ),
          state: describePrinterState(
            readStoredStatus(printer.lastStatus),
            now,
          ),
        }
      : null,
  };
}
