import { baseUrlSchema } from "@/lib/base-url";
import {
  buildLabelUrl,
  checkQrPayload,
  type QrFit,
  VERSION_2_MAX_CHARS,
} from "@/lib/labels/qr";
import type { LabelTemplate } from "@/lib/labels/templates";

/** The code of the example link: the sample insert's. */
export const EXAMPLE_CODE = "7K2Q9X";

export type BaseUrlCheck =
  | { valid: false; message: string }
  | {
      valid: true;
      /** The canonical address that would be stored. */
      baseUrl: string;
      /** The text of the QR code a label would carry. */
      example: string;
      fit: QrFit;
      tone: "ok" | "warn" | "fail";
      /** Whether the example fits the label's QR size, in words. */
      verdict: string;
    };

/** Checks what was typed: is it an address, and does a label's QR code still fit with it. */
export function checkBaseUrl(
  input: string,
  template: LabelTemplate,
): BaseUrlCheck {
  const parsed = baseUrlSchema.safeParse(input);
  if (!parsed.success) {
    return {
      valid: false,
      message:
        "Enter the address as https://bindex.example.com, with nothing after the host name.",
    };
  }
  const baseUrl = parsed.data;
  const example = buildLabelUrl(baseUrl, EXAMPLE_CODE);
  const fit = checkQrPayload(example, template);
  let tone: "ok" | "warn" | "fail";
  let verdict: string;
  if (fit.fit === "v2") {
    tone = "ok";
    verdict = `Fits the label's QR code: ${fit.length} of ${VERSION_2_MAX_CHARS} characters.`;
  } else if (fit.fit === "v3") {
    tone = "warn";
    verdict = `Long: ${fit.length} characters, more than the ${VERSION_2_MAX_CHARS} the standard QR code holds. It prints smaller and may scan less well. A shorter address is better.`;
  } else if (fit.fit === "too-long") {
    tone = "fail";
    verdict = `Too long: ${fit.length} characters, and at most ${fit.max} fit in a QR code on this label. Use a shorter address.`;
  } else {
    tone = "fail";
    verdict = `The QR code cannot carry these characters: ${fit.invalid.join(" ")}. Use a plain host name.`;
  }
  return { valid: true, baseUrl, example, fit, tone, verdict };
}
