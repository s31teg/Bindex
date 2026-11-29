"use client";

import { Check, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { PasswordConfirmField } from "@/components/account/password-confirm-field";
import { usePasswordGate } from "@/components/account/use-password-gate";
import { checkBaseUrl } from "@/components/printing/base-url";
import { ConfirmDialog } from "@/components/printing/confirm-dialog";
import { ResultNote } from "@/components/printing/note";
import { useBusyNote } from "@/components/printing/use-busy-note";
import { AddressField, Button, Card, Icon } from "@/components/ui";
import type { LabelTemplate } from "@/lib/labels/templates";
import { saveBaseUrlAction } from "./actions";

export function BaseUrlForm({
  current,
  template,
  signInOff = false,
}: {
  /** The address in use, or null when none is set. */
  current: string | null;
  template: LabelTemplate;
  /** Sign-in is off: a new label address needs the password. */
  signInOff?: boolean;
}) {
  const [input, setInput] = useState(current ?? "");
  const [confirming, setConfirming] = useState(false);
  const { busy, note, run } = useBusyNote();
  const gate = usePasswordGate();
  const check = input.trim() === "" ? null : checkBaseUrl(input, template);
  const changed = check?.valid === true && check.baseUrl !== current;
  const canSave = changed && check?.valid === true && check.tone !== "fail";

  function save(confirmChange: boolean) {
    void run("save", async () =>
      gate.settle(
        await saveBaseUrlAction({
          baseUrl: input,
          confirmChange,
          password: gate.password,
        }),
      ),
    );
  }

  return (
    <Card eyebrow="Label address">
      <p className="type-small text-muted">
        Every QR code carries this address plus the item's short code. Scanning
        a label opens it, so it has to reach this app from the phone.
      </p>
      <AddressField
        label="Public address"
        mono
        value={input}
        onChange={(event) => setInput(event.target.value)}
        placeholder="https://bindex.example.com"
        enterKeyHint="done"
        error={check && !check.valid ? check.message : undefined}
      />
      {check?.valid && (
        <div className="flex flex-col gap-2 rounded-md border border-wall bg-surface-2 p-3">
          <span className="type-small text-muted">A label will carry</span>
          <span className="type-code break-all text-ink">{check.example}</span>
          <p className="type-small flex items-start gap-2">
            <Icon
              icon={check.tone === "ok" ? Check : TriangleAlert}
              size={16}
              className="mt-0.5"
            />
            <span>{check.verdict}</span>
          </p>
        </div>
      )}
      <p className="type-small flex items-start gap-2">
        <Icon icon={TriangleAlert} size={16} className="mt-0.5" />
        <span>
          Labels already printed keep the address they were printed with.
          Changing it later does not change them.
        </span>
      </p>
      <PasswordConfirmField
        form="label"
        signInOff={signInOff && changed}
        value={gate.password}
        onChange={gate.setPassword}
        error={gate.error}
      />
      <div>
        <Button
          variant="primary"
          disabled={!canSave}
          busy={busy === "save"}
          busyLabel="Saving…"
          onClick={() => (current ? setConfirming(true) : save(false))}
        >
          Save address
        </Button>
      </div>
      <ResultNote note={note} />
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Change the label address?"
        description={`Labels already printed carry ${current ?? ""} and keep pointing there. If that address stops reaching this app, those labels stop working until you reprint them.`}
        confirmLabel="Change address"
        onConfirm={() => {
          setConfirming(false);
          save(true);
        }}
      />
    </Card>
  );
}
