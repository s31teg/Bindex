"use client";

import { useState } from "react";
import { PasswordConfirmField } from "@/components/account/password-confirm-field";
import { usePasswordGate } from "@/components/account/use-password-gate";
import { CollapsibleCard } from "@/components/printing/collapsible-card";
import { ConfirmDialog } from "@/components/printing/confirm-dialog";
import { type Note, ResultNote } from "@/components/printing/note";
import { visibleReply } from "@/components/printing/raw-reply";
import type { PrinterView } from "@/components/printing/types";
import { useBusyNote } from "@/components/printing/use-busy-note";
import { Button, TextArea, useToast } from "@/components/ui";
import { deletePrinterAction, sendRawAction } from "./actions";

export function AdvancedSection({
  printer,
  signInOff = false,
}: {
  printer: PrinterView;
  /** Sign-in is off: raw commands need the password. */
  signInOff?: boolean;
}) {
  const [text, setText] = useState("");
  const [reply, setReply] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { busy, note, run } = useBusyNote();
  const gate = usePasswordGate();
  const toast = useToast();
  const printerId = printer.id;

  return (
    <CollapsibleCard title="Advanced">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <h3 className="type-body-strong">Send raw ZPL</h3>
          <p className="type-small text-muted">
            Sends exactly what you type to the printer, up to 5000 characters. A
            command that makes the printer answer, like ~HS, shows its reply.
          </p>
          <TextArea
            label="ZPL"
            mono
            rows={4}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="~HS"
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
          />
          <PasswordConfirmField
            form="raw"
            signInOff={signInOff}
            value={gate.password}
            onChange={gate.setPassword}
            error={gate.error}
          />
          <div>
            <Button
              variant="secondary"
              disabled={text.trim() === ""}
              busy={busy === "raw"}
              busyLabel="Sending…"
              onClick={() => {
                setReply(null);
                void run("raw", async () => {
                  const result = gate.settle(
                    await sendRawAction({
                      printerId,
                      text,
                      password: gate.password,
                    }),
                  );
                  if (!result.ok) return result;
                  const { reply: answer, ...rest } = result.data;
                  setReply(answer);
                  return { ok: true, data: rest as Note };
                });
              }}
            >
              Send
            </Button>
          </div>
          <ResultNote note={note} />
          {reply !== null && (
            <pre className="type-code m-0 max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-md border border-wall bg-surface-2 p-3">
              {visibleReply(reply)}
            </pre>
          )}
        </div>
        <div className="flex flex-col gap-3 border-line border-t pt-4">
          <h3 className="type-body-strong">Delete this printer</h3>
          <p className="type-small text-muted">
            Removes {printer.name} from Bindex. Its print history is kept. The
            printer itself is not touched.
          </p>
          <div>
            <Button variant="danger-ghost" onClick={() => setConfirming(true)}>
              Delete printer
            </Button>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={`Delete ${printer.name}?`}
        description="Labels will not print until you add a printer again. Labels still waiting for this printer stay in the waiting list."
        confirmLabel="Delete printer"
        tone="danger"
        onConfirm={() => {
          setConfirming(false);
          // The page switches to the add-printer form, so say it in a toast too.
          void run("delete", () => deletePrinterAction({ printerId })).then(
            (result) => {
              if (result?.tone === "ok") toast.show({ message: result.text });
            },
          );
        }}
      />
    </CollapsibleCard>
  );
}
