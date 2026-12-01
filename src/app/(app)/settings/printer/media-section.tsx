"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ConfirmDialog } from "@/components/printing/confirm-dialog";
import { ResultNote } from "@/components/printing/note";
import type { PrinterView } from "@/components/printing/types";
import {
  toNullableNumber,
  toNumber,
  useBusyNote,
} from "@/components/printing/use-busy-note";
import {
  Button,
  Card,
  Checkbox,
  Icon,
  QuantityStepper,
  SegmentedControl,
  Select,
  TextField,
} from "@/components/ui";
import { LABEL_SIZES, type LabelSize } from "@/lib/labels/sizes";
import { applyMediaAction, saveMediaAction, setRollAction } from "./actions";

const TRACKING = [
  { value: "gap", label: "Gap" },
  { value: "mark", label: "Black mark" },
  { value: "continuous", label: "Continuous" },
] as const;

/** Where the stepper starts when no darkness is saved. */
const DEFAULT_DARKNESS = 15;

const SPEEDS = [2, 3, 4, 5, 6] as const;

/** The size in dots, for the line under the two size fields. */
export function dotsLine(
  widthMm: number,
  heightMm: number,
  dpmm: number,
): string | null {
  if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm)) return null;
  if (widthMm <= 0 || heightMm <= 0) return null;
  const dots = (mm: number) => Math.round(mm * dpmm);
  return `${dots(widthMm)} × ${dots(heightMm)} dots at ${dpmm} dots per millimetre`;
}

/** After the page reloads: a roll saved elsewhere replaces the one shown, unless this card is saving one. */
export function adoptSavedRoll(
  saved: LabelSize,
  seen: LabelSize,
  saving: boolean,
): boolean {
  return saved !== seen && !saving;
}

/** What Apply to printer sends is the 35 × 15 mm roll's size: said above the button while the other roll is in. */
export const APPLY_LARGE_ROLL_WARNING =
  "The 50 × 40 mm roll is in. Apply to printer sends the 35 × 15 mm roll's size: untick “Save in the printer”, or apply it with the small roll in.";

const ROLLS = [
  { value: "35x15", label: "35 × 15 mm" },
  { value: "50x40", label: "50 × 40 mm" },
] as const;

/**
 * The Media card. While "Print 50 × 40 mm labels too" is on it starts with
 * "Roll in this printer": what the owner says the printer holds. Bindex never
 * reads the roll from the printer; it sends each size only to a printer set
 * to that roll. The width and height below stay the 35 × 15 mm roll's.
 */
