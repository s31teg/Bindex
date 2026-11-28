"use client";

import { Printer, RotateCcw } from "lucide-react";
import type { Note } from "@/components/printing/note";
import { ResultNote } from "@/components/printing/note";
import { useBusyNote } from "@/components/printing/use-busy-note";
import { Button, useToast } from "@/components/ui";
import { cancelJobAction, retryAllAction, retryJobAction } from "./actions";
import { PRINTER_RECHECK_EVENT } from "./status-strip";

/**
 * A retried or cancelled label leaves the waiting list when the page
 * refreshes, taking its inline note with it, so the result is also a toast.
 */
function useReport() {
  const toast = useToast();
  return (note: Note | null) => {
    if (!note) return;
    // The printer may have come back (or gone again): let the status strip look.
    window.dispatchEvent(new Event(PRINTER_RECHECK_EVENT));
    toast.show({
      message: note.text,
      kind: note.tone === "fail" ? "error" : "success",
    });
  };
}

/** Retry, Cancel and "Print in browser instead" for one waiting label. */
export function JobActions({
  jobId,
  status,
}: {
  jobId: number;
  status: "pending" | "failed";
}) {
  const { busy, note, run } = useBusyNote();
  const report = useReport();
  return (
    <>
      <Button
        variant="secondary"
        icon={RotateCcw}
        disabled={busy !== null && busy !== "retry"}
        busy={busy === "retry"}
        busyLabel="Sending…"
        onClick={() =>
          run("retry", () => retryJobAction({ jobId })).then(report)
        }
      >
        {status === "pending" ? "Retry anyway" : "Retry"}
      </Button>
      <Button
        variant="secondary"
        href={`/labels/print?jobs=${jobId}`}
        icon={Printer}
      >
        Print in browser instead
      </Button>
      <Button
        variant="ghost"
        disabled={busy !== null && busy !== "cancel"}
        busy={busy === "cancel"}
        busyLabel="Cancelling…"
        onClick={() =>
          run("cancel", () => cancelJobAction({ jobId })).then(report)
        }
      >
        Cancel
      </Button>
      <div className="w-full">
        <ResultNote note={note} />
      </div>
    </>
  );
}

/** "Retry all" above the waiting list. */
export function RetryAll({ count }: { count: number }) {
  const { busy, note, run } = useBusyNote();
  const report = useReport();
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button
          variant="secondary"
          icon={RotateCcw}
          busy={busy === "all"}
          busyLabel="Sending…"
          onClick={() => run("all", () => retryAllAction({})).then(report)}
        >
          Retry all {count}
        </Button>
      </div>
      <ResultNote note={note} />
    </div>
  );
}
