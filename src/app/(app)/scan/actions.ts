"use server";

import { runAction } from "@/server/actions";
import {
  adjustHandler,
  findToPairHandler,
  forgetPairingHandler,
  lookupHandler,
  namesHandler,
  pairByLabelHandler,
  pairHandler,
  putAwayHandler,
  putPlacesHandler,
  putViewHandler,
  takeStockHandler,
  takeViewHandler,
  undoHandler,
} from "./handlers";
import {
  adjustSchema,
  findToPairSchema,
  forgetPairingSchema,
  lookupSchema,
  namesSchema,
  pairByLabelSchema,
  pairSchema,
  putPlacesSchema,
  putStockSchema,
  putViewSchema,
  takeStockSchema,
  takeViewSchema,
  undoSchema,
} from "./schemas";

/** What a scanned or typed code is; in Count mode, which line of an open check to go to. */
export async function lookupCode(input: unknown) {
  return runAction(lookupSchema, input, lookupHandler);
}

/** What the codes of a photo are called, for the list that asks which one to take. */
export async function nameCodes(input: unknown) {
  return runAction(namesSchema, input, namesHandler);
}

/** The Take out sheet for an item at a place, to draw it again. Reads only. */
export async function takeOutViewAction(input: unknown) {
  return runAction(takeViewSchema, input, takeViewHandler);
}

/** One press of Take out: removes the number the sheet shows from the place it shows. */
export async function takeOutStock(input: unknown) {
  return runAction(takeStockSchema, input, takeStockHandler);
}

/** A quick amount from the result sheet. */
export async function adjustFromScan(input: unknown) {
  return runAction(adjustSchema, input, adjustHandler);
}

export async function undoFromScan(input: unknown) {
  return runAction(undoSchema, input, undoHandler);
}

// --- Put away (design-spec amendment 45) ----------------------------------------------------
// None of these revalidates a path: the sheet is drawn from the answer. Printing goes through
// printLabelAction in the labels actions, unchanged.

/** The Put away sheet for an item, at a place when one is asked for. Reads only. */
export async function putAwayViewAction(input: unknown) {
  return runAction(putViewSchema, input, putViewHandler);
}

/** Add: one receive at the chosen place, answered with the sheet as it is now. */
export async function putAwayStock(input: unknown) {
  return runAction(putStockSchema, input, putAwayHandler);
}

/** The owner chose an item for a barcode: remember it. */
export async function pairBarcode(input: unknown) {
  return runAction(pairSchema, input, pairHandler);
}

/** The owner scanned a Bindex label for a barcode: the item's own pairs it, a place's lists its items. */
export async function pairBarcodeByLabel(input: unknown) {
  return runAction(pairByLabelSchema, input, pairByLabelHandler);
}

/** The sheet's Undo of a pairing. */
export async function forgetPairing(input: unknown) {
  return runAction(forgetPairingSchema, input, forgetPairingHandler);
}

/** The search inside "Which item is this?". */
export async function findItemsToPair(input: unknown) {
  return runAction(findToPairSchema, input, findToPairHandler);
}

/** The places "Another place..." and "Choose a place" offer. */
export async function putPlaces(input: unknown) {
  return runAction(putPlacesSchema, input, putPlacesHandler);
}
