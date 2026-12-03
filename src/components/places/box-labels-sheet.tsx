"use client";

import { Printer } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import {
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  calibrateForRollAction,
  loadBoxLabelsAction,
  printBoxLabelsAction,
  setRollAction,
} from "@/app/(app)/labels/actions";
import { showsShortSentence } from "@/components/printing/after-print";
import { LabelBlockNotice } from "@/components/printing/label-block-notice";
import { LabelSheetContext } from "@/components/printing/label-sheet-context";
import { type Note, noteFrom } from "@/components/printing/note";
import { PrintResult, type RollActions } from "@/components/printing/sent-note";
import { useAfterPrint } from "@/components/printing/use-after-print";
import {
  BottomSheet,
  Button,
  Checkbox,
  Skeleton,
  useToast,
  VisuallyHidden,
} from "@/components/ui";
import { withFrom } from "@/lib/navigation/from";
import {
  type BoxLabelsData,
  describeRow,
  EMPTY_MEMORY,
  type Footer,
  footerFor,
  mayClose,
  type PressAnswer,
  printSmallInstead,
  reconcile,
  type SheetMemory,
  type SheetSection,
  savedRollWords,
  sections,
  tick,
  untick,
} from "./box-labels-model";
import {
  asSentence,
  type LoadFailure,
  loadFailure,
  reloadingAfterSave,
  UNREACHABLE_LOAD,
} from "./item-label-logic";
import { placeHref } from "./model";

/**
 * "Print labels" on a storage box: the sheet "Labels for Box 07". It lists the
 * label of the box and of every bag in it, with the exact text each will print
 * and what the print history says of it, and prints the ticked ones with one
 * press. The sheet loads its plan when it opens and again after every press or
 * roll change; nothing is sent until the footer's print button is pressed (a
 * page load, a reload or a timer never sends anything).
 *
 * `BoxLabelsBody` and `BoxLabelsFooter` draw from plain props, so they render
 * without a server (box-labels-sheet.test.tsx). `BoxLabelsButton` holds the
 * state; what the sheet decides lives in box-labels-model.ts.
 */

export type BoxLabelsLoaded =
  | { phase: "loading" }
  | { phase: "failed"; failure: LoadFailure }
  | { phase: "loaded"; plan: BoxLabelsData };

const LINK =
  "type-body-strong inline-flex min-h-11 items-center text-accent underline underline-offset-2";
const LINK_BUTTON = `${LINK} cursor-pointer border-0 bg-transparent p-0`;

/** What shows while the plan loads: a placeholder, and the same in words for a screen reader. */
export function BoxLabelsLoading() {
  return (
    <output className="block">
      <Skeleton className="h-40 w-full" />
      <VisuallyHidden>Loading the labels…</VisuallyHidden>
    </output>
  );
}

/** Why the plan could not be loaded, in the action's own words, with Try again (or a link to sign in). */
export function BoxLabelsFailure({
  failure,
  onTryAgain,
}: {
  failure: LoadFailure;
  onTryAgain: () => void;
}) {
  return (
    <div className="flex flex-col gap-3" role="alert">
      <p className="type-body m-0">
        The labels could not be loaded. {asSentence(failure.message)}
      </p>
      {failure.signInHref ? (
        <a href={failure.signInHref} className={LINK}>
          Sign in
        </a>
      ) : (
        <Button onClick={onTryAgain}>Try again</Button>
      )}
    </div>
  );
}

