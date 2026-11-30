import { connection } from "next/server";
import {
  describePrinterState,
  readStoredStatus,
} from "@/components/printing/printer-state";
import { PrinterStateChip } from "@/components/printing/printer-state-chip";
import { Skeleton } from "@/components/ui";
import { getCurrentUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getDefaultPrinter } from "@/server/printing/printers";

/**
 * The default printer's name and last known state, for the desktop top bar. It
 * reads the database (printers.last_status, written whenever a status is
 * checked) and never asks the printer, so it costs one query per page. With no
 * printer it reads "Set up printer". Render it under <Suspense>.
 */
export async function PrinterChip() {
  await connection();
  if (!(await getCurrentUser())) return null;
  const printer = await getDefaultPrinter(getDb());
  const now = new Date();
  if (!printer) return <PrinterStateChip kind="not-set-up" now={now} />;
  const state = describePrinterState(readStoredStatus(printer.lastStatus), now);
  return (
    <PrinterStateChip
      name={printer.name}
      kind={state.kind}
      checkedAt={state.checkedAt}
      now={now}
    />
  );
}

/** What the chip's place shows while it loads: the same 44 px height. */
export function PrinterChipSkeleton() {
  return <Skeleton className="h-11 w-40" />;
}
