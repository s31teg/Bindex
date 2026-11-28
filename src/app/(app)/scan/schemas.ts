import { z } from "zod";

export const scanText = z.string().trim().min(1).max(500);

export const lookupSchema = z.object({
  text: scanText,
  mode: z.enum(["look", "take", "count"]).default("look"),
});

export const takeOutSchema = z.object({
  text: scanText,
  /** Makes a retried request count once. */
  key: z.string().regex(/^[A-Za-z0-9._~-]{8,100}$/),
});

/** The codes of one photo, named for the list that asks which one to take. */
export const namesSchema = z.object({
  texts: z.array(scanText).min(1).max(12),
});

export const adjustSchema = z.object({
  itemId: z.uuid(),
  locationId: z.uuid().nullable(),
  delta: z
    .number()
    .int()
    .refine((value) => value !== 0, "Choose an amount"),
  key: z.string().regex(/^[A-Za-z0-9._~-]{8,100}$/),
});

export const undoSchema = z.object({
  movementId: z.number().int().positive(),
  itemId: z.uuid(),
});
