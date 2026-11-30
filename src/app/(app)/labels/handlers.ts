import "server-only";
import type { z } from "zod";
import type { LabelBlockData } from "@/components/printing/label-block";
import type { Note } from "@/components/printing/note";
import { type LabelSize, parseJobTemplate, sizeWords } from "@/lib/labels";
import type { ActionContext } from "@/server/actions";
import { RollMismatchError } from "@/server/errors";
import {
  cancelJob,
  type PrintJob,
  type PrintResult,
  printLabels,
  recordBrowserPrint,
  retryAllWaiting,
  retryJob,
  retryPending,
} from "@/server/printing/jobs";
import { calibrate, getPrinter } from "@/server/printing/printers";
import { loadRollState } from "@/server/printing/roll-state";
import { LargeLabelsOffError, setRoll } from "@/server/printing/rolls";
import { addressText } from "@/server/printing/zebra-client";
import { getItem, updateItem } from "@/server/services/items";
import { loadLabelBlock } from "./block";
import type {
  calibrateForRollSchema,
  finishJobsSchema,
  jobIdSchema,
  loadLabelBlockSchema,
  printLabelSchema,
  recordBrowserPrintSchema,
  retryAllSchema,
  saveLabelQtySchema,
  setRollSchema,
} from "./schemas";

/**
 * What the label actions do, apart from the "use server" file so tests can
 * call them with a test database. Nothing here retries by itself: a label that
 * fails stays in the waiting list until a person presses Retry.
 */

type Ctx = Pick<ActionContext, "db" | "actor">;
type In<S extends z.ZodType> = z.output<S>;

const WAITING: Note["link"] = { href: "/labels", label: "Open waiting labels" };

/** The printer's name and its name with its address ("ZD420-203dpi (192.0.2.10:9100)"), or "the printer". */
async function printerWhere(
  db: Ctx["db"],
  printerId: string | null,
): Promise<{ name: string; where: string }> {
  if (!printerId) return { name: "the printer", where: "the printer" };
  try {
    const printer = await getPrinter(db, printerId);
    return {
      name: printer.name,
      where: `${printer.name} (${addressText({ host: printer.host, port: printer.port })})`,
    };
  } catch {
    return { name: "the printer", where: "the printer" };
  }
}

/**
 * "Label sent to X." With two sizes on and one size in the batch the size is
 * named: "50 × 40 mm label sent to X." / "3 labels of 50 × 40 mm sent to X."
 */
function sentWords(count: number, to: string, size: LabelSize | null): string {
  if (size === null) {
    return count === 1
      ? `Label sent to ${to}.`
      : `${count} labels sent to ${to}.`;
  }
  return count === 1
    ? `${sizeWords(size)} label sent to ${to}.`
    : `${count} labels of ${sizeWords(size)} sent to ${to}.`;
}

/** What a retry left waiting because of its size, one sentence per size. */
function leftWords(left: PrintResult["left"], enabled: boolean): string[] {
  return left.map(
    ({ size, count }) =>
      `${count} ${count === 1 ? "label" : "labels"} of ${sizeWords(size)} ${count === 1 ? "is" : "are"} still waiting: ${enabled ? "no printer has that roll in." : `${sizeWords(size)} labels are turned off.`}`,
  );
}

/** The sentence for a batch of jobs that was just sent, or failed. */
async function describeJobs(
  db: Ctx["db"],
  jobs: readonly PrintJob[],
  printerId: string,
  left: PrintResult["left"] = [],
): Promise<Note> {
  const { name, where } = await printerWhere(db, printerId);
  const enabled = (await loadRollState(db)).enabled;
  const stillWaiting = leftWords(left, enabled);
  const failed = jobs.filter((job) => job.status === "failed");
  const sent = jobs.length - failed.length;
  if (jobs.length === 0) {
    return stillWaiting.length > 0
      ? {
          tone: "warn",
          text: "Nothing was sent.",
          details: stillWaiting,
          left: stillWaiting,
          link: WAITING,
        }
      : { tone: "warn", text: "Nothing was waiting for this printer." };
  }
  if (failed.length === 0) {
    // Two sizes in use: say which size was sent, when the batch was of one.
    const sizes = new Set(
      jobs.map((job) => parseJobTemplate(job.template).size),
    );
    const size = enabled && sizes.size === 1 ? ([...sizes][0] ?? null) : null;
    return {
      tone: "ok",
      text: sentWords(jobs.length, where, size),
      details: [
        "The printer does not confirm a print: check the label that came out.",
        ...stillWaiting,
      ],
      ...(stillWaiting.length > 0 && { left: stillWaiting }),
      sent: { short: sentWords(jobs.length, name, size) },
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
      ...stillWaiting,
    ],
    ...(stillWaiting.length > 0 && { left: stillWaiting }),
    link: WAITING,
  };
}

