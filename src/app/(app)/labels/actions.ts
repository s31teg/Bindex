"use server";

import { refresh } from "next/cache";
import { type ActionResult, runAction } from "@/server/actions";
import {
  calibrateForRollHandler,
  cancelJobHandler,
  finishJobsHandler,
  loadBoxLabelsHandler,
  loadLabelBlockHandler,
  printBoxLabelsHandler,
  printLabelHandler,
  recordBrowserPrintHandler,
  retryAllHandler,
  retryJobHandler,
  saveLabelQtyHandler,
  setRollHandler,
} from "./handlers";
import {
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

/** Server actions for labels: the waiting list, the label block and browser printing. */

function changed<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) refresh();
  return result;
}

/**
 * Reads the label block. It writes one thing at most: an item that has no
 * short code yet is given one, as its own page would. Nothing to refresh.
 */
export async function loadLabelBlockAction(input: unknown) {
  return runAction(loadLabelBlockSchema, input, loadLabelBlockHandler);
}

export async function printLabelAction(input: unknown) {
  return changed(await runAction(printLabelSchema, input, printLabelHandler));
}

export async function saveLabelQtyAction(input: unknown) {
  return changed(
    await runAction(saveLabelQtySchema, input, saveLabelQtyHandler),
  );
}

export async function retryJobAction(input: unknown) {
  return changed(await runAction(jobIdSchema, input, retryJobHandler));
}

export async function retryAllAction(input: unknown) {
  return changed(await runAction(retryAllSchema, input, retryAllHandler));
}

export async function cancelJobAction(input: unknown) {
  return changed(await runAction(jobIdSchema, input, cancelJobHandler));
}

export async function recordBrowserPrintAction(input: unknown) {
  return changed(
    await runAction(recordBrowserPrintSchema, input, recordBrowserPrintHandler),
  );
}

export async function finishJobsAction(input: unknown) {
  return changed(await runAction(finishJobsSchema, input, finishJobsHandler));
}

/** "The 50 × 40 mm roll is in": the owner says which roll the printer holds. Nothing prints. */
export async function setRollAction(input: unknown) {
  return changed(await runAction(setRollSchema, input, setRollHandler));
}

/** Calibrate (~JC) from the roll refusal in a label popup. */
export async function calibrateForRollAction(input: unknown) {
  return runAction(calibrateForRollSchema, input, calibrateForRollHandler);
}

/**
 * The plan of the sheet "Labels for Box 07". Sends nothing and records
 * nothing (a place with no short code is given one, as a preview does).
 */
export async function loadBoxLabelsAction(input: unknown) {
  return runAction(loadBoxLabelsSchema, input, loadBoxLabelsHandler);
}

/** "Print N labels" in the sheet: the ticked labels of a storage box and its places. */
export async function printBoxLabelsAction(input: unknown) {
  return changed(
    await runAction(printBoxLabelsSchema, input, printBoxLabelsHandler),
  );
}
