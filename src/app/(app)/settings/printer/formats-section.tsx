"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/printing/confirm-dialog";
import { FormatList } from "@/components/printing/format-list";
import { ResultNote } from "@/components/printing/note";
import type { FormatRow, PrinterView } from "@/components/printing/types";
import { useBusyNote } from "@/components/printing/use-busy-note";
import { Button, Card, Toggle } from "@/components/ui";
import {
  installOrVerifyAction,
  removeFormatsAction,
  setStoredFormatsAction,
} from "./actions";

export function FormatsSection({
  printer,
  formats,
  renderedAt,
}: {
  printer: PrinterView;
  formats: readonly FormatRow[];
  /** ISO time the server rendered the page at (see FormatList). */
  renderedAt: string;
}) {
  const [on, setOn] = useState(printer.useStoredFormats);
  const [confirming, setConfirming] = useState(false);
  const { busy, note, run } = useBusyNote();
  const printerId = printer.id;

  return (
    <Card eyebrow="Stored formats">
      <Toggle
        label="Use formats stored on the printer"
        checked={on}
        disabled={busy !== null}
        onCheckedChange={(next) => {
          setOn(next);
          void run("switch", async () => {
            const result = await setStoredFormatsAction({
              printerId,
              useStoredFormats: next,
            });
            // The switch shows what is saved: put it back when saving failed.
            if (!result.ok || result.data.tone === "fail") setOn(!next);
            return result;
          });
        }}
      />
      <p className="type-small text-muted">
        With stored formats the label layout lives in the printer, so a print
        job is only the text and the QR payload. Without them every print sends
        the whole label.
      </p>
      <FormatList formats={formats} renderedAt={renderedAt} />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={busy !== null && busy !== "install"}
          busy={busy === "install"}
          busyLabel="Checking the printer…"
          onClick={() =>
            run("install", () => installOrVerifyAction({ printerId }))
          }
        >
          Install or verify
        </Button>
        <Button
          variant="danger-ghost"
          disabled={busy !== null && busy !== "remove"}
          busy={busy === "remove"}
          busyLabel="Removing…"
          onClick={() => setConfirming(true)}
        >
          Remove Bindex formats
        </Button>
      </div>
      <ResultNote note={note} />
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Remove Bindex formats?"
        description="This deletes the Bindex label formats from the printer's memory. Files that Bindex did not install are left alone. Prints then send the whole label until you install the formats again."
        confirmLabel="Remove formats"
        tone="danger"
        onConfirm={() => {
          setConfirming(false);
          void run("remove", () => removeFormatsAction({ printerId }));
        }}
      />
    </Card>
  );
}
