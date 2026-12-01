import "server-only";
import type { z } from "zod";
import type { Note } from "@/components/printing/note";
import {
  describePrinterState,
  readStoredStatus,
} from "@/components/printing/printer-state";
import type { StatusResult } from "@/components/printing/types";
import { sizeWords } from "@/lib/labels/sizes";
import type { ActionContext } from "@/server/actions";
import {
  NO_PASSWORD_CONTEXT,
  type PasswordContext,
  requirePasswordWhileOff,
} from "@/server/auth/owner-password";
import { UnavailableError } from "@/server/errors";
import {
  addressOf,
  applyMedia,
  calibrate,
  cancelAll,
  createPrinter,
  deletePrinter,
  getPrinter,
  getStatus,
  installFormats,
  type Printer,
  printGlyphTest,
  printTestLabel,
  removeFormats,
  sendRaw,
  testConnection,
  updatePrinter,
  verifyFormats,
} from "@/server/printing/printers";
import { setRoll } from "@/server/printing/rolls";
import { addressText } from "@/server/printing/zebra-client";
import { labelBaseUrl } from "../../labels/base-url";
import { formatRowsFor } from "./load";
import type {
  applyMediaSchema,
  createPrinterSchema,
  printerIdSchema,
  saveConnectionSchema,
  saveMediaSchema,
  sendRawSchema,
  setRollSchema,
  storedFormatsSwitchSchema,
  tuningSchema,
} from "./schemas";

/**
 * What each server action does, apart from the "use server" file so tests can
 * call them with a test database. Each returns a Note: a sentence saying what
 * happened, in plain English, naming the printer's address when it matters.
 * A service error is thrown and becomes a failure note in runAction. Port 9100
 * gives no acknowledgement, so anything that only writes to the printer says
 * "sent" and never "printed".
 */

type Ctx = Pick<ActionContext, "db">;
type In<S extends z.ZodType> = z.output<S>;

const where = (printer: Pick<Printer, "host" | "port">) =>
  addressText(addressOf(printer));

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

function megabytes(bytes: number | null): string {
  if (bytes === null) return "";
  return ` ${Math.round(bytes / 1_048_576)} MB free.`;
}

export async function createPrinterHandler(
  data: In<typeof createPrinterSchema>,
  { db }: Ctx,
  context: PasswordContext = NO_PASSWORD_CONTEXT,
): Promise<{ printerId: string; note: Note }> {
  // A new printer address makes the server connect somewhere new.
  await requirePasswordWhileOff(db, { password: data.password, context });
  const printer = await createPrinter(db, {
    name: data.name,
    host: data.host,
    port: data.port,
  });
  return {
    printerId: printer.id,
    note: {
      tone: "ok",
      text: `Added ${printer.name} at ${where(printer)}. Test the connection next.`,
    },
  };
}

export async function saveConnectionHandler(
  data: In<typeof saveConnectionSchema>,
  { db }: Ctx,
  context: PasswordContext = NO_PASSWORD_CONTEXT,
): Promise<Note> {
  // Only a changed address or port makes the server connect somewhere new.
  const current = await getPrinter(db, data.printerId);
  if (current.host !== data.host.trim() || current.port !== data.port) {
    await requirePasswordWhileOff(db, { password: data.password, context });
  }
  const printer = await updatePrinter(db, data.printerId, {
    name: data.name,
    host: data.host,
    port: data.port,
  });
  return {
    tone: "ok",
    text: `Saved. Bindex will use ${where(printer)}. Test the connection to check it.`,
  };
}

