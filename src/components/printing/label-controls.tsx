"use client";

import { Printer, TriangleAlert } from "lucide-react";
import {
  Fragment,
  type MouseEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";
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
import { type LabelSize, templateFor } from "@/lib/labels/sizes";
import type { LabelTemplate } from "@/lib/labels/templates";
import { showsShortSentence } from "./after-print";
import {
  browserHref,
  browserWords,
  mergeWarnings,
  printWords,
  SIZES_IN_ORDER,
  sizeButtonRole,
} from "./label-sizes";
import { type ActionOutcome, type Note, ResultNote } from "./note";
import { savedBeforePrint } from "./saved-before-print";
import { PrintResult, type RollActions } from "./sent-note";
import { useAfterPrint } from "./use-after-print";
import { UNREACHABLE_NOTE, useBusyNote } from "./use-busy-note";
import { useLatestSave } from "./use-latest-save";

const MAX_BAG_QTY = 1_000_000_000;

type NoteAction = (input: unknown) => Promise<ActionOutcome<Note>>;

/**
 * What the second label size adds to the block. With "Print 50 x 40 mm labels
 * too" off, `large` and `roll` are null and the block is what it always was.
 */
export type LabelSizesProps = {
  /** The same label as a 50 x 40 mm label: what it says, and what to warn about. */
  large: null | {
    data: FittedLabel;
    warnings: string[];
  };
  /**
   * Which roll the default printer holds, in words, and which size is the
   * primary button (the size of that roll). Null with the setting off, and
   * with no printer.
   */
  roll: null | { line: string; primary: LabelSize };
  /** What a label popup does after a label is sent. */
  afterPrint: "close" | "stay";
};

export type LabelControlsProps = Partial<LabelSizesProps> & {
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
  /**
   * Where to stick the label, under the 35 × 15 mm preview: a bin's label goes
   * on the bin's label tab or front wall (on the side wall or a lid for a bin
   * under one unit across). Null for every other label.
   */
  advice?: string | null;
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
  /**
   * The two buttons of the roll refusal: Calibrate, and "The 50 × 40 mm roll
   * is in". Without them the refusal shows its steps only.
   */
  rollActions?: RollActions;
  /** Delay before a typed bag quantity is saved. */
  saveDelayMs?: number;
  /** The page the block is drawn on, when it is not the label's own page: Print in browser's Back returns there. */
  from?: string | null;
};

/**
 * The interactive part of the label block: the preview with its caption, the
 * warnings, the bag quantity, the copies and the print buttons. "Print label"
 * sends to the default printer; "Print in browser" opens the print page. With
 * no printer set up the browser print is the primary action.
 *
 * With "Print 50 x 40 mm labels too" on (`large` is set) there are two
 * previews at one scale and a button for each size, always "Print 35 × 15 mm"
 * then "Print 50 × 40 mm". After a label is sent the result is a green notice
 * under the buttons, and in a popup the popup then closes (see after-print.ts).
 */
export function LabelControls({
  target,
  code,
  template,
  data,
  dpmm,
  glyphWidthRatio,
  warnings,
  advice = null,
  printerName,
  bag,
  primary = false,
  barLead,
  defaultCopies,
  printAction,
  saveQtyAction,
  rollActions,
  saveDelayMs = 700,
  large = null,
  roll = null,
  afterPrint = "close",
  from = null,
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
  const resultRef = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const { inPopup, closing, keepOpen } = useAfterPrint(
    print.note,
    afterPrint,
    resultRef,
  );
  // The bag quantity is typed and saved on its own: a quantity is never
  // dropped. While a save runs the newest value waits for it, and a value that
  // waits when this unmounts is saved (see pending-save.ts).
  const {
    saver,
    busy: saving,
    note: saveNote,
  } = useLatestSave<number | null>(
    (labelQty) => saveQtyAction({ itemId, labelQty }),
    "The quantity",
  );

  const kind = "itemId" in target ? "item" : "place";
  const two = large !== null;
  // With no printer, nothing says which roll is in: the 35 × 15 mm label leads.
  const primarySize: LabelSize = roll?.primary ?? "35x15";
  const hrefFor = (size: LabelSize | null) =>
    browserHref(kind, code, copies, size, from);
  const browserHrefOne = hrefFor(null);

  const inBar = primary && barLead !== undefined;

  /**
   * Print in browser: a quantity still waiting, or one whose save failed, is
   * saved before the page that reads it opens. If that fails again the page
   * does not open.
   */
  function openBrowserPrint(event: MouseEvent<HTMLAnchorElement>) {
    if (!saver.unsaved) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
      return;
    event.preventDefault();
    const href = event.currentTarget.getAttribute("href") ?? browserHrefOne;
    void (async () => {
      try {
        const refused = await savedBeforePrint(saver);
        if (refused) print.setNote(refused);
        else window.location.assign(href);
      } catch {
        print.setNote(UNREACHABLE_NOTE);
      }
    })();
  }

  /** After "The 50 × 40 mm roll is in": focus goes to the print button that now fits. */
  function focusPrint(size: LabelSize) {
    setTimeout(() => {
      const buttons = root.current?.querySelectorAll<HTMLElement>(
        `[data-print-size="${size}"]`,
      );
      for (const button of buttons ?? []) {
        if (button.offsetParent !== null) {
          button.focus();
          return;
        }
      }
    }, 0);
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
        busy={print.busy === "print:35x15"}
        busyLabel={`Sending to ${printerName}…`}
        onClick={() =>
          print.run("print:35x15", async () => {
            const refused = await savedBeforePrint(saver);
            if (refused) return { ok: true, data: refused };
            return printAction({ target, copies, size: "35x15" });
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
        href={browserHrefOne}
        disabled={needsQty}
        onClick={openBrowserPrint}
      >
        Print in browser
      </Button>
    );
  }

  /** The button of one size, with two sizes on: to the printer, or the browser when there is none. */
  function sizeButton(
    size: LabelSize,
    options: { className?: string; bar?: boolean } = {},
  ): ReactNode {
    const variant = sizeButtonRole(size, primarySize, primary);
    const key = `print:${size}`;
    const words = printWords(size);
    // The phone bar has room for the size only, and no icon: both bar buttons stay whole at 320 px.
    const shown = options.bar ? words.replace(/ mm$/, "") : words;
    if (!printerName) {
      return (
        <Button
          variant={variant}
          size="lg"
          icon={options.bar ? undefined : Printer}
          block
          className={options.className}
          href={hrefFor(size)}
          disabled={needsQty}
          aria-label={options.bar ? `${words} in browser` : browserWords(size)}
          data-print-size={size}
          onClick={openBrowserPrint}
        >
          {options.bar ? shown : browserWords(size)}
        </Button>
      );
    }
    return (
      <Button
        variant={variant}
        size="lg"
        icon={options.bar ? undefined : Printer}
        block
        className={options.className}
        aria-label={options.bar ? words : undefined}
        data-print-size={size}
        disabled={needsQty}
        busy={print.busy === key}
        held={print.busy !== null && print.busy !== key}
        busyLabel={`Sending to ${printerName}…`}
        onClick={() =>
          print.run(key, async () => {
            const refused = await savedBeforePrint(saver);
            if (refused) return { ok: true, data: refused };
            return printAction({ target, copies, size });
          })
        }
      >
        {shown}
      </Button>
    );
  }

  const result = (
    <PrintResult
      ref={resultRef}
      note={print.note}
      short={showsShortSentence(afterPrint, inPopup)}
      closing={closing}
      onKeepOpen={keepOpen}
      rollActions={rollActions}
      onNote={print.setNote}
      onRollSaved={focusPrint}
    />
  );

  return (
    <div ref={root} data-label-block="" className="flex flex-col gap-4">
      {large ? (
        // One scale: each preview grows in proportion to its label's width in mm.
        <div className="flex items-start gap-3">
          <LabelPreview
            template={template}
            data={data}
            dpmm={dpmm}
            glyphWidthRatio={glyphWidthRatio}
            size="35x15"
            copies={copies}
            fit
            className="min-w-0 flex-[35_1_0]"
          />
          <LabelPreview
            template={templateFor(template.kind, "50x40")}
            data={large.data}
            dpmm={dpmm}
            glyphWidthRatio={glyphWidthRatio}
            size="50x40"
            copies={copies}
            fit
            className="min-w-0 flex-[50_1_0]"
          />
        </div>
      ) : (
        <LabelPreview
          template={template}
          data={data}
          dpmm={dpmm}
          glyphWidthRatio={glyphWidthRatio}
          size="35x15"
          copies={copies}
          className="max-w-full"
        />
      )}
      {/* One slot for the advice and the warnings: the ids of what follows (React's useId counts the siblings) stay as they were. */}
      {(advice ||
        (large ? mergeWarnings(warnings, large.warnings) : warnings).length >
          0) && (
        <>
          {advice && (
            <p data-label-advice="" className="type-body m-0">
              {advice}
            </p>
          )}
          {(large ? mergeWarnings(warnings, large.warnings) : warnings).length >
            0 && (
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {(large ? mergeWarnings(warnings, large.warnings) : warnings).map(
                (warning) => (
                  <li
                    key={warning}
                    className="type-small flex items-start gap-2"
                  >
                    <Icon icon={TriangleAlert} size={16} className="mt-0.5" />
                    <span className="min-w-0 break-words">{warning}</span>
                  </li>
                ),
              )}
            </ul>
          )}
        </>
      )}

      {bag && itemId && (
        <div className="flex flex-col gap-2">
          <Toggle
            label="In a bag: print quantity on label"
            checked={bagOn}
            busy={saving}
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

      {two ? (
        <div className="flex flex-col gap-2">
          {printerName && roll && <p className="type-small m-0">{roll.line}</p>}
          {SIZES_IN_ORDER.map((size) => (
            <Fragment key={size}>
              {sizeButton(
                size,
                // On a phone the bar carries the primary size: the card does not repeat it.
                inBar && size === primarySize
                  ? { className: "max-lg:hidden" }
                  : {},
              )}
            </Fragment>
          ))}
          {result}
          {printerName && (
            // The caption has its own line and the two sizes sit side by side:
            // the row never breaks between them, even at 320 px.
            <div className="flex flex-col">
              <span className="type-small text-muted">Print in browser</span>
              <div className="flex flex-wrap items-center gap-x-2">
                {SIZES_IN_ORDER.map((size) => (
                  <Button
                    key={size}
                    variant="ghost"
                    href={hrefFor(size)}
                    disabled={needsQty}
                    held={print.busy !== null}
                    aria-label={browserWords(size)}
                    onClick={openBrowserPrint}
                  >
                    {size === "50x40" ? "50 × 40 mm" : "35 × 15 mm"}
                  </Button>
                ))}
              </div>
            </div>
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
        </div>
      ) : (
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
              href={browserHrefOne}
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
          {result}
        </div>
      )}
      {inBar && (
        <ActionBar label="Item actions" className="lg:hidden">
          {barLead}
          {two
            ? sizeButton(primarySize, { bar: true })
            : printButton("primary")}
        </ActionBar>
      )}
    </div>
  );
}
