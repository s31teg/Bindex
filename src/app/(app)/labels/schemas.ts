import { z } from "zod";
import { LABEL_SIZES } from "@/lib/labels/sizes";

/** Zod schemas of the label server actions: the tray, the label block and browser printing. Pure. */

const jobId = z.number({ error: "Choose a label" }).int().positive();

export const jobIdSchema = z.object({ jobId });

export const retryAllSchema = z.object({});

const target = z.union([
  z.object({ itemId: z.uuid() }),
  z.object({ locationId: z.uuid() }),
]);

const copies = z
  .number({ error: "Enter the number of copies, from 1 to 100" })
  .int("Enter a whole number of copies")
  .min(1, "Print at least 1 copy")
  .max(100, "Print at most 100 copies");

const size = z.enum(LABEL_SIZES, { error: "Choose a label size" });

export const printLabelSchema = z.object({
  target,
  copies,
  /** 35 x 15 mm unless said. */
  size: size.default("35x15"),
});

/** The owner says which roll a printer holds, from a label popup. */
export const setRollSchema = z.object({
  printerId: z.uuid(),
  roll: size,
});

/** Calibrate the printer after a roll change, from a label popup (the roll it is for is named in the note). */
export const calibrateForRollSchema = z.object({
  printerId: z.uuid(),
  roll: size,
});

/** The label block of one item (the part-label sheet) or of one place (a bin's label sheet on a drawer page). */
export const loadLabelBlockSchema = z.union([
  z.strictObject({ itemId: z.uuid() }),
  z.strictObject({ locationId: z.uuid() }),
]);

export const saveLabelQtySchema = z.object({
  itemId: z.uuid(),
  /** Pieces in the bag; null means the label shows no quantity. */
  labelQty: z
    .number({ error: "Enter the number of pieces in the bag" })
    .int("Enter a whole number")
    .min(1, "The bag holds at least 1")
    .max(1_000_000_000, "That is too many")
    .nullable(),
});

export const recordBrowserPrintSchema = z.object({
  labels: z
    .array(z.object({ target, copies, size: size.optional() }))
    .min(1, "Choose something to print")
    .max(200),
});

export const finishJobsSchema = z.object({
  jobIds: z.array(jobId).min(1).max(200),
});

/** The sheet "Labels for Box 07" opens: the box's plan. */
export const loadBoxLabelsSchema = z.strictObject({ boxId: z.uuid() });

/**
 * One press of the sheet's print button: the ticked labels, each with its
 * size. The service holds the other limits (200 of one size, and the labels
 * that are the box's own), so the words come from there.
 */
export const printBoxLabelsSchema = z.strictObject({
  boxId: z.uuid(),
  targets: z
    .array(z.strictObject({ locationId: z.uuid(), size }))
    .min(1, "Tick a label to print it.")
    .max(400),
});