export async function testConnectionHandler(
  data: In<typeof printerIdSchema>,
  { db }: Ctx,
): Promise<Note> {
  const printer = await getPrinter(db, data.printerId);
  const result = await testConnection(db, data.printerId);
  if (!result.ok) {
    return {
      tone: "fail",
      text: `Not connected. ${result.error ?? `Nothing answered at ${where(printer)}.`}`,
    };
  }
  const facts: [string, string][] = [];
  if (result.model) facts.push(["Model", result.model]);
  if (result.dpmm)
    facts.push([
      "Resolution",
      `${Math.round(result.dpmm * 25.4)} dpi (${result.dpmm} dots/mm)`,
    ]);
  if (result.latencyMs !== null)
    facts.push(["Response time", `${result.latencyMs} ms`]);
  const details = [...result.warnings];
  if (result.dpmmChanged && result.dpmm) {
    details.push(
      `The resolution was set to ${result.dpmm} dots/mm to match the printer. Stored formats need installing again.`,
    );
  }
  return {
    tone: result.warnings.length > 0 ? "warn" : "ok",
    text: `Connected to ${where(printer)}.`,
    facts,
    details,
  };
}

export async function refreshStatusHandler(
  data: In<typeof printerIdSchema>,
  { db }: Ctx,
): Promise<StatusResult> {
  const status = await getStatus(db, data.printerId);
  return {
    state: describePrinterState(readStoredStatus(status), new Date()),
    labelLengthMm: status.labelLengthMm,
  };
}

function mediaValues(data: In<typeof saveMediaSchema>) {
  return {
    dpmm: data.dpmm,
    labelWidthMm: data.labelWidthMm,
    labelHeightMm: data.labelHeightMm,
    mediaTracking: data.mediaTracking,
    darkness: data.darkness,
    speed: data.speed,
  };
}

export async function saveMediaHandler(
  data: In<typeof saveMediaSchema>,
  { db }: Ctx,
): Promise<Note> {
  const printer = await updatePrinter(db, data.printerId, mediaValues(data));
  const rows = await formatRowsFor(db, printer);
  const stale = rows.filter((row) => row.state === "outdated").length;
  return {
    tone: "ok",
    text: "Saved in Bindex. The printer itself has not been changed: use Apply to printer for that.",
    details:
      stale > 0
        ? [
            `${plural(stale, "stored format")} on the printer ${stale === 1 ? "is" : "are"} now out of date. Run Install or verify.`,
          ]
        : [],
  };
}

export async function applyMediaHandler(
  data: In<typeof applyMediaSchema>,
  { db }: Ctx,
): Promise<Note> {
  const { persist, ...rest } = data;
  const printer = await updatePrinter(db, data.printerId, mediaValues(rest));
  await applyMedia(db, data.printerId, { persist });
  return {
    tone: "ok",
    text: persist
      ? `Sent the label size, tracking, darkness and speed to ${where(printer)} and saved them in the printer.`
      : `Sent the label size, tracking, darkness and speed to ${where(printer)}. They last until the printer is switched off.`,
    details: [
      "The printer does not confirm settings. Print a test label to check them.",
    ],
  };
}

/**
 * Says which roll a printer holds. Bindex sends each size only to a printer
 * set to that roll; nothing is sent to the printer by this.
 */
export async function setRollHandler(
  data: In<typeof setRollSchema>,
  { db }: Ctx,
): Promise<Note> {
  const { printer, roll } = await setRoll(db, data.printerId, data.roll);
  return {
    tone: "ok",
    text: `Saved. ${printer.name} has the ${sizeWords(roll)} roll in.`,
  };
}

export async function setStoredFormatsHandler(
  data: In<typeof storedFormatsSwitchSchema>,
  { db }: Ctx,
): Promise<Note> {
  await updatePrinter(db, data.printerId, {
    useStoredFormats: data.useStoredFormats,
  });
  return {
    tone: "ok",
    text: data.useStoredFormats
      ? "Stored formats are on. A print sends only the text and the QR payload; missing formats are installed first."
      : "Stored formats are off. Every print sends the whole label.",
  };
}

/**
 * Checks what the printer holds, then installs whatever is missing or out of
 * date. A printer that will not list its files is sent everything and the
 * result says it could not be confirmed.
 */
