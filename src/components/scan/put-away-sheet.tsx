"use client";

import {
  ChevronRight,
  MapPin,
  Plus,
  Printer,
  ScanLine,
  Undo2,
} from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  calibrateForRollAction,
  printLabelAction,
  setRollAction,
} from "@/app/(app)/labels/actions";
import {
  forgetPairing,
  putAwayStock,
  putAwayViewAction,
  putPlaces,
  undoFromScan,
} from "@/app/(app)/scan/actions";
import { PartPicture } from "@/components/part-picture";
import { PhotoFrame } from "@/components/photo-frame";
import { PlacePicker } from "@/components/places/place-picker";
import { showsShortSentence } from "@/components/printing/after-print";
import { LabelBlockNotice } from "@/components/printing/label-block-notice";
import { LabelSheetContext } from "@/components/printing/label-sheet-context";
import type { Note } from "@/components/printing/note";
import { PrintResult } from "@/components/printing/sent-note";
import { useAfterPrint } from "@/components/printing/use-after-print";
import { useBusyNote } from "@/components/printing/use-busy-note";
import {
  BottomSheet,
  Button,
  Chip,
  ChoiceChips,
  Icon,
  Qty,
  QuantityStepper,
  Skeleton,
  StockGlyph,
  useToast,
  VisuallyHidden,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import type { LabelSize } from "@/lib/labels/sizes";
import type { PlaceOption } from "@/lib/place-options";
import { DONE_REGION, DoneNote } from "./done-note";
import {
  type AddButton,
  addButton,
  addedStatus,
  addedToast,
  addFailureText,
  amountError,
  chipsKeepingOwnName,
  closedLine,
  controlsLocked,
  endingRow,
  foundByParts,
  type LabelLine,
  LOCKED_LINE,
  labelLine,
  MAX_AMOUNT,
  NO_PLACE_STATUS,
  nameOf,
  OTHER_PLACE,
  placeChips,
  placeLink,
  placeSentence,
  putKeyOf,
  quantityLine,
  queuedCopies,
  recordedCopies,
  rememberedStatus,
  showsPath,
  stepperFor,
  tookBackToast,
  unpairedStatus,
} from "./put-away-model";
import {
  createTakeKeys,
  NoAnswerError,
  newKey,
  outcomeOfAnswerError,
  withDeadline,
} from "./take-keys";
import type { PutAwayView, PutPlace } from "./types";

// --- What the sheet says in its one status line ------------------------------------------------

/**
 * The status line: one region that is always there. `done` is something that has just succeeded (the green note),
 * `status` a plain sentence in which nothing just happened, `alert` a refusal or no answer.
 */
export type StatusLine = {
  kind: "none" | "status" | "done" | "alert";
  text: string;
  /** A change that can be taken back, with the button's own words. */
  undo?: () => void;
};

export const NO_STATUS: StatusLine = { kind: "none", text: "" };

/** A barcode that was just paired, for the status line of the sheet it opens. */
export type JustPaired = { id: string; text: string; added: boolean };

// --- The presentation --------------------------------------------------------------------------

export type PutAwayFrameProps = {
  open: boolean;
  /** Escape, the scrim and Close. */
  onClose: () => void;
  view: PutAwayView;
  /** Where an Add goes now. */
  target: PutPlace | null;
  amount: number;
  /** A number above the maximum is typed in the amount field. */
  over: boolean;
  /** "adding": the request runs. "added": the sheet stayed open after Add. */
  phase: "editing" | "adding" | "added";
  /** An Add has no known answer: the amount and the place stay as they were. */
  unknown: boolean;
  status: StatusLine;
  /** The place picker under the chips. */
  picker: {
    open: boolean;
    places: readonly PlaceOption[] | null;
    failed: boolean;
    error: string | null;
    /**
     * A drawer with a grid of bins was chosen: it can take stock itself, and a bin on its map can too, so
     * the choice waits for "Use <drawer>" or a tap on a bin.
     */
    pending: { id: string; path: string } | null;
  };
  /** The result area of a print and what the line knows about it. */
  print: {
    note: Note | null;
    busy: boolean;
    printedHere: number;
    /** Of those, the copies that failed and wait in Labels. */
    queuedHere?: number;
  };
  onAmount: (amount: number) => void;
  onOverMax: (over: boolean) => void;
  onTarget: (locationId: string) => void;
  onAnotherPlace: () => void;
  onPickPlace: (placeId: string) => void;
  /** "Use <drawer>": the chosen place that has a grid is the place. */
  onUsePlace: (placeId: string) => void;
  onScanWhere: () => void;
  onAdd: () => void;
  onPrint: (copies: number) => void;
  onNote: (note: Note) => void;
  onRollSaved: (size: LabelSize) => void;
  /** The short sent bar closed the sheet after Add, or Done was pressed. */
  onDone: () => void;
  /** The status line, for the focus the sheet puts there on purpose (L4). */
  statusRef?: RefObject<HTMLDivElement | null>;
};

const CAPS = "type-caps-label m-0 text-muted";

/** The item as one 56 px row link: picture, name, spec, chevron. */
function ItemRow({ item }: { item: PutAwayView["item"] }) {
  const name = nameOf(item);
  return (
    <Pressable
      href={item.href}
      aria-label={`Open ${name}`}
      className="box-border flex min-h-14 items-center gap-3 rounded-md text-ink no-underline active:bg-surface-2"
    >
      <PartPicture
        name={item.name}
        spec={item.spec}
        material={item.material}
        kind={item.kind}
        pictureChoice={item.pictureChoice}
        slot={{ width: 48, height: 48 }}
        shownAs={{ width: 48, height: 48 }}
        loading="eager"
        fallback={
          <PhotoFrame
            src={item.photoSrc}
            alt=""
            size={48}
            className="flex-none"
          />
        }
      />
      <span className="flex min-w-0 flex-1 flex-col">
        {/* The name is shown whole: the owner is asked to check it is the right item. */}
        <span className="type-body-strong break-words">{item.name}</span>
        {item.spec && (
          <span className="type-spec break-words text-muted">{item.spec}</span>
        )}
      </span>
      <Icon icon={ChevronRight} size={20} className="flex-none text-muted" />
    </Pressable>
  );
}

function FoundBy({ foundBy }: { foundBy: PutAwayView["foundBy"] }) {
  const parts = foundByParts(foundBy);
  if (!parts) return null;
  return (
    <p className="type-caption m-0 text-muted">
      {parts.before}
      {parts.code && (
        <>
          {" "}
          <span className="type-code text-ink">{parts.code}</span>
        </>
      )}
    </p>
  );
}

/** Where it goes, before anything else: the parent in h2, the place's own name in display, never Index Blue. */
function PlaceBlock({ place }: { place: PutPlace }) {
  const link = placeLink(place);
  return (
    <div className="flex flex-col gap-1">
      <p className={CAPS}>Goes in</p>
      <VisuallyHidden>{placeSentence(place)}</VisuallyHidden>
      <div aria-hidden="true" className="flex flex-col">
        {place.parent && (
          <h3 className="type-h2 m-0 break-words text-ink">{place.parent}</h3>
        )}
        <p className="type-display m-0 break-words text-ink">{place.name}</p>
        {showsPath(place) && (
          <p className="type-small m-0 text-muted">{place.path}</p>
        )}
      </div>
      <div>
        <Button
          href={place.href}
          icon={place.link === "map" ? MapPin : undefined}
          aria-label={link.name}
          className="-ml-2"
          variant="ghost"
          wrap
        >
          {link.text}
        </Button>
      </div>
    </div>
  );
}

function QuantityLine({ view, place }: { view: PutAwayView; place: PutPlace }) {
  const state = view.item.state;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StockGlyph state={state} size={24} />
      <Qty value={place.quantity} />
      <span className="type-small text-muted">
        {quantityLine(place).replace(/^\d+ /, "")}
      </span>
      {state === "low" && (
        <Chip
          kind="low"
          min={view.item.min ?? undefined}
          byDefault={view.item.minByDefault}
        />
      )}
      {state === "out" && <Chip kind="out" />}
    </div>
  );
}

