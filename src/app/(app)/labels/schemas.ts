import { z } from "zod";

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

export const printLabelSchema = z.object({
  target,
  copies,
});

/** The label block of one item, for the part-label sheet. */
export const loadLabelBlockSchema = z.strictObject({ itemId: z.uuid() });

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
    .array(z.object({ target, copies }))
    .min(1, "Choose something to print")
    .max(200),
});

export const finishJobsSchema = z.object({
  jobIds: z.array(jobId).min(1).max(200),
});
