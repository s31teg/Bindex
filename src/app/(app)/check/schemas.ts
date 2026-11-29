import { z } from "zod";

const checkId = z.uuid();

export const lineSchema = z.object({
  checkId,
  itemId: z.uuid(),
  locationId: z.uuid(),
});

export const countSchema = lineSchema.extend({
  countedQty: z
    .number()
    .int("Enter a whole number, like 20.")
    .min(0, "A count cannot be below 0.")
    .max(1_000_000_000, "That is more than a place can hold."),
});

export const checkSchema = z.object({ checkId });

export const commitSchema = z.object({
  checkId,
  treatUncountedAsZero: z.boolean().default(false),
});

export const searchSchema = z.object({
  query: z.string().trim().min(1).max(200),
});

/** The confirm page's "Start the check" button: the place's id or code. */
export const confirmStartSchema = z.object({
  place: z.string().min(1).max(64),
});