function PickerArea({
  open,
  label,
  places,
  failed,
  error,
  pending,
  onPick,
  onUse,
}: {
  open: boolean;
  label: string;
  places: readonly PlaceOption[] | null;
  failed: boolean;
  error: string | null;
  pending: { id: string; path: string } | null;
  onPick: (placeId: string) => void;
  onUse: (placeId: string) => void;
}) {
  if (!open) return null;
  return (
    <div className="flex flex-col gap-2">
      {places ? (
        <PlacePicker
          name="put-place"
          label={label}
          places={places}
          help="Where this packet goes. It becomes one of its places too."
          onChange={(id) => {
            if (id) onPick(id);
          }}
        />
      ) : failed ? (
        <p role="alert" className="type-small m-0 text-danger-text">
          The places could not be loaded. Try again.
        </p>
      ) : (
        <output className="block">
          <Skeleton className="h-12 w-full" />
          <VisuallyHidden>Loading the places…</VisuallyHidden>
        </output>
      )}
      {pending && (
        <Button block onClick={() => onUse(pending.id)}>
          Use {pending.path}
        </Button>
      )}
      {error && (
        <p
          role="alert"
          className="type-small m-0 font-semibold text-danger-text"
        >
          {error}
        </p>
      )}
    </div>
  );
}

