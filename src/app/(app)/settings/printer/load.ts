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
import type { LabelSize } from "@/lib/labels/sizes";
import type { Database } from "@/server/db/types";
import {
  expectedFormats,
  getPrinter,
  listInstalledFormats,
  listPrinters,
  type Printer,
} from "@/server/printing/printers";
import { loadRollState, rollOf } from "@/server/printing/roll-state";

/** A printer row as plain data for the screen. */
export function toPrinterView(printer: Printer, now: Date): PrinterView {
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
    state: describePrinterState(readStoredStatus(printer.lastStatus), now),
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
  // The three 50 x 40 mm formats are listed only while that size is on and
  // this printer holds that roll, or already holds one of them.
  const formats = await expectedFormats(db, printer, {
    present: recorded.keys(),
  });
  return formats.map((format) => {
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
  /** "Print 50 x 40 mm labels too" is on: the Media card asks which roll the printer holds. */
  largeLabels: boolean;
  /** The roll the owner said this printer holds (35 x 15 mm unless set). */
  roll: LabelSize;
  /** ISO time this was read at: the "now" the screen counts ages from until the browser takes over. */
  renderedAt: string;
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
  const rolls = await loadRollState(db);
  const now = new Date();
  const renderedAt = now.toISOString();
  if (!chosen) {
    return {
      choices,
      printer: null,
      formats: [],
      largeLabels: rolls.enabled,
      roll: "35x15",
      renderedAt,
    };
  }
  return {
    choices,
    printer: toPrinterView(chosen, now),
    formats: await formatRowsFor(db, chosen),
    largeLabels: rolls.enabled,
    roll: rollOf(rolls, chosen),
    renderedAt,
  };
}
