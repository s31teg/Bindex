import { z } from "zod";
import { baseUrlSchema } from "@/lib/base-url";
import { MAX_COPIES } from "./copies";

export const saveBaseUrlSchema = z.object({
  baseUrl: baseUrlSchema,
  /** The owner confirmed changing an address that was already set. */
  confirmChange: z.boolean(),
  /** The owner's password, asked only while sign-in is off. */
  password: z.string().max(1024).optional(),
});

export const saveCopiesSchema = z.object({
  copies: z
    .number({ error: "Enter the number of copies, from 1 to 100" })
    .int("Enter a whole number of copies")
    .min(1, "Print at least 1 copy")
    .max(MAX_COPIES, `Print at most ${MAX_COPIES} copies`),
});

/** "Print 50 × 40 mm labels too". */
export const saveLargeLabelsSchema = z.object({ largeLabels: z.boolean() });

/** What a label popup does after a label is sent. */
export const saveAfterPrintSchema = z.object({
  afterPrint: z.enum(["close", "stay"], {
    error: "Choose whether the popup closes or stays open",
  }),
});
