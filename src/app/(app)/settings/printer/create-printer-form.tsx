"use client";

import { Printer as PrinterIcon } from "lucide-react";
import { useState } from "react";
import { ResultNote } from "@/components/printing/note";
import { toNumber, useBusyNote } from "@/components/printing/use-busy-note";
import { AddressField, Button, Card, TextField } from "@/components/ui";
import { createPrinterAction } from "./actions";

/** With no printer yet: a short form. The first printer becomes the default. */
export function CreatePrinterForm() {
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("9100");
  const { busy, note, run } = useBusyNote();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    await run("create", async () => {
      const result = await createPrinterAction({
        name,
        host,
        port: toNumber(port),
      });
      return result.ok ? { ok: true, data: result.data.note } : result;
    });
  }

  return (
    <Card eyebrow="Add a printer">
      <p className="type-small text-muted">
        Bindex sends labels to a Zebra printer over the network, on port 9100.
        Enter the printer's name and address, then test the connection.
      </p>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField
          label="Name"
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Workshop Zebra"
          autoComplete="off"
          required
        />
        <AddressField
          label="Address"
          name="host"
          mono
          value={host}
          onChange={(event) => setHost(event.target.value)}
          placeholder="192.0.2.10"
          help="An IP address or a host name, without http:// and without the port."
          required
        />
        <TextField
          label="Port"
          enterKeyHint="done"
          name="port"
          mono
          inputMode="numeric"
          value={port}
          onChange={(event) => setPort(event.target.value)}
          required
        />
        <div className="flex flex-col gap-3">
          <Button
            type="submit"
            variant="primary"
            icon={PrinterIcon}
            busy={busy === "create"}
            busyLabel="Adding…"
            block
          >
            Add printer
          </Button>
          <ResultNote note={note} />
        </div>
      </form>
    </Card>
  );
}