/** The result area of a print, inside the context that makes a sent label close the sheet after Add. */
function PrintArea({
  note,
  afterAdd,
  mode,
  onNote,
  onRollSaved,
  onDone,
}: {
  note: Note | null;
  afterAdd: boolean;
  mode: "close" | "stay";
  onNote: (note: Note) => void;
  onRollSaved: (size: LabelSize) => void;
  onDone: () => void;
}) {
  // Before Add the result is drawn as the item page's Label card draws it; after Add as a popup does.
  const api = useMemo(
    () => (afterAdd ? { close: onDone } : null),
    [afterAdd, onDone],
  );
  return (
    <LabelSheetContext.Provider value={api}>
      <PrintResultArea
        note={note}
        mode={mode}
        onNote={onNote}
        onRollSaved={onRollSaved}
      />
    </LabelSheetContext.Provider>
  );
}

const ROLL_ACTIONS = {
  calibrate: calibrateForRollAction,
  setRoll: setRollAction,
};

function PrintResultArea({
  note,
  mode,
  onNote,
  onRollSaved,
}: {
  note: Note | null;
  mode: "close" | "stay";
  onNote: (note: Note) => void;
  onRollSaved: (size: LabelSize) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { inPopup, closing, keepOpen } = useAfterPrint(note, mode, ref);
  return (
    <PrintResult
      ref={ref}
      note={note}
      short={showsShortSentence(mode, inPopup)}
      closing={closing}
      onKeepOpen={keepOpen}
      rollActions={ROLL_ACTIONS}
      onNote={onNote}
      onRollSaved={onRollSaved}
    />
  );
}

/** The label line: a section named by its eyebrow, one sentence, a 44 px button that belongs to it, the result. */
function LabelSection({
  view,
  line,
  phase,
  busy,
  note,
  onPrint,
  onNote,
  onRollSaved,
  onDone,
}: {
  view: PutAwayView;
  line: LabelLine;
  phase: PutAwayFrameProps["phase"];
  busy: boolean;
  note: Note | null;
  onPrint: (copies: number) => void;
  onNote: (note: Note) => void;
  onRollSaved: (size: LabelSize) => void;
  onDone: () => void;
}) {
  const { print } = view.label;
  const printer = print.kind === "printer" ? print.printer : null;
  const size = print.kind === "printer" ? print.size : "35x15";
  const button = line.button;
  return (
    <section aria-labelledby="put-label-title" className="flex flex-col gap-2">
      <p id="put-label-title" className={CAPS}>
        Label
      </p>
      {line.notice && (
        <div className="flex flex-col gap-2">
          <LabelBlockNotice
            from="/scan"
            block={
              line.notice === "no-address"
                ? { status: "no-address" }
                : {
                    status: "unmakeable",
                    warnings:
                      view.label.print.kind === "unmakeable"
                        ? view.label.print.warnings
                        : [],
                  }
            }
          />
        </div>
      )}
      {line.sentence && (
        <p className="type-small m-0 text-ink">{line.sentence}</p>
      )}
      {line.capped && (
        <p className="type-small m-0 text-muted">At most 100 at a time.</p>
      )}
      {/* After Add the line keeps its sentence and loses its own button: the ending row prints. */}
      {phase !== "added" && button && print.kind === "printer" && (
        <div>
          <Button
            variant={button.variant}
            icon={Printer}
            data-print-size={size}
            busy={busy}
            busyLabel={`Sending to ${printer}…`}
            onClick={() => onPrint(button.copies)}
          >
            {button.words}
          </Button>
        </div>
      )}
      {phase !== "added" && button && print.kind === "browser" && (
        <div>
          <Button
            variant={button.variant}
            icon={Printer}
            href={`${print.href}&copies=${button.copies}`}
          >
            {button.words}
          </Button>
        </div>
      )}
      {line.waitingLink && (
        <div>
          <Button href={line.waitingLink.href}>{line.waitingLink.label}</Button>
        </div>
      )}
      <PrintArea
        note={note}
        afterAdd={phase === "added"}
        mode={view.label.afterPrint}
        onNote={onNote}
        onRollSaved={onRollSaved}
        onDone={onDone}
      />
    </section>
  );
}

/** The ending row: the one primary Add, or Done and Print after Add, or Open item for an archived item. */
function Ending({
  view,
  props,
  add,
  ending,
}: {
  view: PutAwayView;
  props: PutAwayFrameProps;
  add: AddButton;
  ending: ReturnType<typeof endingRow>;
}) {
  if (view.item.archived) {
    return (
      <Button href={view.item.href} size="lg" block>
        Open item
      </Button>
    );
  }
  if (props.phase === "added") {
    return (
      <div className="flex w-full gap-2 [&>:is(a,button)]:min-w-0 [&>:is(a,button)]:flex-1">
        <Button size="lg" data-put="done" onClick={props.onDone}>
          Done
        </Button>
        {ending.print &&
          (view.label.print.kind === "browser" ? (
            <Button
              size="lg"
              variant="primary"
              icon={Printer}
              href={`${view.label.print.href}&copies=${ending.print.copies}`}
            >
              {ending.print.words}
            </Button>
          ) : (
            <Button
              size="lg"
              variant="primary"
              icon={Printer}
              data-print-size={
                view.label.print.kind === "printer"
                  ? view.label.print.size
                  : "35x15"
              }
              busy={props.print.busy}
              busyLabel={
                view.label.print.kind === "printer"
                  ? `Sending to ${view.label.print.printer}…`
                  : undefined
              }
              onClick={() => props.onPrint(ending.print?.copies ?? 1)}
            >
              {ending.print.words}
            </Button>
          ))}
      </div>
    );
  }
  return (
    <Button
      size="lg"
      variant="primary"
      block
      data-put="add"
      wrap
      busy={props.phase === "adding"}
      busyLabel="Adding…"
      aria-disabled={
        add.unavailable && props.phase !== "adding" ? true : undefined
      }
      onClick={() => {
        if (!add.inert) props.onAdd();
      }}
    >
      {add.text}
    </Button>
  );
}

/**
 * M31: the Put away sheet, drawn from its state. Where it goes comes first, in
 * large letters; then how many are there, the places, the stepper, the label
 * line and one primary Add (design-spec amendment 45, 11.3 and 11.4).
 */
export function PutAwayFrame(props: PutAwayFrameProps) {
  const { view, target, amount, over, phase, unknown } = props;
  const locked = controlsLocked({ unknown, adding: phase === "adding" });
  const archived = view.item.archived;
  const targetKind = target?.kind ?? null;
  const line = labelLine({
    label: view.label,
    amount,
    targetKind,
    printedHere: props.print.printedHere,
    queuedHere: props.print.queuedHere ?? 0,
  });
  const ending = endingRow(line, view.label, props.print.printedHere);
  const add = addButton({ amount, over, target, adding: phase === "adding" });
  const error = amountError(amount, over);
  const words = stepperFor(view.start, targetKind);
  const afterAdd = phase === "added";
  const noPlace = view.places.length === 0 && !target;
  const chips = chipsKeepingOwnName(placeChips(view.places, target));
  const closed = closedLine(view.closed);

  const body: ReactNode = (
    <div className="flex flex-col gap-3">
      <ItemRow item={view.item} />
      <FoundBy foundBy={view.foundBy} />

      {archived ? (
        <p className="type-body m-0 text-ink">
          {nameOf(view.item)} is archived. Restore it from its page to put stock
          away.
        </p>
      ) : (
        <>
          {target ? (
            <PlaceBlock place={target} />
          ) : (
            <div className="flex flex-col gap-3">
              <p className={CAPS}>Goes in</p>
              <h3 className="type-h3 m-0 text-ink">No place yet</h3>
              <p className="type-small m-0 text-muted">
                Choose where it lives. This packet goes there, and so will the
                next one.
              </p>
              <Button
                size="lg"
                block
                icon={ScanLine}
                onClick={props.onScanWhere}
              >
                Scan where it goes
              </Button>
              <Button
                size="lg"
                block
                icon={Plus}
                onClick={props.onAnotherPlace}
              >
                Choose a place
              </Button>
            </div>
          )}

          {target && <QuantityLine view={view} place={target} />}
          {closed && <p className="type-small m-0 text-muted">{closed}</p>}

          {/* After Add the chips and the stepper give way to the status line. */}
          {!afterAdd && (
            <>
              {!noPlace && (
                <div data-put="chips" className="flex flex-col gap-1">
                  <p aria-hidden="true" className="type-small-strong m-0">
                    Where it goes
                  </p>
                  <ChoiceChips
                    items={chips}
                    value={target?.locationId ?? ""}
                    label="Where it goes"
                    // A redraw (the owner came back to the sheet) brings the chosen chip into view again.
                    followContent
                    // While an answer is unknown the chips are drawn and read as they were, and press nothing.
                    {...(locked
                      ? {}
                      : {
                          onChange: (value: string) =>
                            value === OTHER_PLACE
                              ? props.onAnotherPlace()
                              : props.onTarget(value),
                        })}
                  />
                </div>
              )}

              <PickerArea
                open={props.picker.open}
                label={noPlace ? "Choose a place" : "Another place"}
                places={props.picker.places}
                failed={props.picker.failed}
                error={props.picker.error}
                pending={props.picker.pending}
                onPick={props.onPickPlace}
                onUse={props.onUsePlace}
              />

              <div className="flex flex-col gap-2">
                <p aria-hidden="true" className="type-small-strong m-0">
                  How many came in
                </p>
                <QuantityStepper
                  label="How many came in"
                  value={amount}
                  step={words.step}
                  stepLabels={words.labels}
                  max={MAX_AMOUNT}
                  disabled={locked}
                  onChange={props.onAmount}
                  onOverMax={props.onOverMax}
                />
                {words.help && (
                  <p className="type-small m-0 text-muted">{words.help}</p>
                )}
                {error && (
                  <p
                    role="alert"
                    className="type-small m-0 font-semibold text-danger-text"
                  >
                    {error}
                  </p>
                )}
                {unknown && (
                  <p className="type-small m-0 text-muted">{LOCKED_LINE}</p>
                )}
              </div>
            </>
          )}

          <LabelSection
            view={view}
            line={line}
            phase={phase}
            busy={props.print.busy}
            note={props.print.note}
            onPrint={props.onPrint}
            onNote={props.onNote}
            onRollSaved={props.onRollSaved}
            onDone={props.onDone}
          />
        </>
      )}
    </div>
  );

  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title="Put away"
      // Designed to stay open across a navigation and be drawn again (M31): every other sheet closes when its page is left.
      keepWhenLeft
      // The sheet is tall: its ending row stays at the bottom edge, in view when the sheet opens (D1).
      stickyFooter
      footer={
        <div className="flex w-full flex-col">
          {/* The status line is part of the ending: in view above the buttons, and no room while it is empty (L11). */}
          <div
            ref={props.statusRef}
            data-put="status"
            tabIndex={-1}
            role={props.status.kind === "alert" ? "alert" : "status"}
            aria-atomic="true"
            className={
              props.status.kind === "done" && props.status.text
                ? cx(DONE_REGION, "mb-2")
                : props.status.text
                  ? "type-small mb-2 flex min-h-11 items-center justify-between gap-3 text-ink outline-none"
                  : "type-small outline-none"
            }
          >
            {props.status.kind === "done" && props.status.text ? (
              <DoneNote
                text={props.status.text}
                undo={props.status.undo}
                place="footer"
              />
            ) : (
              props.status.text && (
                <>
                  <span
                    className={
                      props.status.kind === "alert" ? "font-semibold" : ""
                    }
                  >
                    {props.status.text}
                  </span>
                  {props.status.undo && (
                    <Button
                      variant="ghost"
                      size="lg"
                      icon={Undo2}
                      onClick={props.status.undo}
                    >
                      Undo
                    </Button>
                  )}
                </>
              )
            )}
          </div>
          <Ending view={view} props={props} add={add} ending={ending} />
        </div>
      }
    >
      {body}
    </BottomSheet>
  );
}