const PRINTER_SETTINGS: Note["link"] = {
  href: "/settings/printer",
  label: "Printer settings",
};

/**
 * What a refused print says: nothing was sent, and which roll to load. One
 * printer: its name and the roll it holds (the screen adds the steps and the
 * two buttons). Several printers: none holds the roll, with a link to where
 * the owner says which roll each holds.
 */
function rollRefusal(error: RollMismatchError, load: LabelSize): Note {
  const details = error.details ?? {};
  const printerId =
    typeof details.printerId === "string" ? details.printerId : null;
  const printerName =
    typeof details.printerName === "string" ? details.printerName : null;
  const roll = details.roll === "50x40" ? "50x40" : "35x15";
  if (printerId && printerName) {
    return {
      tone: "warn",
      text: `Nothing was sent. ${printerName} has the ${sizeWords(roll)} roll in.`,
      roll: { printerId, printerName, load },
    };
  }
  return {
    tone: "warn",
    text: `Nothing was sent. No printer has the ${sizeWords(load)} roll in.`,
    link: PRINTER_SETTINGS,
    roll: { load, several: true },
  };
}

/**
 * The label block of an item or a place: the same data the item or place page
 * renders its Label card from, for the sheet that opens in a compartment or
 * on a bin of a drawer.
 */
export async function loadLabelBlockHandler(
  data: In<typeof loadLabelBlockSchema>,
  { db }: Ctx,
): Promise<LabelBlockData> {
  return loadLabelBlock(
    db,
    "itemId" in data
      ? { itemId: data.itemId }
      : { locationId: data.locationId },
  );
}

export async function printLabelHandler(
  data: In<typeof printLabelSchema>,
  { db, actor }: Ctx,
): Promise<Note> {
  let result: PrintResult;
  try {
    result = await printLabels(db, {
      targets: [{ ...data.target, copies: data.copies }],
      size: data.size,
      actor,
    });
  } catch (error) {
    // A refusal: nothing was recorded, nothing was sent, and nothing waits.
    if (error instanceof RollMismatchError)
      return rollRefusal(error, data.size);
    if (error instanceof LargeLabelsOffError) {
      return { tone: "warn", text: error.message };
    }
    throw error;
  }
  return describeJobs(db, result.jobs, result.printerId);
}

/** The owner says which roll a printer holds, from a label popup. Nothing prints. */
export async function setRollHandler(
  data: In<typeof setRollSchema>,
  { db }: Ctx,
): Promise<Note> {
  const { printer, roll } = await setRoll(db, data.printerId, data.roll);
  return {
    tone: "ok",
    text: `Saved: ${printer.name} has the ${sizeWords(roll)} roll in. Press Print ${sizeWords(roll)}.`,
  };
}

/** Calibrate a printer after the roll was changed (~JC), from a label popup. */
export async function calibrateForRollHandler(
  data: In<typeof calibrateForRollSchema>,
  { db }: Ctx,
): Promise<Note> {
  const printer = await getPrinter(db, data.printerId);
  await calibrate(db, data.printerId);
  return {
    tone: "ok",
    text: `Calibration sent to ${printer.name}. When it stops feeding, press The ${sizeWords(data.roll)} roll is in.`,
  };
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
  let result: PrintResult;
  try {
    result = await retryJob(db, data.jobId);
  } catch (error) {
    if (error instanceof RollMismatchError) {
      return {
        tone: "warn",
        text: `Nothing was sent. ${error.message}`,
        link: PRINTER_SETTINGS,
      };
    }
    throw error;
  }
  return describeJobs(db, result.jobs, result.printerId, result.left);
}

export async function retryAllHandler(
  _data: In<typeof retryAllSchema>,
  { db }: Ctx,
): Promise<Note> {
  // With only the 35 x 15 mm size in use this is the retry it always was; with
  // two sizes each waiting label goes to the printer that holds its roll.
  const result = (await loadRollState(db)).enabled
    ? await retryAllWaiting(db)
    : await retryPending(db);
  return describeJobs(db, result.jobs, result.printerId, result.left);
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
      size: label.size,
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