export async function installOrVerifyHandler(
  data: In<typeof printerIdSchema>,
  { db }: Ctx,
): Promise<Note> {
  const printer = await getPrinter(db, data.printerId);
  let verified: Awaited<ReturnType<typeof verifyFormats>> | null = null;
  let directoryError: string | null = null;
  try {
    verified = await verifyFormats(db, data.printerId);
  } catch (error) {
    if (!(error instanceof UnavailableError)) throw error;
    directoryError = error.message;
  }

  if (verified) {
    const needed = [...verified.missing, ...verified.stale];
    const details: string[] = [];
    if (verified.extra.length > 0) {
      details.push(
        `Other BX files on the printer: ${verified.extra.join(", ")}. Remove Bindex formats deletes the ones named like BXP1A.`,
      );
    }
    if (needed.length === 0) {
      return {
        tone: "ok",
        text: `All ${verified.ok.length} stored formats are on the printer and up to date.${megabytes(verified.bytesFree)}`,
        details,
      };
    }
    let result: Awaited<ReturnType<typeof installFormats>>;
    try {
      result = await installFormats(db, data.printerId, { only: needed });
    } catch (error) {
      if (!(error instanceof UnavailableError)) throw error;
      return {
        tone: "fail",
        text: `Install failed. ${error.message}.`,
        details,
      };
    }
    return {
      tone: result.verified ? "ok" : "warn",
      text: result.verified
        ? `Installed ${plural(needed.length, "format")} (${needed.join(", ")}). All ${verified.ok.length + needed.length} are now on the printer.${megabytes(result.bytesFree)}`
        : `Sent ${plural(needed.length, "format")}, but the printer did not list its files afterwards, so they are not confirmed.`,
      details,
    };
  }

  // The directory did not answer. Send everything and say what is unknown.
  let result: Awaited<ReturnType<typeof installFormats>>;
  try {
    result = await installFormats(db, data.printerId);
  } catch (error) {
    if (!(error instanceof UnavailableError)) throw error;
    return {
      tone: "fail",
      text: `Install failed. ${error.message}.`,
      details: [`Could not check first: ${directoryError ?? "no answer"}.`],
    };
  }
  return {
    tone: "warn",
    text: `Sent ${plural(result.formats.length, "format")} to ${where(printer)}, but the printer would not list its files, so they are not confirmed. Print a test label to check.`,
  };
}

export async function removeFormatsHandler(
  data: In<typeof printerIdSchema>,
  { db }: Ctx,
): Promise<Note> {
  const printer = await getPrinter(db, data.printerId);
  const result = await removeFormats(db, data.printerId);
  const details: string[] = [];
  if (result.extra.length > 0) {
    details.push(
      `Left alone, because Bindex did not install them: ${result.extra.join(", ")}.`,
    );
  }
  if (!result.directoryAnswered) {
    return {
      tone: "warn",
      text: `Sent delete commands for ${plural(result.removed.length, "Bindex format")} to ${where(printer)}, but the printer would not list its files, so the removal is not confirmed.`,
      details,
    };
  }
  return {
    tone: "ok",
    text:
      result.removed.length === 0
        ? "No Bindex formats were on the printer."
        : `Removed ${plural(result.removed.length, "Bindex format")} (${result.removed.join(", ")}) from the printer. Prints now send the whole label until you install them again.`,
    details,
  };
}

const NO_BASE_URL: Note = {
  tone: "fail",
  text: "Set the label address first: it is what the QR code on the test label points at.",
  link: { href: "/settings/labels", label: "Set the label address" },
};