function Section({
  section,
  from,
  onTick,
  onInstead,
  rollActions,
  onRollNote,
}: {
  section: SheetSection;
  /** The box's own page: Label settings' Back returns there. */
  from?: string | null;
  onTick: (locationId: string, on: boolean) => void;
  onInstead: () => void;
  rollActions?: RollActions;
  onRollNote: (note: Note) => void;
}) {
  const headingId = `box-labels-${section.size}`;
  return (
    <section
      aria-labelledby={headingId}
      data-labels-size={section.size}
      className="flex flex-col gap-2"
    >
      <h3 id={headingId} className="type-h3 m-0">
        {section.heading}
      </h3>
      {section.largeOffLine && (
        <>
          <p className="type-small m-0 text-muted">{section.largeOffLine}</p>
          <p className="m-0">
            <Link
              href={withFrom("/settings/labels", from) as Route}
              className={LINK}
            >
              Turn on 50 × 40 mm labels
            </Link>
          </p>
        </>
      )}
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {section.rows.map((row) => {
          const describedBy = `box-labels-${row.locationId}-about`;
          return (
            <li
              key={row.locationId}
              className="flex flex-col border-line border-b py-1 last:border-b-0"
            >
              {row.checkbox ? (
                <>
                  <Checkbox
                    checked={row.ticked}
                    aria-describedby={describedBy}
                    onChange={(event) =>
                      onTick(row.locationId, event.currentTarget.checked)
                    }
                  >
                    {row.name}
                  </Checkbox>
                  <span id={describedBy} hidden>
                    {describeRow(row)}
                  </span>
                </>
              ) : (
                <p className="type-body m-0 flex min-h-11 items-center">
                  {row.name}
                </p>
              )}
              <p className="type-code m-0 pl-8 break-words text-ink">
                {row.text}
              </p>
              <p className="type-caption m-0 pl-8 text-muted">
                {row.stateWord}
              </p>
            </li>
          );
        })}
      </ul>
      {section.held && (
        <PrintResult
          note={section.held}
          short={false}
          closing={false}
          onKeepOpen={() => {}}
          rollActions={rollActions}
          onNote={onRollNote}
        />
      )}
      {section.held && section.instead && (
        <p className="m-0">
          <button type="button" className={LINK_BUTTON} onClick={onInstead}>
            Print it at 35 × 15 mm instead
          </button>
        </p>
      )}
    </section>
  );
}

export type BoxLabelsBodyProps = {
  state: BoxLabelsLoaded;
  memory: SheetMemory;
  /** The last press's note: one note for the whole press. */
  note: Note | null;
  /** "Saved: Workshop Zebra has the 50 × 40 mm roll in." after a roll was said to be in. */
  saved: string | null;
  /** The note shows its short sentence and "Keep open" (the sheet closes by itself). */
  short: boolean;
  closing: boolean;
  resultRef?: Ref<HTMLDivElement>;
  rollActions?: RollActions;
  onTick: (locationId: string, on: boolean) => void;
  onInstead: () => void;
  onTryAgain: () => void;
  onKeepOpen: () => void;
  /** A roll was said to be in: the section's note is replaced by this one. */
  onRollNote: (note: Note) => void;
  /** The box's own page: Label settings' Back returns there. */
  from?: string | null;
};

