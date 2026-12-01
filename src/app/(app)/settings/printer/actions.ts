"use server";

import { refresh } from "next/cache";
import { type ActionResult, runAction } from "@/server/actions";
import { readPasswordContext } from "@/server/auth/password-context";
import {
  applyMediaHandler,
  calibrateHandler,
  cancelAllHandler,
  createPrinterHandler,
  deletePrinterHandler,
  installOrVerifyHandler,
  printGlyphTestHandler,
  printTestLabelHandler,
  refreshStatusHandler,
  removeFormatsHandler,
  saveConnectionHandler,
  saveMediaHandler,
  saveTuningHandler,
  sendRawHandler,
  setRollHandler,
  setStoredFormatsHandler,
  testConnectionHandler,
} from "./handlers";
import {
  applyMediaSchema,
  createPrinterSchema,
  printerIdSchema,
  saveConnectionSchema,
  saveMediaSchema,
  sendRawSchema,
  setRollSchema,
  storedFormatsSwitchSchema,
  tuningSchema,
} from "./schemas";

/** Server actions of /settings/printer. Each is runAction(schema, input, handler); a change refreshes the page. */

function changed<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) refresh();
  return result;
}

export async function createPrinterAction(input: unknown) {
  return changed(
    await runAction(createPrinterSchema, input, async (data, ctx) =>
      createPrinterHandler(data, ctx, await readPasswordContext()),
    ),
  );
}

export async function saveConnectionAction(input: unknown) {
  return changed(
    await runAction(saveConnectionSchema, input, async (data, ctx) =>
      saveConnectionHandler(data, ctx, await readPasswordContext()),
    ),
  );
}

export async function testConnectionAction(input: unknown) {
  return changed(
    await runAction(printerIdSchema, input, testConnectionHandler),
  );
}

/** Polled every 10 seconds: it stores the status but does not refresh the page. */
export async function refreshStatusAction(input: unknown) {
  return runAction(printerIdSchema, input, refreshStatusHandler);
}

export async function saveMediaAction(input: unknown) {
  return changed(await runAction(saveMediaSchema, input, saveMediaHandler));
}

export async function applyMediaAction(input: unknown) {
  return changed(await runAction(applyMediaSchema, input, applyMediaHandler));
}

/** "Roll in this printer": which roll the owner says it holds. */
export async function setRollAction(input: unknown) {
  return changed(await runAction(setRollSchema, input, setRollHandler));
}

export async function setStoredFormatsAction(input: unknown) {
  return changed(
    await runAction(storedFormatsSwitchSchema, input, setStoredFormatsHandler),
  );
}

export async function installOrVerifyAction(input: unknown) {
  return changed(
    await runAction(printerIdSchema, input, installOrVerifyHandler),
  );
}

export async function removeFormatsAction(input: unknown) {
  return changed(await runAction(printerIdSchema, input, removeFormatsHandler));
}

/** Reloads the page after a test: the roll the server used is the one the page then shows. */
export async function printTestLabelAction(input: unknown) {
  return changed(
    await runAction(printerIdSchema, input, printTestLabelHandler),
  );
}

export async function printGlyphTestAction(input: unknown) {
  return changed(
    await runAction(printerIdSchema, input, printGlyphTestHandler),
  );
}

export async function calibrateAction(input: unknown) {
  return runAction(printerIdSchema, input, calibrateHandler);
}

export async function cancelAllAction(input: unknown) {
  return runAction(printerIdSchema, input, cancelAllHandler);
}

export async function saveTuningAction(input: unknown) {
  return changed(await runAction(tuningSchema, input, saveTuningHandler));
}

export async function sendRawAction(input: unknown) {
  return runAction(sendRawSchema, input, async (data, ctx) =>
    sendRawHandler(data, ctx, await readPasswordContext()),
  );
}

export async function deletePrinterAction(input: unknown) {
  return changed(await runAction(printerIdSchema, input, deletePrinterHandler));
}
