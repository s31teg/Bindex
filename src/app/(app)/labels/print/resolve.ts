import "server-only";
import type { SheetLabel } from "@/components/printing/print-sheet";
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
};

/** One label to print: what it is for, how many, and the waiting job it replaces if any. */
export type PrintEntry = {
  target: LabelTarget;
  copies: number;
  jobId: number | null;
};

export type PrintPlan = {
  entries: PrintEntry[];
  /** Things that could not be resolved, in words. */
  problems: string[];
};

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

  for (const kind of ["item", "place"] as const) {
    const value = request[kind]?.trim();
    if (!value) continue;
    const target = await resolveTarget(db, kind, value);
    if (target) entries.push({ target, copies, jobId: null });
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
          });
        } else if (job.locationId) {
          entries.push({
            target: { locationId: job.locationId },
            copies: job.copies,
            jobId: job.id,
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
  return { entries, problems };
}

/** Draws every entry, one sheet label per copy. A label that cannot be drawn is a problem, not a blank page. */
export async function drawPlan(db: Database, plan: PrintPlan) {
  const labels: SheetLabel[] = [];
  const problems = [...plan.problems];
  const drawn: PrintEntry[] = [];
  for (const entry of plan.entries) {
    try {
      const preview = await previewFor(db, entry.target);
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
