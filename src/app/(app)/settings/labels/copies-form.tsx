"use client";

import { useState } from "react";
import { ResultNote } from "@/components/printing/note";
import { useBusyNote } from "@/components/printing/use-busy-note";
import { Button, Card, QuantityStepper } from "@/components/ui";
import { saveCopiesAction } from "./actions";
import { MAX_COPIES } from "./copies";

export function CopiesForm({ initial }: { initial: number }) {
  const [copies, setCopies] = useState(initial);
  const { busy, note, run } = useBusyNote();
  return (
    <Card eyebrow="Defaults">
      <div className="flex flex-col gap-2">
        <span className="type-small-strong">Copies</span>
        <QuantityStepper
          label="Copies"
          value={copies}
          max={MAX_COPIES}
          onChange={(next) => setCopies(Math.max(1, next))}
        />
        <p className="type-caption text-muted">
          How many copies the Print label button starts with. This is kept on
          this device.
        </p>
      </div>
      <div>
        <Button
          variant="secondary"
          busy={busy === "save"}
          busyLabel="Saving…"
          onClick={() => run("save", () => saveCopiesAction({ copies }))}
        >
          Save defaults
        </Button>
      </div>
      <ResultNote note={note} />
    </Card>
  );
}
