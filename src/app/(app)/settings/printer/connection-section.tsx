"use client";

import { useState } from "react";
import { ResultNote } from "@/components/printing/note";
import type { PrinterView } from "@/components/printing/types";
import { toNumber, useBusyNote } from "@/components/printing/use-busy-note";
import { AddressField, Button, Card, TextField } from "@/components/ui";
import { saveConnectionAction, testConnectionAction } from "./actions";

export function ConnectionSection({ printer }: { printer: PrinterView }) {
  const [name, setName] = useState(printer.name);
  const [host, setHost] = useState(printer.host);
  const [port, setPort] = useState(String(printer.port));
  const { busy, note, run } = useBusyNote();
  const dirty =
    name !== printer.name ||
    host !== printer.host ||
    port !== String(printer.port);

  const save = () =>
    saveConnectionAction({
      printerId: printer.id,
      name,
      host,
      port: toNumber(port),
    });

  return (
    <Card eyebrow="Connection">
      <TextField
        label="Name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        autoComplete="off"
      />
      <AddressField
        label="Address"
        mono
        value={host}
        onChange={(event) => setHost(event.target.value)}
        help="An IP address or a host name, without http:// and without the port."
      />
      <TextField
        label="Port"
        enterKeyHint="done"
        mono
        inputMode="numeric"
        value={port}
        onChange={(event) => setPort(event.target.value)}
        help="Zebra printers listen on 9100."
      />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={!dirty || busy !== null}
          busy={busy === "save"}
          busyLabel="Saving…"
          onClick={() => run("save", save)}
        >
          Save
        </Button>
        <Button
          variant="secondary"
          disabled={busy !== null && busy !== "test"}
          busy={busy === "test"}
          busyLabel="Testing…"
          onClick={() =>
            run("test", async () => {
              if (dirty) {
                const saved = await save();
                if (!saved.ok || saved.data.tone === "fail") return saved;
              }
              return testConnectionAction({ printerId: printer.id });
            })
          }
        >
          Test connection
        </Button>
      </div>
      <ResultNote note={note} />
    </Card>
  );
}