// --- The behaviour ----------------------------------------------------------------------------

export type PutAwaySheetProps = {
  /** The item's sheet. A new item is a new sheet: the scanner gives each its own `key`. */
  view: PutAwayView;
  /** A barcode that was just paired: the status line says so, with an Undo when it was added. */
  paired?: JustPaired | null;
  /** The amount the owner had set before a wait (11.5). */
  initialAmount?: number;
  /**
   * Counts up each time the scan page is shown again after the owner left it (by a link of the sheet, then Back):
   * what the sheet says about the stock, the places and the label may have changed meanwhile, so it asks again.
   * The count the sheet opens at means nothing.
   */
  shown?: number;
  /** A reader scan that came while the sheet was open before Add. `n` makes every one new. */
  notice: { text: string; n: number } | null;
  /** Called with the amount when "Scan where it goes" starts its wait: the sheet closes into it. */
  onScanWhere: (amount: number) => void;
  /**
   * Counts up when something else needs this sheet closed: a scan came after
   * Add, so the sheet closes with its toast and the scan is handled. The count
   * the sheet opens at means nothing.
   */
  closeRequest?: number;
  /** The sheet is over: closed by the owner or after Add. */
  onClose: () => void;
  /** Whether the stock was added in this sheet and it stayed (a reader scan then closes it and is handled). */
  onAddedChange: (added: boolean) => void;
};

