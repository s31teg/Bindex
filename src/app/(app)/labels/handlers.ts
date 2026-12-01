import "server-only";
import type { z } from "zod";
import type {
  BoxLabelsData,
  PressAnswer,
} from "@/components/places/box-labels-model";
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
import {
  type BoxGroupResult,
  boxLabelPlan,
  printPlaceLabels,
} from "@/server/printing/place-labels";
import { calibrate, getPrinter } from "@/server/printing/printers";
import { loadRollState, rollOf } from "@/server/printing/roll-state";
import {
  LargeLabelsOffError,
  printersInOrder,
  setRoll,
} from "@/server/printing/rolls";
import { addressText } from "@/server/printing/zebra-client";
import { getItem, updateItem } from "@/server/services/items";
import { getSetting } from "@/server/services/settings";
import { loadLabelBlock } from "./block";
import type {
  calibrateForRollSchema,
  finishJobsSchema,
  jobIdSchema,
  loadBoxLabelsSchema,
  loadLabelBlockSchema,
  printBoxLabelsSchema,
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

/**
 * The sentence for a batch of jobs that was just sent, or failed. It counts
 * labels, not jobs: one job of 2 copies is 2 labels. (Exported for its test.)
 */
export async function describeJobs(
  db: Ctx["db"],
  jobs: readonly PrintJob[],
  printerId: string,
  left: PrintResult["left"] = [],
): Promise<Note> {
  const { name, where } = await printerWhere(db, printerId);
  const enabled = (await loadRollState(db)).enabled;
  const stillWaiting = leftWords(left, enabled);
  const failed = jobs.filter((job) => job.status === "failed");
  // A sentence that states a number of labels counts labels: a job of 2 copies is 2 labels.
  const copiesOf = (list: readonly PrintJob[]) =>
    list.reduce((total, job) => total + job.copies, 0);
  const failedLabels = copiesOf(failed);
  const sentLabels = copiesOf(jobs) - failedLabels;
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
      text: sentWords(sentLabels, where, size),
      details: [
        "The printer does not confirm a print: check the label that came out.",
        ...stillWaiting,
      ],
      ...(stillWaiting.length > 0 && { left: stillWaiting }),
      sent: { short: sentWords(sentLabels, name, size) },
    };
  }
  const reason = failed[0]?.error ?? "The printer did not take it.";
  return {
    tone: "fail",
    text:
      sentLabels === 0
        ? `${failedLabels === 1 ? "Label" : `${failedLabels} labels`} not sent. ${reason}`
        : `${sentLabels} sent, ${failedLabels} not sent. ${reason}`,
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

// --- The sheet "Labels for Box 07" ----------------------------------------------

/**
 * What the sheet loads when it opens, and again after every press or roll
 * change: the plan and the "After printing" setting the sheet closes by.
 * Sends nothing.
 */
export async function loadBoxLabelsHandler(
  data: In<typeof loadBoxLabelsSchema>,
  { db }: Ctx,
): Promise<BoxLabelsData> {
  const plan = await boxLabelPlan(db, data.boxId);
  const afterPrint = await getSetting(db, "labelSheetAfterPrint");
  return { ...plan, afterPrint: afterPrint ?? "close" };
}

const FEWER_CAME_OUT =
  "If fewer came out, load a new roll: the printer prints the rest. If it was switched off meanwhile, tick the missing ones and print again.";
const SOME_CAME_OUT =
  "If some came out before it stopped, cancel those in Labels, then retry the rest.";
const UNSENT_WAIT =
  "The unsent labels are waiting. Nothing is sent again by itself.";

const labelsWords = (count: number, size: LabelSize): string =>
  `${count} ${count === 1 ? "label" : "labels"} of ${sizeWords(size)}`;

/** Why a group that was held or off was not sent, in the words of the press's note. */
function whyNotSent(group: BoxGroupResult): string {
  if (group.outcome === "off") {
    return `${sizeWords(group.size)} labels are turned off.`;
  }
  const held = group.held;
  if (held?.printerName && held.roll) {
    return `${held.printerName} has the ${sizeWords(held.roll)} roll in.`;
  }
  return `no printer has the ${sizeWords(group.size)} roll in.`;
}

/** What a press that sent nothing says: the refusal's words, without its steps and buttons. */
function nothingSent(group: BoxGroupResult): string {
  const why = whyNotSent(group);
  return `Nothing was sent. ${why.charAt(0).toUpperCase()}${why.slice(1)}`;
}

/**
 * The one note for a whole press of the sheet. It never carries a `roll`:
 * the steps and buttons of a size that waits are in that size's section, once.
 */
async function describePress(
  db: Ctx["db"],
  groups: readonly BoxGroupResult[],
): Promise<{ note: Note; allSent: boolean }> {
  const allSent = groups.every((group) => group.outcome === "sent");
  const total = groups.reduce((sum, group) => sum + group.count, 0);

  if (allSent) {
    const rolls = await loadRollState(db);
    const printerList = await printersInOrder(db);
    const extra: string[] = [];
    if (total > 1) extra.push(FEWER_CAME_OUT);
    const large = groups.find((group) => group.size === "50x40");
    if (
      large &&
      rolls.enabled &&
      printerList.length > 0 &&
      !printerList.some((printer) => rollOf(rolls, printer) === "35x15")
    ) {
      const { name } = await printerWhere(db, large.printerId);
      extra.push(
        `${name} now has the ${sizeWords("50x40")} roll in. Put the ${sizeWords("35x15")} roll back before the next small label.`,
      );
    }
    const [only] = groups;
    if (groups.length === 1 && only) {
      const described = await describeJobs(db, only.jobs, only.printerId ?? "");
      return {
        note: {
          ...described,
          details: [...(described.details ?? []), ...extra],
        },
        allSent: true,
      };
    }
    const full: string[] = [];
    const short: string[] = [];
    for (const group of groups) {
      const { name, where } = await printerWhere(db, group.printerId);
      full.push(`${group.count} of ${sizeWords(group.size)} to ${where}`);
      short.push(`${group.count} of ${sizeWords(group.size)} to ${name}`);
    }
    return {
      note: {
        tone: "ok",
        text: `${total} labels sent: ${full.join(", ")}.`,
        details: [
          "The printer does not confirm a print: check the labels that came out.",
          ...extra,
        ],
        sent: { short: `${total} labels sent: ${short.join(", ")}.` },
      },
      allSent: true,
    };
  }

  const waitingOnly = groups.every(
    (group) => group.outcome === "held" || group.outcome === "off",
  );
  if (waitingOnly) {
    const [first, ...rest] = groups;
    return {
      note: {
        tone: "warn",
        text: first ? nothingSent(first) : "Nothing was sent.",
        ...(rest.length > 0 && {
          details: rest.map(
            (group) =>
              `${labelsWords(group.count, group.size)} not sent: ${whyNotSent(group)}`,
          ),
        }),
      },
      allSent: false,
    };
  }

  // A mixed press: the first label group that was not sent is the sentence.
  const sentences: { group: BoxGroupResult; text: string }[] = [];
  for (const group of groups) {
    let text: string;
    switch (group.outcome) {
      case "sent": {
        const { name } = await printerWhere(db, group.printerId);
        text = sentWords(group.count, name, group.size);
        break;
      }
      case "failed":
      case "partial":
        text = (await describeJobs(db, group.jobs, group.printerId ?? "")).text;
        break;
      case "error":
        text =
          `${labelsWords(group.count, group.size)} not sent. ${group.error?.message ?? ""}`.trim();
        break;
      default:
        text = `${labelsWords(group.count, group.size)} not sent: ${whyNotSent(group)}`;
    }
    sentences.push({ group, text });
  }
  const lead = sentences.find(({ group }) => group.outcome !== "sent");
  const bad = groups.filter(
    (group) =>
      group.outcome === "failed" ||
      group.outcome === "partial" ||
      group.outcome === "error",
  );
  const waiting = groups.filter(
    (group) => group.outcome === "failed" || group.outcome === "partial",
  );
  const details = sentences
    .filter((entry) => entry !== lead)
    .map((entry) => entry.text);
  if (waiting.length > 0) details.push(UNSENT_WAIT);
  if (waiting.some((group) => group.count > 1)) details.push(SOME_CAME_OUT);
  return {
    note: {
      tone: bad.length > 0 ? "fail" : "warn",
      text: lead?.text ?? "Nothing was sent.",
      ...(details.length > 0 && { details }),
      ...(waiting.length > 0 && { link: WAITING }),
    },
    allSent: false,
  };
}

/**
 * One press of the sheet's print button. One note for the whole press, and
 * whether every group was sent (the only case that lets the sheet close).
 */
export async function printBoxLabelsHandler(
  data: In<typeof printBoxLabelsSchema>,
  { db, actor }: Ctx,
): Promise<PressAnswer> {
  const { groups } = await printPlaceLabels(db, {
    boxId: data.boxId,
    targets: data.targets,
    actor,
  });
  const recorded = groups.flatMap((group) =>
    group.jobs.flatMap((job) => (job.locationId ? [job.locationId] : [])),
  );
  return { ...(await describePress(db, groups)), recorded };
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