export function MediaSection({
  printer,
  largeLabels = false,
  roll: savedRoll = "35x15",
}: {
  printer: PrinterView;
  /** "Print 50 × 40 mm labels too" is on. */
  largeLabels?: boolean;
  /** The roll the owner said this printer holds. */
  roll?: LabelSize;
}) {
  const rollNote = useBusyNote();
  const [roll, setRoll] = useState<LabelSize>(savedRoll);
  const [seenRoll, setSeenRoll] = useState<LabelSize>(savedRoll);
  if (adoptSavedRoll(savedRoll, seenRoll, rollNote.busy !== null)) {
    setSeenRoll(savedRoll);
    setRoll(savedRoll);
  }
  const [width, setWidth] = useState(String(printer.labelWidthMm));
  const [height, setHeight] = useState(String(printer.labelHeightMm));
  const [dpmm, setDpmm] = useState<8 | 12>(printer.dpmm);
  const [tracking, setTracking] = useState<string>(printer.mediaTracking);
  // The stepper starts at the saved darkness; with none saved the printer's own
  // stays in charge until the owner moves it.
  const [darkness, setDarkness] = useState(
    printer.darkness ?? DEFAULT_DARKNESS,
  );
  const [darknessSet, setDarknessSet] = useState(printer.darkness !== null);
  const [speed, setSpeed] = useState(
    printer.speed === null ? "" : String(printer.speed),
  );
  const [confirming, setConfirming] = useState(false);
  const [persist, setPersist] = useState(true);
  const { busy, note, run } = useBusyNote();

  const input = () => ({
    printerId: printer.id,
    dpmm,
    labelWidthMm: toNumber(width),
    labelHeightMm: toNumber(height),
    mediaTracking: tracking,
    darkness: darknessSet ? darkness : null,
    speed: toNullableNumber(speed),
  });

  return (
    <Card eyebrow="Media">
      {largeLabels ? (
        <div className="flex flex-col gap-2">
          <span className="type-small-strong">Roll in this printer</span>
          <SegmentedControl
            label="Roll in this printer"
            items={ROLLS}
            value={roll}
            onChange={(next) => {
              if (rollNote.busy !== null) return;
              const chosen = LABEL_SIZES.find((size) => size === next);
              if (!chosen || chosen === roll) return;
              const before = roll;
              setRoll(chosen);
              void rollNote.run("roll", async () => {
                const result = await setRollAction({
                  printerId: printer.id,
                  roll: chosen,
                });
                if (!result.ok || result.data.tone === "fail") setRoll(before);
                return result;
              });
            }}
          />
          <ResultNote note={rollNote.note} />
          <p className="type-caption text-muted">
            Bindex sends each size only to a printer set to that roll. Change
            this when you change the roll, after calibrating (hold PAUSE and
            CANCEL for 2 seconds, or Calibrate under Test).
          </p>
        </div>
      ) : (
        <>
          <p className="type-small m-0 text-muted">
            Bindex prints only 35 × 15 mm labels. The switch for 50 × 40 mm
            labels is in Label settings, under Label sizes.
          </p>
          <p className="m-0">
            <Link
              href="/settings/labels"
              className="type-body-strong inline-flex min-h-11 items-center text-accent underline underline-offset-2"
            >
              Turn on 50 × 40 mm labels
            </Link>
          </p>
        </>
      )}
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label="Width (mm)"
          mono
          inputMode="decimal"
          value={width}
          onChange={(event) => setWidth(event.target.value)}
        />
        <TextField
          label="Height (mm)"
          mono
          inputMode="decimal"
          value={height}
          onChange={(event) => setHeight(event.target.value)}
        />
      </div>
      <p className="type-small text-muted">
        {dotsLine(toNumber(width), toNumber(height), dpmm) ??
          "Enter the label size in millimetres."}
      </p>
      {largeLabels && (
        <p className="type-caption text-muted">
          The 35 × 15 mm roll&apos;s size. A 50 × 40 mm label always sends its
          own size.
        </p>
      )}
      <Select
        label="Resolution"
        value={String(dpmm)}
        onChange={(event) => setDpmm(event.target.value === "12" ? 12 : 8)}
        help={
          printer.info
            ? "Test connection sets this from what the printer reports."
            : "Test connection reads this from the printer."
        }
      >
        <option value="8">203 dpi (8 dots/mm)</option>
        <option value="12">300 dpi (12 dots/mm)</option>
      </Select>
      <div className="flex flex-col gap-2">
        <span className="type-small-strong">Label tracking</span>
        <SegmentedControl
          label="Label tracking"
          items={TRACKING}
          value={tracking}
          onChange={setTracking}
        />
        <p className="type-caption text-muted">
          Gap for die-cut labels, black mark for labels with a mark on the back,
          continuous for a roll with no labels.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <span className="type-small-strong">Darkness</span>
          <QuantityStepper
            label="Darkness"
            value={darkness}
            max={30}
            onChange={(next) => {
              setDarkness(next);
              setDarknessSet(true);
            }}
          />
          <p className="type-caption text-muted">
            {darknessSet
              ? "0 to 30."
              : "0 to 30. Not set: the printer uses its own."}
          </p>
        </div>
        <Select
          label="Speed"
          value={speed}
          onChange={(event) => setSpeed(event.target.value)}
          help="Inches per second."
        >
          <option value="">Printer's own</option>
          {SPEEDS.map((value) => (
            <option key={value} value={value}>
              {value} in/s
            </option>
          ))}
        </Select>
      </div>
      {largeLabels && roll === "50x40" && (
        <p className="type-small flex items-start gap-2">
          <Icon icon={TriangleAlert} size={16} className="mt-0.5" />
          <span>{APPLY_LARGE_ROLL_WARNING}</span>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={busy !== null && busy !== "save"}
          busy={busy === "save"}
          busyLabel="Saving…"
          onClick={() => run("save", () => saveMediaAction(input()))}
        >
          Save
        </Button>
        <Button
          variant="secondary"
          disabled={busy !== null && busy !== "apply"}
          busy={busy === "apply"}
          busyLabel="Applying…"
          onClick={() => setConfirming(true)}
        >
          Apply to printer
        </Button>
      </div>
      <ResultNote note={note} />
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Change the printer's settings?"
        description="This sends the label size, tracking, darkness and speed to the printer and changes its own settings. Every label printed afterwards uses them, from Bindex or from anything else."
        confirmLabel="Apply to printer"
        onConfirm={() => {
          setConfirming(false);
          void run("apply", () => applyMediaAction({ ...input(), persist }));
        }}
      >
        <Checkbox
          checked={persist}
          onChange={(event) => setPersist(event.target.checked)}
        >
          Save in the printer, so it keeps them when switched off
        </Checkbox>
      </ConfirmDialog>
    </Card>
  );
}
