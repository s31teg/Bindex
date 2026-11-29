"use client";

import { useState } from "react";
import { ResultNote } from "@/components/printing/note";
import { useBusyNote } from "@/components/printing/use-busy-note";
import { Card, SegmentedControl } from "@/components/ui";
import { saveAfterPrintAction } from "./actions";

const CHOICES = [
  { value: "close", label: "Close the popup" },
  { value: "stay", label: "Keep it open" },
] as const;

/**
 * "After printing": what a label popup does once a label is sent. It saves on
 * change. Close is the default.
 */
export function AfterPrintForm({ initial }: { initial: "close" | "stay" }) {
  const [value, setValue] = useState<"close" | "stay">(initial);
  const { busy, note, run } = useBusyNote();
  return (
    <Card eyebrow="After printing">
      <SegmentedControl
        label="After printing"
        items={CHOICES}
        value={value}
        onChange={(next) => {
          if (busy !== null || (next !== "close" && next !== "stay")) return;
          const before = value;
          setValue(next);
          void run("save", async () => {
            const result = await saveAfterPrintAction({ afterPrint: next });
            if (!result.ok || result.data.tone === "fail") setValue(before);
            return result;
          });
        }}
      />
      <p className="type-small text-muted">
        After a label is sent from a popup, a green notice says so. Then the
        popup closes after 3 seconds, or stays open for another label. The item
        page's Label card never closes.
      </p>
      <ResultNote note={note} />
    </Card>
  );
}
