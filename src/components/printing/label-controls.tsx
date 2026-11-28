"use client";

import { Printer, TriangleAlert } from "lucide-react";
import { type MouseEvent, type ReactNode, useState } from "react";
import { ActionBar } from "@/components/action-bar";
import { LabelPreview } from "@/components/label-preview";
import {
  Button,
  Icon,
  QuantityStepper,
  TextField,
  Toggle,
} from "@/components/ui";
import type { FittedLabel } from "@/lib/labels/fit";
import type { LabelTemplate } from "@/lib/labels/templates";
import { type ActionOutcome, type Note, ResultNote } from "./note";
import { UNREACHABLE_NOTE, useBusyNote } from "./use-busy-note";
import { useLatestSave } from "./use-latest-save";

const MAX_BAG_QTY = 1_000_000_000;

type NoteAction = (input: unknown) => Promise<ActionOutcome<Note>>;

export type LabelControlsProps = {
  /** What the label is for: an item or a place. Plain data. */
  target: { itemId: string } | { locationId: string };
  /** The short code in the QR address, for the browser print link. */
  code: string;
  template: LabelTemplate;
  data: FittedLabel;
  dpmm: 8 | 12;
  /**
   * The glyph advance ratio `data` was fitted with: the default printer's, or
   * DEFAULT_PRINTER_GLYPH_WIDTH_RATIO with no printer. The preview must draw
   * with it, or a line fitted for a narrower font is drawn wider than it prints.
   */
  glyphWidthRatio: number;
  /** Things to know about the label, in words: a shortened line, a smaller QR. */
  warnings: readonly string[];
  /** The default printer's name; null when none is set up. */
  printerName: string | null;
  /**
   * Parts only: whether the label states a quantity, and which. `qty` is the
   * pack size when the part has one, and null when nothing says how many a bag
   * holds: the owner then types it, and nothing is saved until they do.
   */
  bag: { on: boolean; qty: number | null } | null;
  /** Whether Print label is the screen's one primary button. Default: no, it is secondary. */
  primary?: boolean;
  /**
   * Phone: puts the primary Print label in an ActionBar above the tab bar,
   * after this node (the secondary Reorder or Open store page), and makes the
   * in-card button secondary. From 1024 px the bar is not shown and the
   * in-card button is the primary. Needs `primary`.
   */
  barLead?: ReactNode;
  /** Copies to start with. */
  defaultCopies: number;
  printAction: NoteAction;
  saveQtyAction: NoteAction;
  /** Delay before a typed bag quantity is saved. */
  saveDelayMs?: number;
};

/**
 * The interactive part of the label block: the preview with its caption, the
 * warnings, the bag quantity, the copies and the print buttons. "Print label"
 * sends to the default printer; "Print in browser" opens the print page. With
 * no printer set up the browser print is the primary action.
 */
