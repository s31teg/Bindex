"use server";

import { refresh } from "next/cache";
import { type ActionResult, runAction } from "@/server/actions";
import {
  cancelJobHandler,
  finishJobsHandler,
  loadLabelBlockHandler,
  printLabelHandler,
  recordBrowserPrintHandler,
  retryAllHandler,
  retryJobHandler,
  saveLabelQtyHandler,
} from "./handlers";
import {
  finishJobsSchema,
  jobIdSchema,
  loadLabelBlockSchema,
  printLabelSchema,
  recordBrowserPrintSchema,
  retryAllSchema,
  saveLabelQtySchema,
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