/** The sheet's content, drawn from the plan, the ticks and the last press's note. */
export function BoxLabelsBody({
  state,
  memory,
  note,
  saved,
  short,
  closing,
  resultRef,
  rollActions,
  onTick,
  onInstead,
  onTryAgain,
  onKeepOpen,
  onRollNote,
  from,
}: BoxLabelsBodyProps) {
  if (state.phase === "loading") return <BoxLabelsLoading />;
  if (state.phase === "failed") {
    return <BoxLabelsFailure failure={state.failure} onTryAgain={onTryAgain} />;
  }
  const { plan } = state;
  if (!plan.address) {
    return (
      <div className="flex flex-col gap-3">
        <LabelBlockNotice block={{ status: "no-address" }} from={from} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {plan.printer ? (
        plan.rollLine && (
          <p className="type-small m-0 text-muted">{plan.rollLine}</p>
        )
      ) : (
        <div className="flex flex-col gap-1">
          <p className="type-body m-0">
            No printer is set up, so these labels cannot be sent from here.
            Print each one in the browser from its own page, or set up a
            printer.
          </p>
          <p className="m-0">
            <Link href="/settings/printer" className={LINK}>
              Set up a printer
            </Link>
          </p>
        </div>
      )}
      {saved && <p className="type-small m-0 text-muted">{saved}</p>}
      {sections(plan, memory).map((section) => (
        <Section
          key={section.size}
          section={section}
          from={from}
          onTick={onTick}
          onInstead={onInstead}
          rollActions={rollActions}
          onRollNote={onRollNote}
        />
      ))}
      <PrintResult
        ref={resultRef}
        note={note}
        short={short}
        closing={closing}
        onKeepOpen={onKeepOpen}
        onNote={onRollNote}
      />
    </div>
  );
}

/** Close and the print button, the sheet's footer: both 52 px. */
export function BoxLabelsFooter({
  footer,
  busy,
  onClose,
  onPrint,
}: {
  footer: Footer;
  busy: boolean;
  onClose: () => void;
  onPrint: () => void;
}) {
  return (
    <>
      <Button size="lg" variant="secondary" onClick={onClose}>
        Close
      </Button>
      {footer.button && (
        <Button
          size="lg"
          variant={footer.button.variant}
          // Held, not disabled: after a press that leaves nothing ticked the
          // button stays where keyboard focus is.
          held={footer.button.disabled && !busy}
          data-box-labels-print=""
          busy={busy}
          busyLabel="Sending…"
          onClick={onPrint}
        >
          {footer.button.label}
        </Button>
      )}
    </>
  );
}

/** Loads the plan (numbered, so only the newest answer is shown) and keeps what the owner ticked across reloads. */
function usePlan(open: boolean, boxId: string) {
  const [state, setState] = useState<BoxLabelsLoaded>({ phase: "loading" });
  const [memory, setMemory] = useState<SheetMemory>(EMPTY_MEMORY);
  const memoryRef = useRef<SheetMemory | null>(null);
  const newest = useRef(0);
  const [attempt, setAttempt] = useState(0);

  const fetchPlan = useCallback(async (): Promise<
    { plan: BoxLabelsData } | { failure: LoadFailure }
  > => {
    try {
      const result = await loadBoxLabelsAction({ boxId });
      return result.ok
        ? { plan: result.data }
        : {
            failure: loadFailure(
              result,
              `${window.location.pathname}${window.location.search}`,
            ),
          };
    } catch {
      return { failure: { message: UNREACHABLE_LOAD, signInHref: null } };
    }
  }, [boxId]);

  const apply = useCallback((plan: BoxLabelsData): SheetMemory => {
    const next = reconcile(memoryRef.current, plan);
    memoryRef.current = next;
    setMemory(next);
    setState({ phase: "loaded", plan });
    return next;
  }, []);

  // Every opening starts from the skeleton and the plan's own defaults.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is how Try again starts another load
  useEffect(() => {
    if (!open) return;
    const mine = ++newest.current;
    memoryRef.current = null;
    setState({ phase: "loading" });
    void fetchPlan().then((fetched) => {
      if (mine !== newest.current) return;
      if ("plan" in fetched) apply(fetched.plan);
      else setState({ phase: "failed", failure: fetched.failure });
    });
    return () => {
      newest.current++;
    };
  }, [open, fetchPlan, apply, attempt]);

  /** Loads the plan again without the skeleton; the plan and memory it made, or null when it failed. */
  const reload = useCallback(async () => {
    const mine = ++newest.current;
    const fetched = await fetchPlan();
    if (mine !== newest.current || !("plan" in fetched)) return null;
    return { plan: fetched.plan, memory: apply(fetched.plan) };
  }, [fetchPlan, apply]);

  const change = useCallback((update: (memory: SheetMemory) => SheetMemory) => {
    const next = update(memoryRef.current ?? EMPTY_MEMORY);
    memoryRef.current = next;
    setMemory(next);
  }, []);

  return {
    state,
    memory,
    reload,
    change,
    tryAgain: () => setAttempt((n) => n + 1),
  };
}

function BoxLabelsSheet({
  open,
  onClose,
  box,
}: {
  open: boolean;
  onClose: () => void;
  box: { id: string; name: string; code?: string | null };
}) {
  const { state, memory, reload, change, tryAgain } = usePlan(open, box.id);
  const [note, setNote] = useState<Note | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"close" | "stay">("stay");
  const region = useRef<HTMLDivElement>(null);
  const { inPopup, closing, keepOpen, kept } = useAfterPrint(
    note,
    mode,
    region,
  );
  // A roll said to be in: its "Saved" line waits until the plan has reloaded.
  const savedWords = useRef<string | null>(null);
  const reloadedAfterSave = useRef(false);
  // Set when a press removes the button that had focus; the next render puts focus on Print.
  const refocus = useRef(false);

  // A new opening forgets the last one's note.
  useEffect(() => {
    if (open) return;
    setNote(null);
    setSaved(null);
    setBusy(false);
    setMode("stay");
    savedWords.current = null;
    refocus.current = false;
  }, [open]);

  const rollActions = useMemo(
    () => ({
      calibrate: calibrateForRollAction,
      setRoll: async (input: Parameters<typeof setRollAction>[0]) => {
        savedWords.current = null;
        reloadedAfterSave.current = false;
        return reloadingAfterSave(
          setRollAction,
          async () => {
            const fresh = await reload();
            return fresh !== null;
          },
          () => {
            // The plan shows the new roll: now say so.
            reloadedAfterSave.current = true;
            refocus.current = true;
            if (savedWords.current !== null) setSaved(savedWords.current);
          },
        )(input);
      },
    }),
    [reload],
  );

  const plan = state.phase === "loaded" ? state.plan : null;

  // A press that removes the button that had focus (the roll is in, print it
  // at 35 x 15 mm instead) leaves focus on the page behind: put it on Print.
  useEffect(() => {
    if (!open || !refocus.current) return;
    const dialog = region.current?.closest("dialog");
    if (!dialog) return;
    const now = document.activeElement;
    if (now && now !== document.body && dialog.contains(now)) return;
    const print = dialog.querySelector<HTMLElement>("[data-box-labels-print]");
    if (!print) return;
    refocus.current = false;
    print.focus();
  });

  const footer: Footer = plan
    ? footerFor(plan, memory, busy)
    : { button: null, targets: [], now: 0, waiting: 0 };

  async function print() {
    if (!plan || busy || footer.targets.length === 0) return;
    setBusy(true);
    setSaved(null);
    let pressed: PressAnswer;
    try {
      const outcome = await printBoxLabelsAction({
        boxId: box.id,
        targets: footer.targets,
      });
      pressed = outcome.ok
        ? outcome.data
        : { note: noteFrom(outcome), allSent: false, recorded: [] };
    } catch {
      pressed = {
        note: { tone: "fail", text: UNREACHABLE_LOAD },
        allSent: false,
        recorded: [],
      };
    }
    // The plan is read again: the labels just printed read "Sent", the ones
    // that failed wait in Labels, and what is still ticked decides whether the
    // sheet may close by itself.
    const fresh = await reload();
    // What the press wrote is not ticked any more (also a label that read "Sent" before and after).
    const cleared = fresh ? untick(fresh.memory, pressed.recorded) : null;
    if (cleared) change(() => cleared);
    setMode(
      fresh && cleared && mayClose(pressed.allSent, fresh.plan, cleared)
        ? fresh.plan.afterPrint
        : "stay",
    );
    setNote(pressed.note);
    setBusy(false);
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={`Labels for ${box.name}`}
      description="One label of each. Tick the ones to print."
      stickyFooter
      footer={
        <BoxLabelsFooter
          footer={footer}
          busy={busy}
          onClose={onClose}
          onPrint={() => void print()}
        />
      }
    >
      {open && (
        <BoxLabelsBody
          state={state}
          memory={memory}
          note={note}
          saved={saved}
          short={showsShortSentence(mode, inPopup, kept)}
          closing={closing}
          resultRef={region}
          rollActions={rollActions}
          from={placeHref({ code: box.code ?? null, id: box.id })}
          onTick={(locationId, on) => change((m) => tick(m, locationId, on))}
          onInstead={() => {
            if (!plan) return;
            refocus.current = true;
            change((m) => printSmallInstead(m, plan));
          }}
          onTryAgain={tryAgain}
          onKeepOpen={keepOpen}
          onRollNote={(rolled) => {
            // The last press's note is about the old roll: it goes.
            setNote(null);
            savedWords.current = savedRollWords(rolled.text);
            if (reloadedAfterSave.current) setSaved(savedWords.current);
          }}
        />
      )}
    </BottomSheet>
  );
}

/**
 * "Print labels" on a storage box (secondary, with the printer icon): opens
 * the sheet "Labels for Box 07". After a press that sent everything and left
 * nothing ticked, the sheet closes by itself three seconds later and the
 * toast says what was sent.
 */
export function BoxLabelsButton({
  box,
  label = "Print labels",
  name,
  variant = "secondary",
  className,
}: {
  box: { id: string; name: string; code?: string | null };
  /** The button's content; the row of a place page passes its `RowLabel`. */
  label?: ReactNode;
  /** The button's accessible name, when `label` is shorter than it. Given, the button draws no icon of its own. */
  name?: string;
  variant?: "primary" | "secondary";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const sheet = useMemo(
    () => ({
      close: (toastText: string) => {
        setOpen(false);
        toast.show({ message: toastText, kind: "success", announce: false });
      },
    }),
    [toast],
  );
  return (
    <>
      <Button
        {...(name === undefined ? { icon: Printer } : { "aria-label": name })}
        variant={variant}
        className={className}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      <LabelSheetContext.Provider value={sheet}>
        <BoxLabelsSheet open={open} onClose={() => setOpen(false)} box={box} />
      </LabelSheetContext.Provider>
    </>
  );
}
