"use client";

import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ResultNote } from "@/components/printing/note";
import { PrinterStateStrip } from "@/components/printing/printer-state-strip";
import type { PrinterView, StatusResult } from "@/components/printing/types";
import { UNREACHABLE_NOTE } from "@/components/printing/use-busy-note";
import { Button, Card, KeyValue, KeyValueList } from "@/components/ui";
import { type LabelSize, sizeLine } from "@/lib/labels/sizes";
import { refreshStatusAction } from "./actions";

/** How often the status refreshes while the page is open and visible. */
export const STATUS_INTERVAL_MS = 10_000;

export function StatusSection({
  printer,
  roll = null,
}: {
  printer: PrinterView;
  /** The roll the owner said this printer holds, while "Print 50 × 40 mm labels too" is on; otherwise null. */
  roll?: LabelSize | null;
}) {
  const [state, setState] = useState(printer.state);
  const [labelLengthMm, setLabelLengthMm] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const inFlight = useRef(false);

  const check = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setChecking(true);
    try {
      const result = await refreshStatusAction({ printerId: printer.id });
      if (result.ok) {
        const data: StatusResult = result.data;
        setState(data.state);
        setLabelLengthMm(data.labelLengthMm);
        setFailure(null);
      } else {
        setFailure(result.error.message);
      }
    } catch {
      setFailure(UNREACHABLE_NOTE.text);
    } finally {
      inFlight.current = false;
      setChecking(false);
    }
  }, [printer.id]);

  useEffect(() => {
    // Ask once when the page opens, then every 10 seconds while it is visible.
    void check();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void check();
    }, STATUS_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check]);

  return (
    <div className="flex flex-col gap-3">
      <PrinterStateStrip
        view={state}
        detail={`${printer.name} · ${sizeLine(printer.labelWidthMm, printer.labelHeightMm, roll)}`}
        action={
          <Button
            variant="secondary"
            icon={RefreshCw}
            busy={checking}
            busyLabel="Checking…"
            onClick={() => void check()}
          >
            Refresh
          </Button>
        }
      />
      {labelLengthMm !== null && (
        <p className="type-small m-0 text-muted">
          The printer measures its labels as {labelLengthMm} mm long.
        </p>
      )}
      <ResultNote
        note={
          failure
            ? { tone: "fail", text: `Could not read the status. ${failure}` }
            : null
        }
      />
      {/* The facts the strip does not carry: for the wide screen, where there is room. */}
      <Card eyebrow="Printer" className="hidden lg:flex">
        <KeyValueList>
          <KeyValue label="Model" mono={printer.info !== null}>
            {printer.info?.model ?? "Not read yet"}
          </KeyValue>
          <KeyValue label="Resolution" mono>
            {printer.dpmm} dots/mm
          </KeyValue>
          <KeyValue label="Status">{state.title}</KeyValue>
          <KeyValue label="Media">
            {MEDIA_WORDS[state.media ?? "unknown"]}
          </KeyValue>
          <KeyValue label="Head">
            {HEAD_WORDS[state.head ?? "unknown"]}
          </KeyValue>
        </KeyValueList>
        <p className="type-caption m-0 text-muted">
          Refreshes every 10 seconds while this page is open.
        </p>
      </Card>
    </div>
  );
}

const MEDIA_WORDS = { ok: "OK", out: "Out of labels", unknown: "Not known" };
const HEAD_WORDS = { closed: "Closed", open: "Open", unknown: "Not known" };
