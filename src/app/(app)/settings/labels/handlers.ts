import "server-only";
import type { z } from "zod";
import { checkBaseUrl } from "@/components/printing/base-url";
import type { Note } from "@/components/printing/note";
import { layoutFor, PART_TEMPLATE } from "@/lib/labels";
import type { ActionContext } from "@/server/actions";
import {
  NO_PASSWORD_CONTEXT,
  type PasswordContext,
  requirePasswordWhileOff,
} from "@/server/auth/owner-password";
import { ValidationError } from "@/server/errors";
import { waitingLargeCount } from "@/server/printing/jobs";
import { getDefaultPrinter } from "@/server/printing/printers";
import { setLargeLabels } from "@/server/printing/rolls";
import { setSetting } from "@/server/services/settings";
import { labelBaseUrl } from "../../labels/base-url";
import { MAX_COPIES } from "./copies";
import type {
  saveAfterPrintSchema,
  saveBaseUrlSchema,
  saveCopiesSchema,
  saveLargeLabelsSchema,
} from "./schemas";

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
  context: PasswordContext = NO_PASSWORD_CONTEXT,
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
  // The label address decides where every printed QR code points, so while
  // sign-in is off changing it needs the password.
  await requirePasswordWhileOff(db, { password: data.password, context });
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

/**
 * Turns "Print 50 × 40 mm labels too" on or off. Turning it off sets every
 * printer back to the 35 × 15 mm roll; 50 × 40 mm labels still waiting are
 * not sent while it is off, and the note says so.
 */
export async function saveLargeLabelsHandler(
  data: z.output<typeof saveLargeLabelsSchema>,
  { db }: Ctx,
): Promise<Note> {
  await setLargeLabels(db, data.largeLabels);
  if (data.largeLabels) return { tone: "ok", text: "Saved." };
  const waiting = await waitingLargeCount(db);
  if (waiting === 0) {
    return {
      tone: "ok",
      text: "Saved. Every printer is set to the 35 × 15 mm roll.",
    };
  }
  return {
    tone: "ok",
    text: "Saved. Every printer is set to the 35 × 15 mm roll.",
    details: [
      waiting === 1
        ? "1 label of 50 × 40 mm is waiting. It is not sent while this is off: cancel it in Labels, or turn this on again."
        : `${waiting} labels of 50 × 40 mm are waiting. They are not sent while this is off: cancel them in Labels, or turn this on again.`,
    ],
    link: { href: "/labels", label: "Open waiting labels" },
  };
}

/** What a label popup does after a label is sent: close, or stay open. */
export async function saveAfterPrintHandler(
  data: z.output<typeof saveAfterPrintSchema>,
  { db }: Ctx,
): Promise<Note> {
  await setSetting(db, "labelSheetAfterPrint", data.afterPrint);
  return { tone: "ok", text: "Saved." };
}
