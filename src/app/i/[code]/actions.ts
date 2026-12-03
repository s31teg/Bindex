"use server";

import { refresh } from "next/cache";
import { type ActionResult, runAction } from "@/server/actions";
import {
  adjustHandler,
  adjustSchema,
  archiveHandler,
  deleteHandler,
  findStoreLinkHandler,
  findStoreLinkSchema,
  findStoreTextHandler,
  findStoreTextSchema,
  forgetBarcodeHandler,
  forgetBarcodeSchema,
  itemIdSchema,
  moveHandler,
  moveSchema,
  rememberBarcodeHandler,
  rememberBarcodeSchema,
  setCountHandler,
  setCountSchema,
  supplierLinkHandler,
  supplierLinkSchema,
  unarchiveHandler,
  undoHandler,
  undoSchema,
} from "./handlers";

/** Runs the work, and when it succeeded refreshes the page so every figure on it is current. */
async function refreshed<T>(result: ActionResult<T>): Promise<ActionResult<T>> {
  if (result.ok) refresh();
  return result;
}

export async function adjustStockAction(input: unknown) {
  return refreshed(await runAction(adjustSchema, input, adjustHandler));
}

export async function setCountAction(input: unknown) {
  return refreshed(await runAction(setCountSchema, input, setCountHandler));
}

export async function undoMovementAction(input: unknown) {
  return refreshed(await runAction(undoSchema, input, undoHandler));
}

export async function moveStockAction(input: unknown) {
  return refreshed(await runAction(moveSchema, input, moveHandler));
}

export async function archiveItemAction(input: unknown) {
  return refreshed(await runAction(itemIdSchema, input, archiveHandler));
}

export async function unarchiveItemAction(input: unknown) {
  return refreshed(await runAction(itemIdSchema, input, unarchiveHandler));
}

/**
 * Delete sends the person away from a page that no longer exists, so the page
 * that called it is not what matters: the refresh empties the router's cache,
 * so the list the visitor goes back to is drawn again without the item.
 */
export async function deleteItemAction(input: unknown) {
  return refreshed(await runAction(itemIdSchema, input, deleteHandler));
}

export async function saveSupplierLinkAction(input: unknown) {
  return refreshed(
    await runAction(supplierLinkSchema, input, supplierLinkHandler),
  );
}

/** Finds the store product for typed text. Changes nothing, so the page is not refreshed. */
export async function findStoreLinkAction(input: unknown) {
  return runAction(findStoreLinkSchema, input, (data, context) =>
    findStoreLinkHandler(data, context),
  );
}

/**
 * Finds the store product for text typed in the item form, against the form's
 * own Name and Spec. Changes nothing and refreshes nothing.
 */
export async function findStoreTextAction(input: unknown) {
  return runAction(findStoreTextSchema, input, (data, context) =>
    findStoreTextHandler(data, context),
  );
}

/** Remembers a barcode on the item's page. The Barcodes card draws from the answer, which carries its rows. */
export async function rememberBarcodeAction(input: unknown) {
  return refreshed(
    await runAction(rememberBarcodeSchema, input, rememberBarcodeHandler),
  );
}

/** Removes a barcode from the item. The answer carries the removed row for the Undo. */
export async function forgetBarcodeAction(input: unknown) {
  return refreshed(
    await runAction(forgetBarcodeSchema, input, forgetBarcodeHandler),
  );
}
