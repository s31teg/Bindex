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
  size,
  initial,
}: {
  printerId: string;
  name: string;
  /** "35×15 mm", or "50 × 40 mm roll" when the owner said that roll is in. */
  size: string;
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
      detail={`${name} · ${size}`}
      action={
        <Button variant="secondary" href="/settings/printer">
          Printer
        </Button>
      }
    />
  );
}
