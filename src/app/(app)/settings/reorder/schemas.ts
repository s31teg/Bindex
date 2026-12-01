import { z } from "zod";
import {
  DEFAULT_MIN_QTY_ERROR,
  DEFAULT_MIN_QTY_MAX,
} from "@/lib/default-minimum";

/** The default minimum: a whole number from 1 to 1,000,000,000, or null for "no default". */
export const saveDefaultMinimumSchema = z.object({
  defaultMinQty: z
    .number({ error: DEFAULT_MIN_QTY_ERROR })
    .int(DEFAULT_MIN_QTY_ERROR)
    .min(1, DEFAULT_MIN_QTY_ERROR)
    .max(DEFAULT_MIN_QTY_MAX, DEFAULT_MIN_QTY_ERROR)
    .nullable(),
});
