import "server-only";
import type { z } from "zod";
import { checkBaseUrl } from "@/components/printing/base-url";
import type { Note } from "@/components/printing/note";
import { layoutFor, PART_TEMPLATE } from "@/lib/labels";
import type { ActionContext } from "@/server/actions";
import { ValidationError } from "@/server/errors";
import { getDefaultPrinter } from "@/server/printing/printers";
import { setSetting } from "@/server/services/settings";
import { labelBaseUrl } from "../../labels/base-url";
import { MAX_COPIES } from "./copies";
import type { saveBaseUrlSchema, saveCopiesSchema } from "./schemas";

type Ctx = Pick<ActionContext, "db">;

/** The part label as the default printer lays it out: what the QR code has to fit. */
export async function qrTemplateFor(db: Ctx["db"]) {
  const printer = await getDefaultPrinter(db);
  return layoutFor(PART_TEMPLATE, {
    dpmm: printer?.dpmm ?? 8,
    qrMagnification:
      printer && printer.qrMagnification !== 3 ? printer.qrMagnification : null,
  });
}

/**
 * Saves the address printed in every QR code. Changing one that is already set
 * needs `confirmChange`: labels already printed keep the old address and keep
 * pointing there. An address whose QR code cannot fit the label is refused.
 */
export async function saveBaseUrlHandler(
  data: z.output<typeof saveBaseUrlSchema>,
  { db }: Ctx,
): Promise<Note> {
  const check = checkBaseUrl(data.baseUrl, await qrTemplateFor(db));
  if (!check.valid) throw new ValidationError(check.message);
  if (check.tone === "fail") throw new ValidationError(check.verdict);

  const current = await labelBaseUrl(db);
  if (current === check.baseUrl) {
    return { tone: "ok", text: `The label address is already ${current}.` };
  }
  if (current && !data.confirmChange) {
    throw new ValidationError(
      `Labels already printed keep the old address, ${current}. Confirm the change to save the new one.`,
    );
  }
  await setSetting(db, "publicBaseUrl", check.baseUrl);
  return {
    tone: check.tone === "warn" ? "warn" : "ok",
    text: `Saved. New labels carry ${check.baseUrl}.`,
    details: [
      ...(current
        ? [
            `Labels already printed still point at ${current}. Keep that address working, or reprint them.`,
          ]
        : []),
      ...(check.tone === "warn" ? [check.verdict] : []),
    ],
  };
}

/** Saves the per-device default copies through `setCookie`, which the action supplies. */
export async function saveCopiesHandler(
  data: z.output<typeof saveCopiesSchema>,
  setCookie: (copies: number) => Promise<void>,
): Promise<Note> {
  if (data.copies > MAX_COPIES) throw new ValidationError("Too many copies");
  await setCookie(data.copies);
  return {
    tone: "ok",
    text: `Saved. New labels start at ${data.copies} ${data.copies === 1 ? "copy" : "copies"} on this device.`,
  };
}