const now = () => performance.now();

type Added = {
  movementId: number;
  amount: number;
  place: string;
  there: number;
};

/**
 * M31, with its behaviour: Add, the key kept until the answer is known, the
 * print, the place picker, the Undo, and where focus goes after each press.
 * A sheet is drawn from the server's answer, never from what the page loaded
 * before an action (L4).
 */
export function PutAwaySheet({
  view: initial,
  paired = null,
  initialAmount,
  shown = 0,
  notice,
  closeRequest = 0,
  onScanWhere,
  onClose,
  onAddedChange,
}: PutAwaySheetProps) {
  const toast = useToast();
  const [view, setView] = useState<PutAwayView>(initial);
  const [targetId, setTargetId] = useState<string | null>(
    initial.target?.locationId ?? null,
  );
  const [amount, setAmount] = useState(initialAmount ?? initial.start.amount);
  const [over, setOver] = useState(false);
  const [phase, setPhase] = useState<PutAwayFrameProps["phase"]>("editing");
  const [unknown, setUnknown] = useState(false);
  const [printedHere, setPrintedHere] = useState(0);
  const [queuedHere, setQueuedHere] = useState(0);
  // This sheet's own put keys: an Add whose outcome is unknown keeps its key (two minutes) for a retry in THIS
  // sheet. A new scan is a new packet: it never reuses the key of an earlier sheet, or its Add would be answered
  // as the first one and a real delivery would go uncounted.
  const [keys] = useState(() => createTakeKeys(newKey));
  const [status, setStatus] = useState<StatusLine>(NO_STATUS);
  const [picker, setPicker] = useState<PutAwayFrameProps["picker"]>({
    open: false,
    places: null,
    failed: false,
    error: null,
    pending: null,
  });
  const [added, setAdded] = useState<Added | null>(null);
  const print = useBusyNote();

  const statusRef = useRef<HTMLDivElement>(null);
  // The sheet as it was before Add: what an Undo falls back to when the view cannot be fetched again.
  const before = useRef<PutAwayView>(initial);
  const focusChip = useRef(false);
  const focusStatus = useRef(false);
  const closedRef = useRef(false);
  const addedRef = useRef<Added | null>(null);
  addedRef.current = added;
  const viewRef = useRef(view);
  viewRef.current = view;

  const target: PutPlace | null = useMemo(() => {
    const known = [...view.places, ...(view.target ? [view.target] : [])];
    return known.find((place) => place.locationId === targetId) ?? null;
  }, [view, targetId]);

  /** What is in the dialog, for the focus the sheet puts there on purpose. */
  const inSheet = useCallback(
    (selector: string): HTMLElement | null =>
      statusRef.current
        ?.closest("dialog")
        ?.querySelector<HTMLElement>(selector) ?? null,
    [],
  );

  // --- Focus is put somewhere on purpose (L4), in the turn the part that held it goes away ----------
  useEffect(() => {
    if (focusStatus.current) {
      focusStatus.current = false;
      statusRef.current?.focus();
    }
    if (focusChip.current) {
      focusChip.current = false;
      inSheet('[data-put="chips"] [aria-pressed="true"]')?.focus();
    }
  });

  // The ending row's Print goes away once the labels wanted are all recorded: focus goes to Done, never to the page.
  const printWanted =
    phase === "added" &&
    endingRow(
      labelLine({
        label: view.label,
        amount,
        targetKind: target?.kind ?? null,
        printedHere,
        queuedHere,
      }),
      view.label,
      printedHere,
    ).print !== null;
  const printWas = useRef(printWanted);
  useEffect(() => {
    if (printWas.current && !printWanted) inSheet('[data-put="done"]')?.focus();
    printWas.current = printWanted;
  }, [printWanted, inSheet]);

  // A net under a sheet that opened while another was closing: focus is in the dialog, on its title if nowhere else.
  useEffect(() => {
    const id = setTimeout(() => {
      const dialog = statusRef.current?.closest("dialog");
      if (dialog?.open && !dialog.contains(document.activeElement)) {
        dialog.querySelector<HTMLElement>("h2")?.focus();
      }
    }, 0);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    onAddedChange(phase === "added");
  }, [phase, onAddedChange]);

  // A reader scan before Add: said in the status line, and nothing else happens.
  const noticeN = notice?.n;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new scan (its number) is what says it
  useEffect(() => {
    if (!notice) return;
    setStatus({ kind: "status", text: notice.text });
  }, [noticeN]);

  // The status of a barcode that was just paired.
  const pairedId = paired?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: said once, when the sheet opens for this pairing
  useEffect(() => {
    if (!paired) return;
    if (!paired.added) {
      setStatus({ kind: "status", text: rememberedStatus(paired.text, false) });
      return;
    }
    const { id: barcodeId, text } = paired;
    setStatus({
      kind: "done",
      text: rememberedStatus(text, true),
      undo: async () => {
        try {
          const done = await forgetPairing({
            itemId: initial.item.id,
            barcodeId,
          });
          setStatus(
            done.ok
              ? { kind: "done", text: unpairedStatus(text) }
              : { kind: "alert", text: done.error.message },
          );
        } catch {
          setStatus({
            kind: "alert",
            text: "Could not undo. Check the connection.",
          });
        }
        focusStatus.current = true;
      },
    });
  }, [pairedId]);

  // --- Closing ----------------------------------------------------------------------------------

  /** Closes the sheet. After an Add, with the toast and its Undo, however it is closed. */
  const finish = useCallback(() => {
    if (closedRef.current) return;
    closedRef.current = true;
    const done = addedRef.current;
    if (done) {
      const item = viewRef.current.item;
      toast.show({
        message: addedToast(item, done.amount, done.place, done.there),
        action: {
          label: "Undo",
          onAction: async () => {
            try {
              const undone = await undoFromScan({
                movementId: done.movementId,
                itemId: item.id,
              });
              toast.show(
                undone.ok
                  ? {
                      message: tookBackToast(
                        undone.data.item,
                        done.amount,
                        undone.data.item.quantity,
                      ),
                    }
                  : { message: undone.error.message, kind: "error" },
              );
            } catch {
              toast.show({
                message: "Could not undo. Check the connection.",
                kind: "error",
              });
            }
          },
        },
      });
    }
    onClose();
  }, [toast, onClose]);

  const closeAt = useRef(closeRequest);
  useEffect(() => {
    if (closeRequest > closeAt.current) {
      closeAt.current = closeRequest;
      finish();
    }
  }, [closeRequest, finish]);

  // --- The place ----------------------------------------------------------------------------------

  const openPicker = useCallback(() => {
    setPicker((current) => ({ ...current, open: true, error: null }));
  }, []);

  useEffect(() => {
    if (!picker.open || picker.places || picker.failed) return;
    let stale = false;
    putPlaces({})
      .then((result) => {
        if (stale) return;
        setPicker((current) =>
          result.ok
            ? { ...current, places: result.data.places, failed: false }
            : { ...current, failed: true },
        );
      })
      .catch(() => {
        if (!stale) setPicker((current) => ({ ...current, failed: true }));
      });
    return () => {
      stale = true;
    };
  }, [picker.open, picker.places, picker.failed]);

  const pickPlace = useCallback(async (placeId: string) => {
    const current = viewRef.current;
    try {
      const answer = await putAwayViewAction({
        itemId: current.item.id,
        locationId: placeId,
        ...(current.foundBy ? { foundBy: current.foundBy } : {}),
      });
      if (!answer.ok) {
        setPicker((p) => ({ ...p, error: answer.error.message }));
        return;
      }
      setView(answer.data.view);
      setTargetId(answer.data.view.target?.locationId ?? null);
      setPicker((p) => ({ ...p, open: false, error: null, pending: null }));
      // To the new chip, never to Add: an Enter meant for something else must not land on it.
      focusChip.current = true;
    } catch {
      setPicker((p) => ({
        ...p,
        error: "Could not reach Bindex. Check the connection.",
      }));
    }
  }, []);

  // --- Add ---------------------------------------------------------------------------------------

  /** The in-sheet Undo: takes the Add back, then draws the sheet again from the server. */
  const undoAdd = useCallback(
    async (done: Added, row: PutAwayView, at: PutPlace) => {
      const retry = () => void undoAdd(done, row, at);
      try {
        const undone = await undoFromScan({
          movementId: done.movementId,
          itemId: row.item.id,
        });
        if (!undone.ok) {
          setStatus({ kind: "alert", text: undone.error.message, undo: retry });
          focusStatus.current = true;
          return;
        }
      } catch {
        setStatus({
          kind: "alert",
          text: "Could not undo. Check the connection.",
          undo: retry,
        });
        focusStatus.current = true;
        return;
      }
      setAdded(null);
      setPhase("editing");
      try {
        const fresh = await putAwayViewAction({
          itemId: row.item.id,
          locationId: at.locationId,
          ...(row.foundBy ? { foundBy: row.foundBy } : {}),
        });
        if (fresh.ok) {
          setView(fresh.data.view);
          setTargetId(fresh.data.view.target?.locationId ?? at.locationId);
          setStatus({
            kind: "done",
            text: `Undone. ${fresh.data.view.target?.quantity ?? 0} in ${at.name} now.`,
          });
        } else {
          setView(before.current);
          setStatus({ kind: "done", text: "Undone." });
        }
      } catch {
        setView(before.current);
        setStatus({ kind: "done", text: "Undone." });
      }
      focusStatus.current = true;
    },
    [],
  );

  const add = useCallback(async () => {
    if (phase === "adding") return;
    if (!target) {
      setStatus({ kind: "alert", text: NO_PLACE_STATUS });
      focusStatus.current = true;
      return;
    }
    // The press lands on Add, whatever the pointer did: nothing inside what is about to be locked holds the focus.
    inSheet('[data-put="add"]')?.focus();
    setPhase("adding");
    const subject = putKeyOf(view.item.id, target.locationId, amount);
    const key = keys.keyFor(subject, now());
    let outcome: "ok" | "refused" | "unknown" = "unknown";
    try {
      const answer = await withDeadline(
        putAwayStock({
          itemId: view.item.id,
          locationId: target.locationId,
          amount,
          key,
        }),
      );
      if (!answer.ok) {
        outcome = outcomeOfAnswerError(answer.error.code);
        setStatus({
          kind: "alert",
          text:
            outcome === "unknown"
              ? addFailureText("unknown", answer.error.message)
              : answer.error.message,
        });
        setUnknown(outcome === "unknown");
        setPhase("editing");
        focusStatus.current = true;
        return;
      }
      outcome = "ok";
      setUnknown(false);
      const result = answer.data;
      // The sheet is drawn from the answer; how the item was found stays what it was.
      const row: PutAwayView = { ...result.view, foundBy: view.foundBy };
      before.current = view;
      setView(row);
      const done: Added = {
        movementId: result.movementId,
        amount: result.added,
        place: result.place,
        there: result.there,
      };
      setAdded(done);
      addedRef.current = done;
      viewRef.current = row;
      setPhase("added");
      const ending = endingRow(
        labelLine({
          label: row.label,
          amount,
          targetKind: target.kind,
          printedHere,
          queuedHere,
        }),
        row.label,
        printedHere,
      );
      if (ending.after === "close") {
        // Nothing more to offer: the sheet closes with its toast.
        finish();
        return;
      }
      setStatus({
        kind: "done",
        text: addedStatus(result.added, result.place, result.there),
        undo: () => void undoAdd(done, row, target),
      });
      focusStatus.current = true;
    } catch (error) {
      setStatus({
        kind: "alert",
        text: addFailureText(
          error instanceof NoAnswerError ? "silent" : "thrown",
        ),
      });
      setUnknown(true);
      setPhase("editing");
      focusStatus.current = true;
    } finally {
      keys.settle(subject, outcome, now());
    }
  }, [
    phase,
    target,
    view,
    amount,
    keys,
    printedHere,
    queuedHere,
    finish,
    inSheet,
    undoAdd,
  ]);

  // --- Print ---------------------------------------------------------------------------------------

  const printLabels = useCallback(
    async (copies: number) => {
      const current = viewRef.current;
      if (current.label.print.kind !== "printer") return;
      const size = current.label.print.size;
      const note = await print.run("print", () =>
        printLabelAction({ target: { itemId: current.item.id }, copies, size }),
      );
      const recorded = recordedCopies(note, copies);
      if (recorded === 0) return;
      setPrintedHere((n) => n + recorded);
      setQueuedHere((n) => n + queuedCopies(note, copies));
      // The label line is drawn from what Bindex recorded, never from what this sheet guessed (L4): a label just
      // sent is a label sent, and one that failed waits in Labels. Only the label is taken from the answer, so
      // an Add pressed meanwhile is never overwritten by an older view.
      try {
        const fresh = await putAwayViewAction({ itemId: current.item.id });
        if (fresh.ok) {
          setView((was) => ({ ...was, label: fresh.data.view.label }));
        }
      } catch {
        // The line keeps what it knows from the press.
      }
    },
    [print],
  );

  // The scan page was shown again (the owner went by a link of this sheet and came back): the quantity, the
  // places and the label may have changed meanwhile, so the sheet is drawn again from the server. An Add that is
  // running or whose answer is unknown keeps what it shows (its words are about that press), and the amount and
  // the place the owner chose stay.
  const shownAt = useRef(shown);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the page is shown again (its count)
  useEffect(() => {
    if (shown <= shownAt.current) return;
    shownAt.current = shown;
    if (phase === "adding" || unknown) return;
    const current = viewRef.current;
    const placeId = targetId ?? undefined;
    const ask = (locationId: string | undefined) =>
      putAwayViewAction({
        itemId: current.item.id,
        ...(locationId ? { locationId } : {}),
        ...(current.foundBy ? { foundBy: current.foundBy } : {}),
      });
    void (async () => {
      try {
        let answer = await ask(placeId);
        // The place cannot take stock any more: the sheet goes back to the place it would choose itself.
        if (!answer.ok && placeId) answer = await ask(undefined);
        if (!answer.ok) return;
        const fresh = answer.data.view;
        setView(fresh);
        setTargetId(fresh.target?.locationId ?? null);
      } catch {
        // The sheet keeps what it shows: Add answers with the true figures.
      }
    })();
  }, [shown]);

  const onRollSaved = useCallback((size: LabelSize) => {
    setTimeout(() => {
      const buttons = statusRef.current
        ?.closest("dialog")
        ?.querySelectorAll<HTMLElement>(`[data-print-size="${size}"]`);
      for (const button of buttons ?? []) {
        if (button.offsetParent !== null) {
          button.focus();
          return;
        }
      }
    }, 0);
  }, []);

  return (
    <PutAwayFrame
      open
      onClose={finish}
      view={view}
      target={target}
      amount={amount}
      over={over}
      phase={phase}
      unknown={unknown}
      status={status}
      picker={picker}
      print={{
        note: print.note,
        busy: print.busy !== null,
        printedHere,
        queuedHere,
      }}
      onAmount={setAmount}
      onOverMax={setOver}
      onTarget={setTargetId}
      onAnotherPlace={openPicker}
      onPickPlace={(id) => {
        // A place with a grid shows its map: the tap on a compartment (or bin) is the choice, not the box.
        const option = picker.places?.find((place) => place.id === id);
        if (option && option.gridKind !== null) {
          setPicker((p) => ({
            ...p,
            error: null,
            pending:
              option.gridKind === "bins"
                ? { id: option.id, path: option.path }
                : null,
          }));
          return;
        }
        setPicker((p) => ({ ...p, pending: null }));
        void pickPlace(id);
      }}
      onUsePlace={(id) => void pickPlace(id)}
      onScanWhere={() => onScanWhere(amount)}
      onAdd={() => void add()}
      onPrint={(copies) => void printLabels(copies)}
      onNote={print.setNote}
      onRollSaved={onRollSaved}
      onDone={finish}
      statusRef={statusRef}
    />
  );
}
