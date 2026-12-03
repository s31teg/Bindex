"use client";

import { Printer } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { onBackNavigate } from "@/components/back/back-press";
import { type Note, ResultNote } from "@/components/printing/note";
import { useBusyNote } from "@/components/printing/use-busy-note";
import { Button } from "@/components/ui";
import { type LabelSize, sizeWords } from "@/lib/labels/sizes";
import { finishJobsAction, recordBrowserPrintAction } from "../actions";

export type PrintToolbarProps = {
  /** Where the page's Back goes, with its words: the header's own answer, so the button agrees with it. */
  back: { href: string; to: string };
  /** What was drawn, for the print history. */
  labels: {
    target: { itemId: string } | { locationId: string };
    copies: number;
    size: LabelSize;
  }[];
  /** The size of every label on the sheet. */
  size: LabelSize;
  /** Waiting labels of the other size, which this sheet does not draw. */
  other: { words: string; href: string } | null;
  /** Waiting labels this page replaces; they can be taken off the list afterwards. */
  jobIds: number[];
  count: number;
};

/**
 * The screen-only toolbar: Print calls window.print and records the print in
 * the history. Screen only: the print CSS hides it. The record is sent before
 * the dialog opens and does not wait, because some phones only allow
 * window.print() straight from a tap.
 */
export function PrintToolbar({
  back,
  labels,
  jobIds,
  count,
  size,
  other,
}: PrintToolbarProps) {
  const record = useBusyNote();
  const finish = useBusyNote();
  const [printed, setPrinted] = useState(false);

  function print() {
    setPrinted(true);
    void record.run("record", () => recordBrowserPrintAction({ labels }));
    window.print();
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" size="lg" icon={Printer} onClick={print}>
          {count === 1 ? "Print label" : `Print ${count} labels`}
        </Button>
        <Button
          variant="ghost"
          size="lg"
          // The words hold a name the owner chose (an item, a place): they wrap instead of widening the page.
          wrap
          href={back.href}
          onNavigate={onBackNavigate(back.href)}
        >
          {`Back to ${back.to}`}
        </Button>
      </div>
      <p className="type-small text-muted">
        In the print dialog choose the {sizeWords(size)} label size, set margins
        to None and scale to 100 %. Each label prints on its own page.
      </p>
      {other && (
        <p className="type-small">
          <Link
            href={other.href as Route}
            className="inline-flex min-h-11 items-center text-accent underline underline-offset-2"
          >
            {other.words}
          </Link>
        </p>
      )}
      <ResultNote note={record.note as Note | null} />
      {printed && jobIds.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="type-small">
            Did they print? Take them off the waiting list so they are not sent
            to the printer later.
          </p>
          <div>
            <Button
              variant="secondary"
              busy={finish.busy === "finish"}
              busyLabel="Removing…"
              onClick={() =>
                finish.run("finish", () => finishJobsAction({ jobIds }))
              }
            >
              Remove from waiting labels
            </Button>
          </div>
          <ResultNote note={finish.note} />
        </div>
      )}
    </div>
  );
}
