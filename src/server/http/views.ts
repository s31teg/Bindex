import "server-only";
import type { PrintJob, PrintResult } from "@/server/printing/jobs";
import type { Printer } from "@/server/printing/printers";

/**
 * Response shapes for rows whose database form is awkward in JSON.
 */

/**
 * A printer as JSON: the numeric columns the driver returns as text (label
 * size, glyph ratio) become numbers.
 */
export function printerView(printer: Printer) {
  return {
    ...printer,
    labelWidthMm: Number(printer.labelWidthMm),
    labelHeightMm: Number(printer.labelHeightMm),
    glyphWidthRatio: Number(printer.glyphWidthRatio),
  };
}

/** A print job without the ZPL it sent (long, and only useful when debugging a printer). */
export function jobView<T extends PrintJob>(job: T): Omit<T, "zpl"> {
  const { zpl: _zpl, ...rest } = job;
  return rest;
}

/**
 * The outcome of a print call. `ok` is true only when every job was sent: a
 * printer that did not take a label is recorded as a failed job (waiting for
 * a retry), not as an HTTP error.
 */
export function printResultView(result: PrintResult) {
  return {
    ok: result.jobs.every((job) => job.status === "sent"),
    mode: result.mode,
    printerId: result.printerId,
    warnings: result.warnings,
    jobs: result.jobs.map(jobView),
  };
}
