import "server-only";
import type { SheetLabel } from "@/components/printing/print-sheet";
import {
  LABEL_SIZES,
  type LabelSize,
  parseJobTemplate,
  sizeWords,
} from "@/lib/labels/sizes";
import type { Database } from "@/server/db/types";
import { isAppError } from "@/server/errors";
import { type LabelTarget, listJobs, previewFor } from "@/server/printing/jobs";
import { resolveCode } from "@/server/services/codes";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the plan says when the address names nothing to print. The page shows it as an empty state, not an error. */
export const NOTHING_CHOSEN =
  "Choose a label to print from an item, a place or Labels.";

export type PrintRequest = {
  item?: string;
  place?: string;
  jobs?: string;
  copies?: string;
  /** "35x15" (the default) or "50x40". */
  size?: string;
};

/** One label to print: what it is for, how many, and the waiting job it replaces if any. */
export type PrintEntry = {
  target: LabelTarget;
  copies: number;
  jobId: number | null;
  /** The size of the label this entry is for (a waiting job's own size). */
  size: LabelSize;
};

export type PrintPlan = {
  entries: PrintEntry[];
  /** Things that could not be resolved, in words. */
  problems: string[];
  /** The size the sheet is drawn at. */
  size: LabelSize;
  /**
   * Waiting labels of the other size: a sheet has one size, so they are not
   * drawn. The count is of labels (copies), and the page links to the same
   * list at their size.
   */
  other: { size: LabelSize; labels: number } | null;
};

/** The size named in the address: "35x15" or "50x40"; anything else is no size. */
export function sizeParam(value: string | undefined): LabelSize | null {
  return LABEL_SIZES.find((size) => size === value) ?? null;
}

const MAX_COPIES = 100;

function copiesOf(value: string | undefined, fallback = 1): number {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isInteger(n) && n >= 1 && n <= MAX_COPIES ? n : fallback;
}

/** An item or place named by its short code (or id) in the query. */
async function resolveTarget(
  db: Database,
  kind: "item" | "place",
  value: string,
): Promise<LabelTarget | null> {
  if (UUID.test(value)) {
    return kind === "item" ? { itemId: value } : { locationId: value };
  }
  const resolved = await resolveCode(db, value);
  if (!resolved) return null;
  if (kind === "item" && resolved.type === "item") {
    return { itemId: resolved.itemId };
  }
  if (kind === "place" && resolved.type === "location") {
    return { locationId: resolved.locationId };
  }
  return null;
}

/** Reads ?item=, ?place= and ?jobs= into the labels to draw. */
export async function planPrint(
  db: Database,
  request: PrintRequest,
): Promise<PrintPlan> {
  const entries: PrintEntry[] = [];
  const problems: string[] = [];
  const copies = copiesOf(request.copies);
  const asked = sizeParam(request.size);
  let size: LabelSize = asked ?? "35x15";

  for (const kind of ["item", "place"] as const) {
    const value = request[kind]?.trim();
    if (!value) continue;
    const target = await resolveTarget(db, kind, value);
    if (target) entries.push({ target, copies, jobId: null, size });
    else problems.push(`No ${kind} has the code ${value}.`);
  }

  if (request.jobs) {
    const ids = request.jobs
      .split(",")
      .map((part) => Number.parseInt(part, 10))
      .filter((id) => Number.isInteger(id) && id > 0)
      .slice(0, 200);
    if (ids.length === 0) problems.push("Those labels were not found.");
    else {
      const { jobs } = await listJobs(db, { limit: 200 });
      const byId = new Map(jobs.map((job) => [job.id, job]));
      // A list of waiting labels is drawn at the size of its first label,
      // unless the address names one.
      const first = byId.get(ids[0] ?? 0);
      if (!asked && first) size = parseJobTemplate(first.template).size;
      for (const id of ids) {
        const job = byId.get(id);
        if (!job) {
          problems.push(`Label ${id} was not found.`);
        } else if (job.status !== "failed" && job.status !== "pending") {
          problems.push(
            `Label ${id} is already ${job.status === "browser" ? "printed from the browser" : job.status}, so it is not drawn again.`,
          );
        } else if (job.itemId) {
          entries.push({
            target: { itemId: job.itemId },
            copies: job.copies,
            jobId: job.id,
            size: parseJobTemplate(job.template).size,
          });
        } else if (job.locationId) {
          entries.push({
            target: { locationId: job.locationId },
            copies: job.copies,
            jobId: job.id,
            size: parseJobTemplate(job.template).size,
          });
        } else {
          problems.push(
            `Label ${id} was for something that has been deleted, so it cannot be drawn.`,
          );
        }
      }
    }
  }
  if (entries.length === 0 && problems.length === 0) {
    problems.push(NOTHING_CHOSEN);
  }
  const mine = entries.filter((entry) => entry.size === size);
  const others = entries.filter((entry) => entry.size !== size);
  const otherSize = others[0]?.size ?? null;
  return {
    entries: mine,
    problems,
    size,
    other:
      otherSize === null
        ? null
        : {
            size: otherSize,
            labels: others.reduce((sum, entry) => sum + entry.copies, 0),
          },
  };
}

/** The toolbar's line about waiting labels of the other size: "2 labels are 50 × 40 mm: print them in browser at 50 × 40 mm". */
export function otherSizeWords(other: NonNullable<PrintPlan["other"]>): string {
  const words = sizeWords(other.size);
  return `${other.labels} ${other.labels === 1 ? "label is" : "labels are"} ${words}: print ${other.labels === 1 ? "it" : "them"} in browser at ${words}`;
}

/** Draws every entry, one sheet label per copy. A label that cannot be drawn is a problem, not a blank page. */
export async function drawPlan(db: Database, plan: PrintPlan) {
  const labels: SheetLabel[] = [];
  const problems = [...plan.problems];
  const drawn: PrintEntry[] = [];
  for (const entry of plan.entries) {
    try {
      const preview = await previewFor(db, entry.target, { size: entry.size });
      if (preview.svg === "") {
        problems.push(
          `This label cannot be printed: ${preview.warnings.join(" ")}`,
        );
        continue;
      }
      drawn.push(entry);
      const id =
        "itemId" in entry.target
          ? entry.target.itemId
          : entry.target.locationId;
      for (let copy = 1; copy <= entry.copies; copy++) {
        labels.push({
          key: `${id}-${entry.jobId ?? "x"}-${copy}`,
          svg: preview.svg,
          alt: `Label: ${preview.lines.filter(Boolean).join(", ")}`,
        });
      }
    } catch (error) {
      if (!isAppError(error)) throw error;
      problems.push(error.message);
    }
  }
  return { labels, problems, drawn };
}
