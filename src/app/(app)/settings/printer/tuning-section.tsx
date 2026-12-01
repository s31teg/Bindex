"use client";

import { useState } from "react";
import { CollapsibleCard } from "@/components/printing/collapsible-card";
import { ResultNote } from "@/components/printing/note";
import type { PrinterView } from "@/components/printing/types";
import { toNumber, useBusyNote } from "@/components/printing/use-busy-note";
import { Button, TextField, Toggle } from "@/components/ui";
import { saveTuningAction } from "./actions";

export function TuningSection({
  printer,
  largeLabels = false,
}: {
  printer: PrinterView;
  /** "Print 50 × 40 mm labels too" is on: the offsets say they do not move that label. */
  largeLabels?: boolean;
}) {
  const [offsetX, setOffsetX] = useState(String(printer.offsetX));
  const [offsetY, setOffsetY] = useState(String(printer.offsetY));
  const [nudge, setNudge] = useState(String(printer.qrYNudge));
  const [module, setModule] = useState(String(printer.qrMagnification));
  const [ratio, setRatio] = useState(String(printer.glyphWidthRatio));
  // The stored flag is the fallback (true: plain letters); the switch says the opposite.
  const [printsSymbols, setPrintsSymbols] = useState(!printer.asciiFold);
  const { busy, note, run } = useBusyNote();

  return (
    <CollapsibleCard title="Offsets and fine tuning">
      <p className="type-small text-muted">
        Measured in printer dots. Print a test label, then move everything in
        small steps until it sits inside the label.
      </p>
      {largeLabels && (
        <p className="type-small text-muted">
          The offsets move 35 × 15 mm labels only. A 50 × 40 mm label is sent
          without them.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label="X offset (dots)"
          mono
          inputMode="numeric"
          value={offsetX}
          onChange={(event) => setOffsetX(event.target.value)}
          help="0 to 80. Moves everything right."
        />
        <TextField
          label="Y offset (dots)"
          mono
          inputMode="numeric"
          value={offsetY}
          onChange={(event) => setOffsetY(event.target.value)}
          help="0 to 80. Moves everything down."
        />
        <TextField
          label="QR position nudge"
          mono
          inputMode="numeric"
          value={nudge}
          onChange={(event) => setNudge(event.target.value)}
          help="-80 to 80 dots, vertical."
        />
        <TextField
          label="QR module size"
          mono
          inputMode="numeric"
          value={module}
          onChange={(event) => setModule(event.target.value)}
          help="1 to 4 dots. 3 is standard at 203 dpi."
        />
      </div>
      <TextField
        label="Text width ratio"
        mono
        inputMode="decimal"
        value={ratio}
        onChange={(event) => setRatio(event.target.value)}
        help="How wide an average letter is compared with its height, 0.3 to 1.2. Larger shortens long names sooner."
      />
      <div className="flex flex-col gap-1">
        <Toggle
          label="This printer prints × ° Ø correctly"
          checked={printsSymbols}
          onCheckedChange={setPrintsSymbols}
        />
        <p className="type-small text-muted">
          Off, labels use plain letters instead (x for ×, deg for °). Print the
          character test under Test: if every symbol on it came out as itself,
          turn this on.
        </p>
      </div>
      <div>
        <Button
          variant="secondary"
          busy={busy === "tuning"}
          busyLabel="Saving…"
          onClick={() =>
            run("tuning", () =>
              saveTuningAction({
                printerId: printer.id,
                offsetX: toNumber(offsetX),
                offsetY: toNumber(offsetY),
                qrYNudge: toNumber(nudge),
                qrMagnification: toNumber(module),
                glyphWidthRatio: toNumber(ratio),
                asciiFold: !printsSymbols,
              }),
            )
          }
        >
          Save fine tuning
        </Button>
      </div>
      <ResultNote note={note} />
    </CollapsibleCard>
  );
}
