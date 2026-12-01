"use client";

import { useState } from "react";
import { ActionBar } from "@/components/action-bar";
import { ConfirmDialog } from "@/components/printing/confirm-dialog";
import { ResultNote } from "@/components/printing/note";
import type { PrinterView } from "@/components/printing/types";
import { useBusyNote } from "@/components/printing/use-busy-note";
import { Button, Card, useToast } from "@/components/ui";
import { type LabelSize, sizeWords } from "@/lib/labels/sizes";
import {
  calibrateAction,
  cancelAllAction,
  printGlyphTestAction,
  printTestLabelAction,
} from "./actions";

/**
 * The line that says which size the tests print at, before the press: the roll
 * the owner said this printer holds. Null while the second size is off (the
 * card is then as it always was).
 */
export function testRollLine(
  name: string,
  largeLabels: boolean,
  roll: LabelSize,
): string | null {
  if (!largeLabels) return null;
  const size = sizeWords(roll);
  const line = `${name} has the ${size} roll in, so the test label and the character test print at ${size}.`;
  return roll === "50x40"
    ? `${line} The offsets under Fine tuning do not move them.`
    : line;
}

export function TestSection({
  printer,
  largeLabels = false,
  roll = "35x15",
}: {
  printer: PrinterView;
  /** "Print 50 × 40 mm labels too" is on. */
  largeLabels?: boolean;
  /** The roll the owner said this printer holds. */
  roll?: LabelSize;
}) {
  const [confirming, setConfirming] = useState(false);
  const { busy, note, run } = useBusyNote();
  const toast = useToast();
  const printerId = printer.id;
  const other = (key: string) => busy !== null && busy !== key;
  // On a phone the button sits in the action bar, away from the card's note, so the result is also a toast.
  const testLabel = () =>
    run("test", () => printTestLabelAction({ printerId })).then((result) => {
      if (result && window.matchMedia("(max-width: 1023px)").matches) {
        toast.show({
          message: result.text,
          kind: result.tone === "fail" ? "error" : "success",
        });
      }
    });
  // Drawn twice, so it is two buttons, each at its place's height (amendment 40): 52 px in the phone's action bar, 44 px in the card.
  const testButton = (size: "md" | "lg", className?: string) => (
    <Button
      variant="primary"
      size={size}
      className={className}
      disabled={other("test")}
      busy={busy === "test"}
      busyLabel="Sending…"
      onClick={() => void testLabel()}
    >
      Print test label
    </Button>
  );

  const rollLine = testRollLine(printer.name, largeLabels, roll);

  return (
    <>
      <Card eyebrow="Test">
        {rollLine !== null && <p className="type-small">{rollLine}</p>}
        <p className="type-small text-muted">
          The printer does not confirm what it prints, so look at the label that
          comes out.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {testButton("md", "max-lg:hidden")}
          <Button
            variant="secondary"
            disabled={other("glyphs")}
            busy={busy === "glyphs"}
            busyLabel="Sending…"
            onClick={() =>
              run("glyphs", () => printGlyphTestAction({ printerId }))
            }
          >
            Print character test
          </Button>
          <Button
            variant="secondary"
            disabled={other("calibrate")}
            busy={busy === "calibrate"}
            busyLabel="Calibrating…"
            onClick={() => setConfirming(true)}
          >
            Calibrate
          </Button>
          <Button
            variant="secondary"
            disabled={other("cancel")}
            busy={busy === "cancel"}
            busyLabel="Cancelling…"
            onClick={() => run("cancel", () => cancelAllAction({ printerId }))}
          >
            Cancel queued labels
          </Button>
        </div>
        <ResultNote note={note} />
        <ConfirmDialog
          open={confirming}
          onClose={() => setConfirming(false)}
          title="Calibrate the printer?"
          description="The printer feeds several labels while it measures the label length and re-reads its sensors. Make sure labels are loaded and the sensor sits under the gap."
          confirmLabel="Calibrate"
          onConfirm={() => {
            setConfirming(false);
            void run("calibrate", () => calibrateAction({ printerId }));
          }}
        />
      </Card>
      <div className="lg:hidden">
        <ActionBar label="Test label">{testButton("lg")}</ActionBar>
      </div>
    </>
  );
}
