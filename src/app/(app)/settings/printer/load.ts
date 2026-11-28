import "server-only";
import {
  describePrinterState,
  readStoredStatus,
} from "@/components/printing/printer-state";
import type {
  FormatRow,
  PrinterChoice,
  PrinterView,
} from "@/components/printing/types";
import type { Database } from "@/server/db/types";
import {
  getPrinter,
  listInstalledFormats,
  listPrinters,
  type Printer,
  profileFor,
} from "@/server/printing/printers";
import { listFormats } from "@/server/printing/zpl";

/** A printer row as plain data for the screen. */
export function toPrinterView(printer: Printer): PrinterView {
  const info = printer.lastInfo as Partial<
    NonNullable<PrinterView["info"]>
  > | null;
  return {
    id: printer.id,
    name: printer.name,
    host: printer.host,
    port: printer.port,
    dpmm: printer.dpmm === 12 ? 12 : 8,
    labelWidthMm: Number(printer.labelWidthMm),
    labelHeightMm: Number(printer.labelHeightMm),
    mediaTracking: printer.mediaTracking,
    darkness: printer.darkness,
    speed: printer.speed,
    offsetX: printer.offsetX,
    offsetY: printer.offsetY,
    qrYNudge: printer.qrYNudge,
    qrMagnification: printer.qrMagnification,
    glyphWidthRatio: Number(printer.glyphWidthRatio),
    asciiFold: printer.asciiFold,
    useStoredFormats: printer.useStoredFormats,
    isDefault: printer.isDefault,
    info:
      info &&
      typeof info.model === "string" &&
      typeof info.dpmm === "number" &&
      typeof info.checkedAt === "string"
        ? {
            model: info.model,
            dpmm: info.dpmm,
            checkedAt: info.checkedAt,
          }
        : null,
    state: describePrinterState(readStoredStatus(printer.lastStatus)),
  };
}

/**
 * The stored formats this printer should hold, each marked from what Bindex
 * last recorded: installed (the recorded layout matches today's), out of date
 * (recorded, but the layout or the printer's settings changed since) or
 * missing (never installed, or a check found it gone). This is the last known
 * state; "Install or verify" asks the printer.
 */
export async function formatRowsFor(
  db: Database,
  printer: Printer,
): Promise<FormatRow[]> {
  const recorded = new Map(
    (await listInstalledFormats(db, printer.id)).map((row) => [
      row.formatName,
      row,
    ]),
  );
  return listFormats(profileFor(printer)).map((format) => {
    const row = recorded.get(format.name);
    return {
      name: format.name,
      kind: format.kind,
      tier: format.tier,
      state: !row
        ? "missing"
        : row.layoutHash === format.hash
          ? "installed"
          : "outdated",
      verifiedAt: row?.verifiedAt ? row.verifiedAt.toISOString() : null,
    };
  });
}

export type PrinterPageData = {
  choices: PrinterChoice[];
  printer: PrinterView | null;
  formats: FormatRow[];
};

/** Everything /settings/printer shows: the chosen printer (the default unless one is asked for). */
export async function loadPrinterPage(
  db: Database,
  requestedId?: string,
): Promise<PrinterPageData> {
  const all = await listPrinters(db);
  const choices = all.map((p) => ({
    id: p.id,
    name: p.name,
    isDefault: p.isDefault,
  }));
  let chosen: Printer | undefined = all[0];
  if (requestedId) {
    try {
      chosen = await getPrinter(db, requestedId);
    } catch {
      // An unknown id falls back to the default.
    }
  }
  if (!chosen) return { choices, printer: null, formats: [] };
  return {
    choices,
    printer: toPrinterView(chosen),
    formats: await formatRowsFor(db, chosen),
  };
}
