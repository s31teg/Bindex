import "server-only";
import type { z } from "zod";
import type { LabelBlockData } from "@/components/printing/label-block";
import type { Note } from "@/components/printing/note";
import type { ActionContext } from "@/server/actions";
import {
  cancelJob,
  type PrintJob,
  printLabels,
  recordBrowserPrint,
  retryJob,
  retryPending,
} from "@/server/printing/jobs";
import { getPrinter } from "@/server/printing/printers";
import { addressText } from "@/server/printing/zebra-client";
import { getItem, updateItem } from "@/server/services/items";
import { loadLabelBlock } from "./block";
import type {
  finishJobsSchema,
  jobIdSchema,
  loadLabelBlockSchema,
  printLabelSchema,
  recordBrowserPrintSchema,
  retryAllSchema,
  saveLabelQtySchema,
} from "./schemas";

/**
 * What the label actions do, apart from the "use server" file so tests can
 * call them with a test database. Nothing here retries by itself: a label that
 * fails stays in the waiting list until a person presses Retry.
 */

type Ctx = Pick<ActionContext, "db" | "actor">;
type In<S extends z.ZodType> = z.output<S>;

const WAITING: Note["link"] = { href: "/labels", label: "Open waiting labels" };

async function printerWhere(
  db: Ctx["db"],
  printerId: string | null,
): Promise<string> {
  if (!printerId) return "the printer";
  try {
    const printer = await getPrinter(db, printerId);
    return `${printer.name} (${addressText({ host: printer.host, port: printer.port })})`;
  } catch {
    return "the printer";
  }
}

/** The sentence for a batch of jobs that was just sent, or failed. */
async function describeJobs(
  db: Ctx["db"],
  jobs: readonly PrintJob[],
  printerId: string,
): Promise<Note> {
  const where = await printerWhere(db, printerId);
  const failed = jobs.filter((job) => job.status === "failed");
  const sent = jobs.length - failed.length;
  if (jobs.length === 0) {
    return { tone: "warn", text: "Nothing was waiting for this printer." };
  }
  if (failed.length === 0) {
    return {
      tone: "ok",
      text:
        jobs.length === 1
          ? `Label sent to ${where}.`
          : `${jobs.length} labels sent to ${where}.`,
      details: [
        "The printer does not confirm a print: check the label that came out.",
      ],
    };
  }
  const reason = failed[0]?.error ?? "The printer did not take it.";
  return {
    tone: "fail",
    text:
      sent === 0
        ? `${failed.length === 1 ? "Label" : `${failed.length} labels`} not sent. ${reason}`
        : `${sent} sent, ${failed.length} not sent. ${reason}`,
    details: [
      "The unsent labels are waiting. Nothing is sent again by itself.",
    ],
    link: WAITING,
  };
}

/**
 * The label block of an item: the same data the item page renders its Label
 * card from, for the sheet that opens in a compartment.
 */
export async function loadLabelBlockHandler(
  data: In<typeof loadLabelBlockSchema>,
  { db }: Ctx,
): Promise<LabelBlockData> {
  return loadLabelBlock(db, { itemId: data.itemId });
}

export async function printLabelHandler(
  data: In<typeof printLabelSchema>,
  { db, actor }: Ctx,
): Promise<Note> {
  const result = await printLabels(db, {
    targets: [{ ...data.target, copies: data.copies }],
    actor,
  });
  return describeJobs(db, result.jobs, result.printerId);
}

export async function saveLabelQtyHandler(
  data: In<typeof saveLabelQtySchema>,
  { db }: Ctx,
): Promise<Note> {
  const item = await getItem(db, data.itemId);
  if (item.kind === "tool") {
    return { tone: "fail", text: "Only parts carry a quantity on the label." };
  }
  await updateItem(db, data.itemId, { labelQty: data.labelQty });
  return {
    tone: "ok",
    text:
      data.labelQty === null
        ? "Saved. The label shows no quantity."
        : `Saved. The label shows ${data.labelQty} ${item.unit}.`,
  };
}

export async function retryJobHandler(
  data: In<typeof jobIdSchema>,
  { db }: Ctx,
): Promise<Note> {
  const result = await retryJob(db, data.jobId);
  return describeJobs(db, result.jobs, result.printerId);
}

export async function retryAllHandler(
  _data: In<typeof retryAllSchema>,
  { db }: Ctx,
): Promise<Note> {
  const result = await retryPending(db);
  return describeJobs(db, result.jobs, result.printerId);
}

export async function cancelJobHandler(
  data: In<typeof jobIdSchema>,
  { db }: Ctx,
): Promise<Note> {
  await cancelJob(db, data.jobId);
  return { tone: "ok", text: "Cancelled. It will not be printed." };
}

/** Records labels printed from the browser, one history row per label. */
export async function recordBrowserPrintHandler(
  data: In<typeof recordBrowserPrintSchema>,
  { db, actor }: Ctx,
): Promise<Note> {
  let count = 0;
  for (const label of data.labels) {
    await recordBrowserPrint(db, {
      target: label.target,
      copies: label.copies,
      actor,
    });
    count += 1;
  }
  return {
    tone: "ok",
    text:
      count === 1
        ? "Recorded in the print history."
        : `Recorded ${count} labels in the print history.`,
  };
}

/** Takes waiting labels off the list once they were printed from the browser instead. */
export async function finishJobsHandler(
  data: In<typeof finishJobsSchema>,
  { db }: Ctx,
): Promise<Note> {
  let done = 0;
  const skipped: string[] = [];
  for (const jobId of data.jobIds) {
    try {
      await cancelJob(db, jobId);
      done += 1;
    } catch {
      skipped.push(String(jobId));
    }
  }
  return {
    tone: skipped.length > 0 && done === 0 ? "warn" : "ok",
    text:
      done > 0
        ? `Removed ${done} ${done === 1 ? "label" : "labels"} from the waiting list.`
        : "Those labels were no longer waiting.",
  };
}
