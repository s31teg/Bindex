"use client";

import { useState } from "react";
import { ResultNote } from "@/components/printing/note";
import { useBusyNote } from "@/components/printing/use-busy-note";
import { Card, Toggle } from "@/components/ui";
import { saveLargeLabelsAction } from "./actions";

/**
 * "Print 50 × 40 mm labels too": an instance-wide switch, off by default. It
 * saves on change. Turning it off sets every printer back to the 35 × 15 mm
 * roll, and the note says so (and names any 50 × 40 mm labels still waiting).
 */
export function LabelSizesForm({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const { busy, note, run } = useBusyNote();
  return (
    <Card eyebrow="Label sizes">
      <Toggle
        label="Print 50 × 40 mm labels too"
        checked={on}
        busy={busy !== null}
        onCheckedChange={(next) => {
          setOn(next);
          void run("save", async () => {
            const result = await saveLargeLabelsAction({ largeLabels: next });
            // The switch shows what is saved: put it back when saving failed.
            if (!result.ok || result.data.tone === "fail") setOn(!next);
            return result;
          });
        }}
      />
      <p className="type-small text-muted">
        For bottles, cupboards, drawers and anything with room. Every label
        popup then has a button for each size. In Printer settings, say which
        roll each printer holds.
      </p>
      <ResultNote note={note} />
    </Card>
  );
}