export function LabelControls({
  target,
  code,
  template,
  data,
  dpmm,
  glyphWidthRatio,
  warnings,
  printerName,
  bag,
  primary = false,
  barLead,
  defaultCopies,
  printAction,
  saveQtyAction,
  saveDelayMs = 700,
}: LabelControlsProps) {
  const [copies, setCopies] = useState(Math.max(1, defaultCopies));
  const [bagOn, setBagOn] = useState(bag?.on ?? false);
  const [qty, setQty] = useState<number | null>(bag?.qty ?? null);
  // With no number to start from, the quantity is typed, not stepped from a guess.
  const [typed, setTyped] = useState<string | null>(
    bag?.qty === null || bag === null ? "" : null,
  );
  const needsQty = bagOn && qty === null;
  const itemId = "itemId" in target ? target.itemId : null;
  const print = useBusyNote();
  // The bag quantity is typed and saved on its own: a quantity is never
  // dropped. While a save runs the newest value waits for it, and a value that
  // waits when this unmounts is saved (see pending-save.ts).
  const {
    saver,
    busy: saving,
    note: saveNote,
  } = useLatestSave<number | null>((labelQty) =>
    saveQtyAction({ itemId, labelQty }),
  );

  const kind = "itemId" in target ? "item" : "place";
  const browserHref = `/labels/print?${kind}=${encodeURIComponent(code)}&copies=${copies}`;

  /**
   * Saves what was typed and waits until it is in, so the print job and the
   * print page read the latest quantity. Null means printing may go on; a note
   * means it may not, and says so.
   */
  async function savedBeforePrint(): Promise<Note | null> {
    const result = await saver.flush();
    if (result?.tone !== "fail") return null;
    return {
      tone: "fail",
      text: "Not printed. The quantity in the bag was not saved.",
    };
  }

  const inBar = primary && barLead !== undefined;

  /** Print in browser: a quantity still waiting is saved before the page that reads it opens. */
  function openBrowserPrint(event: MouseEvent<HTMLAnchorElement>) {
    if (!saver.busy) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
      return;
    event.preventDefault();
    void (async () => {
      try {
        const refused = await savedBeforePrint();
        if (refused) print.setNote(refused);
        else window.location.assign(browserHref);
      } catch {
        print.setNote(UNREACHABLE_NOTE);
      }
    })();
  }

  /** Print label to the printer, or Print in browser when there is none. */
  function printButton(
    variant: "primary" | "secondary",
    className?: string,
  ): ReactNode {
    return printerName ? (
      <Button
        variant={variant}
        size="lg"
        icon={Printer}
        block
        className={className}
        disabled={needsQty}
        busy={print.busy === "print"}
        busyLabel={`Sending to ${printerName}…`}
        onClick={() =>
          print.run("print", async () => {
            const refused = await savedBeforePrint();
            if (refused) return { ok: true, data: refused };
            return printAction({ target, copies });
          })
        }
      >
        Print label
      </Button>
    ) : (
      <Button
        variant={variant}
        size="lg"
        icon={Printer}
        block
        className={className}
        href={browserHref}
        disabled={needsQty}
        onClick={openBrowserPrint}
      >
        Print in browser
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <LabelPreview
        template={template}
        data={data}
        dpmm={dpmm}
        glyphWidthRatio={glyphWidthRatio}
        copies={copies}
        className="max-w-full"
      />
      {warnings.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {warnings.map((warning) => (
            <li key={warning} className="type-small flex items-start gap-2">
              <Icon icon={TriangleAlert} size={16} className="mt-0.5" />
              <span className="min-w-0 break-words">{warning}</span>
            </li>
          ))}
        </ul>
      )}

      {bag && itemId && (
        <div className="flex flex-col gap-2">
          <Toggle
            label="In a bag: print quantity on label"
            checked={bagOn}
            disabled={saving}
            onCheckedChange={(next) => {
              setBagOn(next);
              saver.cancel();
              // What the last print said is about the old label.
              print.setNote(null);
              // Switching on without a number to use saves nothing: the label
              // would otherwise state a quantity nobody entered.
              if (next && qty === null) return;
              saver.submit(next ? qty : null);
            }}
          />
          {bagOn &&
            (typed !== null ? (
              <TextField
                label="Pieces in the bag"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                value={typed}
                help={
                  qty === null
                    ? "Enter how many pieces the bag holds. The label states it."
                    : undefined
                }
                onChange={(event) => {
                  const text = event.target.value.replace(/\D/g, "");
                  setTyped(text);
                  const value = text === "" ? null : Number(text);
                  const valid =
                    value !== null && value >= 1 && value <= MAX_BAG_QTY;
                  setQty(valid ? value : null);
                  print.setNote(null);
                  if (valid) saver.type(value, saveDelayMs);
                  else saver.cancel();
                }}
              />
            ) : (
              <QuantityStepper
                label="Pieces in the bag"
                stepLabels={{
                  down: "One fewer piece in the bag",
                  up: "One more piece in the bag",
                }}
                value={qty ?? 1}
                step={1}
                max={MAX_BAG_QTY}
                onChange={(next) => {
                  const value = Math.max(1, next);
                  setQty(value);
                  print.setNote(null);
                  saver.type(value, saveDelayMs);
                }}
              />
            ))}
          <ResultNote note={saveNote} />
        </div>
      )}

      <div className="flex flex-col gap-2">
        <span className="type-small-strong">Copies</span>
        <QuantityStepper
          label="Copies"
          stepLabels={{ down: "Fewer copies", up: "More copies" }}
          value={copies}
          max={100}
          onChange={(next) => setCopies(Math.max(1, next))}
        />
      </div>

      <div className="flex flex-col gap-2">
        {inBar
          ? // On a phone the bar below carries Print label, so the card does not
            // repeat it (a screen reader would hear it twice). From 1024 px
            // there is no bar: Print label is the primary here.
            printButton("primary", "max-lg:hidden")
          : printButton(primary ? "primary" : "secondary")}
        {printerName && (
          <Button
            variant={primary && !inBar ? "secondary" : "ghost"}
            size="lg"
            block
            href={browserHref}
            disabled={needsQty}
            onClick={openBrowserPrint}
          >
            Print in browser
          </Button>
        )}
        {!printerName && (
          <p className="type-small text-muted">
            No printer is set up, so labels print from the browser.{" "}
            <a
              href="/settings/printer"
              className="inline-flex min-h-11 items-center text-accent underline underline-offset-2"
            >
              Set up a printer
            </a>
          </p>
        )}
        {needsQty && (
          <p className="type-small m-0 text-muted">
            Enter the pieces in the bag to print.
          </p>
        )}
        <ResultNote note={print.note} />
      </div>
      {inBar && (
        <ActionBar label="Item actions" className="lg:hidden">
          {barLead}
          {printButton("primary")}
        </ActionBar>
      )}
    </div>
  );
}
