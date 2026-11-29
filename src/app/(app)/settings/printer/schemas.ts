import { z } from "zod";
import { MEDIA_TRACKING_MODES } from "@/lib/domain";
import { LABEL_SIZES } from "@/lib/labels/sizes";

/** The zod schemas of the printer screen's server actions. Pure: no server imports. */

const printerId = z.uuid();

export const printerIdSchema = z.object({ printerId });

/**
 * The owner's password, asked only while sign-in is off (see
 * src/server/auth/owner-password.ts). Not strict: callers without it still work.
 */
const password = z.string().max(1024).optional();

export const createPrinterSchema = z.object({
  name: z.string().trim().min(1, "Give the printer a name").max(60),
  host: z.string().trim().min(1, "Enter the printer's address"),
  port: z
    .number({ error: "Enter a port number, usually 9100" })
    .int("Enter a port number, usually 9100")
    .min(1, "Enter a port number from 1 to 65535")
    .max(65535, "Enter a port number from 1 to 65535"),
  password,
});

export const saveConnectionSchema = createPrinterSchema.extend({ printerId });

const mediaFields = {
  printerId,
  dpmm: z.union([z.literal(8), z.literal(12)], {
    error: "Choose 203 dpi or 300 dpi",
  }),
  labelWidthMm: z
    .number({ error: "Enter the label width in millimetres" })
    .min(5, "The width must be at least 5 mm")
    .max(110, "The width can be at most 110 mm"),
  labelHeightMm: z
    .number({ error: "Enter the label height in millimetres" })
    .min(5, "The height must be at least 5 mm")
    .max(500, "The height can be at most 500 mm"),
  mediaTracking: z.enum(MEDIA_TRACKING_MODES),
  darkness: z
    .number({ error: "Enter a darkness from 0 to 30, or leave it empty" })
    .int("Enter a whole number from 0 to 30")
    .min(0, "Darkness is 0 to 30")
    .max(30, "Darkness is 0 to 30")
    .nullable(),
  speed: z.number({ error: "Choose a speed" }).int().min(1).max(14).nullable(),
};

export const saveMediaSchema = z.object(mediaFields);
export const applyMediaSchema = z.object({
  ...mediaFields,
  /** Also save the settings in the printer (^JUS), so they survive switching it off. */
  persist: z.boolean(),
});

/** Which roll the printer holds, as the owner says. */
export const setRollSchema = z.object({
  printerId,
  roll: z.enum(LABEL_SIZES, { error: "Choose a roll" }),
});

export const storedFormatsSwitchSchema = z.object({
  printerId,
  useStoredFormats: z.boolean(),
});

const whole = (label: string, min: number, max: number) => {
  const sentence = label.charAt(0).toUpperCase() + label.slice(1);
  return z
    .number({ error: `Enter a whole number for ${label}` })
    .int(`Enter a whole number for ${label}`)
    .min(min, `${sentence} is ${min} to ${max}`)
    .max(max, `${sentence} is ${min} to ${max}`);
};

export const tuningSchema = z.object({
  printerId,
  offsetX: whole("the X offset", 0, 80),
  offsetY: whole("the Y offset", 0, 80),
  qrYNudge: whole("the QR position nudge", -80, 80),
  qrMagnification: whole("the QR module size", 1, 4),
  glyphWidthRatio: z
    .number({ error: "Enter the text width ratio, like 0.56" })
    .min(0.3, "The text width ratio is 0.3 to 1.2")
    .max(1.2, "The text width ratio is 0.3 to 1.2"),
  /** True when the printer cannot print × ° Ø, so labels use plain letters. */
  asciiFold: z.boolean(),
});

export const sendRawSchema = z.object({
  printerId,
  text: z.string().max(5000, "That is more than 5000 characters"),
  password,
});