export async function printTestLabelHandler(
  data: In<typeof printerIdSchema>,
  { db }: Ctx,
): Promise<Note> {
  if (!(await labelBaseUrl(db))) return NO_BASE_URL;
  const printer = await getPrinter(db, data.printerId);
  const { size, largeLabels } = await printTestLabel(db, data.printerId);
  // The size is named only while the second size is on, as the label popups do.
  const named = largeLabels ? `${sizeWords(size)} test label` : "Test label";
  const sent = `${named} sent to ${where(printer)}. The printer does not confirm a print: check the label that came out.`;
  if (size === "50x40") {
    return {
      tone: "ok",
      text: sent,
      details: [
        "Scan its QR code from a hand-span, 20 to 30 cm.",
        "The offsets under Fine tuning do not move a 50 × 40 mm label: if the border or the text sits off the label, count the ticks along the top and the right edge to see by how much and write it down.",
        "If a line of letters runs past the right edge, raise the text width ratio under Fine tuning. It changes the 35 × 15 mm labels too.",
      ],
    };
  }
  return {
    tone: "ok",
    text: sent,
    details: [
      "Scan its QR code. If the text or the code sits off the label, change the offsets under Fine tuning.",
    ],
  };
}

export async function printGlyphTestHandler(
  data: In<typeof printerIdSchema>,
  { db }: Ctx,
): Promise<Note> {
  const printer = await getPrinter(db, data.printerId);
  const { size, largeLabels } = await printGlyphTest(db, data.printerId);
  const named = largeLabels
    ? `${sizeWords(size)} character test`
    : "Character test";
  return {
    tone: "ok",
    text: `${named} sent to ${where(printer)}.`,
    details: [
      "Look for × ° Ø µ · é on the label. If every one printed as itself, turn on “This printer prints × ° Ø correctly” under Fine tuning.",
    ],
  };
}

export async function calibrateHandler(
  data: In<typeof printerIdSchema>,
  { db }: Ctx,
): Promise<Note> {
  const printer = await getPrinter(db, data.printerId);
  await calibrate(db, data.printerId);
  return {
    tone: "ok",
    text: `Calibration sent to ${where(printer)}. The printer feeds a few labels while it measures them.`,
  };
}

export async function cancelAllHandler(
  data: In<typeof printerIdSchema>,
  { db }: Ctx,
): Promise<Note> {
  const printer = await getPrinter(db, data.printerId);
  await cancelAll(db, data.printerId);
  return {
    tone: "ok",
    text: `Cancel sent to ${where(printer)}. It stops after the label it is printing now. Labels waiting in Bindex are not affected.`,
  };
}

export async function saveTuningHandler(
  data: In<typeof tuningSchema>,
  { db }: Ctx,
): Promise<Note> {
  const { printerId, ...values } = data;
  const printer = await updatePrinter(db, printerId, values);
  const rows = await formatRowsFor(db, printer);
  const stale = rows.filter((row) => row.state !== "installed").length;
  return {
    tone: "ok",
    text: "Saved. The next label uses these values.",
    details:
      printer.useStoredFormats && stale > 0
        ? [
            "Stored formats on the printer are out of date now. Run Install or verify under Stored formats.",
          ]
        : [],
  };
}

export type RawResult = Note & { reply: string | null };

export async function sendRawHandler(
  data: In<typeof sendRawSchema>,
  { db }: Ctx,
  context: PasswordContext = NO_PASSWORD_CONTEXT,
): Promise<RawResult> {
  // Raw ZPL and SGD commands can change the printer's own network settings and
  // passwords for good, so while sign-in is off they need the password.
  await requirePasswordWhileOff(db, { password: data.password, context });
  const printer = await getPrinter(db, data.printerId);
  const { reply } = await sendRaw(db, data.printerId, data.text);
  if (reply === null) {
    return {
      tone: "ok",
      text: `Sent to ${where(printer)}. The printer does not reply to this.`,
      reply: null,
    };
  }
  return reply === ""
    ? {
        tone: "warn",
        text: `Sent to ${where(printer)}, but it did not reply.`,
        reply: null,
      }
    : {
        tone: "ok",
        text: `Sent to ${where(printer)}. It replied:`,
        reply,
      };
}

export async function deletePrinterHandler(
  data: In<typeof printerIdSchema>,
  { db }: Ctx,
): Promise<Note> {
  const printer = await getPrinter(db, data.printerId);
  await deletePrinter(db, data.printerId);
  return {
    tone: "ok",
    text: `Deleted ${printer.name}. Its print history is kept.`,
  };
}
