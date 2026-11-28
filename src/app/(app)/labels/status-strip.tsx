"use client";

import { useEffect, useState } from "react";
import type { PrinterStateView } from "@/components/printing/printer-state";
import { PrinterStateStrip } from "@/components/printing/printer-state-strip";
import { Button } from "@/components/ui";
import { refreshStatusAction } from "../settings/printer/actions";

/**
 * The printer strip at the top of /labels. It starts from the stored status
 * and asks the printer once when the page opens, so it is not a stale answer.
 */
/** Sent by the waiting list after a retry, so the strip asks the printer again. */
export const PRINTER_RECHECK_EVENT = "bindex:printer-recheck";

export function LabelsStatusStrip({
  printerId,
  name,
  sizeMm,
  initial,
}: {
  printerId: string;
  name: string;
  sizeMm: string;
  initial: PrinterStateView;
}) {
  const [view, setView] = useState(initial);
  useEffect(() => {
    let alive = true;
    const check = () => {
      refreshStatusAction({ printerId })
        .then((result) => {
          if (alive && result.ok) setView(result.data.state);
        })
        .catch(() => {});
    };
    check();
    // A retry that went through means the printer answers now: ask again, so the
    // strip does not keep saying it refused the connection.
    window.addEventListener(PRINTER_RECHECK_EVENT, check);
    return () => {
      alive = false;
      window.removeEventListener(PRINTER_RECHECK_EVENT, check);
    };
  }, [printerId]);
  return (
    <PrinterStateStrip
      view={view}
      detail={`${name} · ${sizeMm} mm`}
      action={
        <Button variant="secondary" href="/settings/printer">
          Printer
        </Button>
      }
    />
  );
}
