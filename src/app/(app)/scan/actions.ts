"use server";

import { runAction } from "@/server/actions";
import {
  adjustHandler,
  lookupHandler,
  namesHandler,
  takeOutHandler,
  undoHandler,
} from "./handlers";
import {
  adjustSchema,
  lookupSchema,
  namesSchema,
  takeOutSchema,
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

/** Take out mode: removes one of what the label names. */
export async function takeOneOut(input: unknown) {
  return runAction(takeOutSchema, input, takeOutHandler);
}

/** A quick amount from the result sheet. */
export async function adjustFromScan(input: unknown) {
  return runAction(adjustSchema, input, adjustHandler);
}

export async function undoFromScan(input: unknown) {
  return runAction(undoSchema, input, undoHandler);
}
