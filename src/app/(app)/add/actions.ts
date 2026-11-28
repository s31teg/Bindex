"use server";

import { runAction } from "@/server/actions";
import {
  chooseVariantHandler,
  chooseVariantSchema,
  createDraftHandler,
  createDraftSchema,
  discardDraftHandler,
  draftIdSchema,
  lookUpProductHandler,
  lookUpProductSchema,
  removePhotoHandler,
  removePhotoSchema,
  saveHandler,
  saveSchema,
  startReadingHandler,
  updateDraftHandler,
  updateDraftSchema,
} from "./handlers";

export async function createDraft(input: unknown = {}) {
  return runAction(createDraftSchema, input, createDraftHandler);
}

export async function updateDraft(input: unknown) {
  return runAction(updateDraftSchema, input, updateDraftHandler);
}

export async function removePhoto(input: unknown) {
  return runAction(removePhotoSchema, input, removePhotoHandler);
}

export async function startReading(input: unknown) {
  return runAction(draftIdSchema, input, startReadingHandler);
}

export async function lookUpProduct(input: unknown) {
  return runAction(lookUpProductSchema, input, (data, context) =>
    lookUpProductHandler(data, context),
  );
}

export async function chooseVariant(input: unknown) {
  return runAction(chooseVariantSchema, input, chooseVariantHandler);
}

export async function saveDraft(input: unknown) {
  return runAction(saveSchema, input, saveHandler);
}

export async function discardDraft(input: unknown) {
  return runAction(draftIdSchema, input, discardDraftHandler);
}
