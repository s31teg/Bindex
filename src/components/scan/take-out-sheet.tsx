"use client";

import {
  type RefObject,
  useCallback,
  useEffect,
  useReducer,
  useRef,
} from "react";
import {
  takeOutStock,
  takeOutViewAction,
  undoFromScan,
} from "@/app/(app)/scan/actions";
import {
  BottomSheet,
  Button,
  ChoiceChips,
  QuantityStepper,
  useToast,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import type { TakeOutcome } from "./markers";
import { chipsKeepingOwnName } from "./put-away-model";
import { CAPS, ItemRow, PlaceBlock, QuantityLine } from "./sheet-parts";
import {
  NoAnswerError,
  outcomeOfAnswerError,
  type TakeKeys,
  withDeadline,
} from "./take-keys";
import {
  afterAnswer,
  amountError,
  blockedReason,
  canSend,
  chipsShown,
  doneText,
  LOCKED_TAKE_LINE,
  locked,
  openTake,
  statusLine,
  stepperKey,
  stepperShown,
  stepTake,
  type TakeState,
  takeButton,
  takeChips,
  takeFailureText,
  takeKeyOf,
  there,
} from "./take-out-model";
import { undoTaken } from "./take-out-undo";
import type { TakeOutView } from "./types";

// --- The presentation --------------------------------------------------------------------------

export type TakeOutFrameProps = {
  open: boolean;
  /** Escape, the scrim and Close. */
  onClose: () => void;
  state: TakeState;
  /** The stepper's number changed. */
  onAmount: (amount: number) => void;
  /** A number outside 1..what is there is typed in the number field. */
  onOverMax: (over: boolean) => void;
  onPlace: (locationId: string) => void;
  /** The primary was pressed (never called while its press does nothing at all). */
  onPress: () => void;
  /** The status line, for the focus the sheet puts there on purpose. */
  statusRef?: RefObject<HTMLDivElement | null>;
};

/**
 * The Take out sheet, drawn from its state: the part, where it comes from, how many are there, the places that hold
 * some, the number, and in the footer one status line and one primary "Take out 3". Nothing here sends anything.
 */
export function TakeOutFrame(props: TakeOutFrameProps) {
  const { state } = props;
  const { view } = state;
  const from = view.from;
  const isLocked = locked(state);
  const button = takeButton(state);
  const line = statusLine(state);
  const error = amountError(state);

  const body = (
    <div className="flex flex-col gap-3">
      <ItemRow item={view.item} />

      {from ? (
        <PlaceBlock place={from} lead="Comes from" />
      ) : (
        <div className="flex flex-col gap-3">
          <p className={CAPS}>Comes from</p>
          <h3 className="type-h3 m-0 text-ink">No place yet</h3>
        </div>
      )}

      {from && <QuantityLine item={view.item} place={from} />}

      {chipsShown(state) && (
        <div data-take="chips" className="flex flex-col gap-1">
          <p aria-hidden="true" className="type-small-strong m-0">
            Where it comes from
          </p>
          <ChoiceChips
            items={chipsKeepingOwnName(takeChips(view))}
            value={from?.locationId ?? ""}
            label="Where it comes from"
            // A redraw brings the chosen chip into view again.
            followContent
            // While a press runs or its answer is unknown the chips are drawn and read as they were, and press nothing.
            {...(isLocked ? {} : { onChange: props.onPlace })}
          />
        </div>
      )}

      {stepperShown(state) && (
        <div className="flex flex-col gap-2">
          <p aria-hidden="true" className="type-small-strong m-0">
            How many to take out
          </p>
          <QuantityStepper
            // A change of place, or of the count there, mounts the stepper anew: a number held as typed is never
            // checked against a limit it was not typed for.
            key={stepperKey(state)}
            label="How many to take out"
            value={state.amount}
            min={1}
            max={there(view)}
            step={1}
            stepLabels={{ down: "One fewer", up: "One more" }}
            disabled={isLocked}
            onChange={props.onAmount}
            onOverMax={props.onOverMax}
            // A press on Take out must never send a number the screen did not show: leaving the field with a number
            // out of range keeps it, the error line and the unavailable button, instead of putting the last valid
            // number back before the press lands.
            holdOver
          />
          {error && (
            <p
              role="alert"
              className="type-small m-0 font-semibold text-danger-text"
            >
              {error}
            </p>
          )}
          {state.unknown && (
            <p className="type-small m-0 text-muted">{LOCKED_TAKE_LINE}</p>
          )}
        </div>
      )}
    </div>
  );

  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title="Take out"
      // The sheet's ending row stays at the bottom edge, in view when the sheet opens.
      stickyFooter
      footer={
        <div className="flex w-full flex-col">
          {/* One live region in every state; it never holds a success (a success closes the sheet). */}
          <div
            ref={props.statusRef}
            data-take="status"
            tabIndex={-1}
            role={line.kind === "alert" ? "alert" : "status"}
            aria-atomic="true"
            className={cx(
              "type-small outline-none",
              line.text && "mb-2 flex min-h-11 items-center text-ink",
            )}
          >
            {line.text && (
              <span className={line.kind === "alert" ? "font-semibold" : ""}>
                {line.text}
              </span>
            )}
          </div>
          <Button
            size="lg"
            variant="primary"
            block
            wrap
            data-take="confirm"
            busy={state.phase !== "editing"}
            busyLabel="Taking out…"
            aria-disabled={
              button.unavailable && state.phase === "editing" ? true : undefined
            }
            onClick={() => {
              if (!button.inert) props.onPress();
            }}
          >
            {button.text}
          </Button>
        </div>
      }
    >
      {body}
    </BottomSheet>
  );
}

// --- The behaviour ----------------------------------------------------------------------------

export type TakeOutSheetProps = {
  /** The sheet for one part. A new reading is a new sheet: the scanner gives each its own `key`. */
  view: TakeOutView;
  /**
   * The scanner's take keys, the same for every sheet: a press whose answer is unknown keeps its key for two minutes,
   * so a retry, in this sheet or in a new one for the same part, place and number, is answered as the first press.
   */
  keys: TakeKeys;
  /** A reader scan that came while the sheet was open. `n` makes every one new. */
  notice: { text: string; n: number } | null;
  /** The sheet is over: closed by the person, or after a take. */
  onClose: () => void;
  /**
   * The pop-up's Undo has been answered. The pop-up's button went with the pop-up, so focus is on the page body unless
   * the scanner puts it somewhere a reader's next scan goes (the typed field, when the sheet began there).
   */
  onUndone?: () => void;
  /**
   * Whether a sheet is open right now, or a lookup is waiting whose sheet will open next, read when an answer comes
   * after this sheet was gone: a pop-up drawn beneath a sheet may not be seen, and then the press's key is kept (see
   * `afterAnswer`). Without it nothing covers the pop-up.
   */
  anotherSheetOpen?: () => boolean;
};

const now = () => performance.now();

/**
 * The Take out sheet with its behaviour: the press, the key kept until the answer is known, the green pop-up with
 * Undo, and where focus goes. The sheet may be closed at any time; a press still on its way finishes: its success is
 * reported in the pop-up, and its key is settled.
 */
export function TakeOutSheet({
  view: initial,
  keys,
  notice,
  onClose,
  onUndone,
  anotherSheetOpen,
}: TakeOutSheetProps) {
  const toast = useToast();
  // The pop-up outlives the sheet: its Undo calls what the sheet last had.
  const onUndoneRef = useRef(onUndone);
  onUndoneRef.current = onUndone;
  const anotherSheetOpenRef = useRef(anotherSheetOpen);
  anotherSheetOpenRef.current = anotherSheetOpen;
  const [state, dispatch] = useReducer(stepTake, initial, openTake);
  const stateRef = useRef(state);
  stateRef.current = state;
  const statusRef = useRef<HTMLDivElement>(null);
  const focusStatus = useRef(false);
  // A press is on its way: a second one sends nothing, even before the sheet has drawn "Taking out…".
  const pressing = useRef(false);
  // The sheet is gone (closed, or its page left): an answer that comes later is still reported, but nothing is drawn.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const inSheet = useCallback(
    (selector: string): HTMLElement | null =>
      statusRef.current
        ?.closest("dialog")
        ?.querySelector<HTMLElement>(selector) ?? null,
    [],
  );

  // Focus goes somewhere on purpose in the turn the part that held it changes: the status line after a refusal, an
  // unknown answer and a press that cannot act.
  useEffect(() => {
    if (focusStatus.current) {
      focusStatus.current = false;
      statusRef.current?.focus();
    }
  });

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

  // A reader scan while the sheet is open: said in its status line, and nothing else happens.
  const noticeN = notice?.n;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new scan (its number) is what says it
  useEffect(() => {
    if (notice) dispatch({ type: "notice", text: notice.text });
  }, [noticeN]);

  const press = useCallback(async () => {
    const current = stateRef.current;
    const from = current.view.from;
    if (!from || !canSend(current)) {
      // Blocked: the reason becomes the alert and is read out. Nothing is sent.
      dispatch({ type: "press" });
      if (blockedReason(current.view)) focusStatus.current = true;
      return;
    }
    if (pressing.current) return;
    pressing.current = true;
    // The press lands on the primary, whatever the pointer did: nothing inside what is about to be locked holds focus.
    inSheet('[data-take="confirm"]')?.focus();
    dispatch({ type: "press" });
    const itemId = current.view.item.id;
    const locationId = from.locationId;
    const amount = current.amount;
    const subject = takeKeyOf(itemId, locationId, amount);
    const key = keys.keyFor(subject, now());
    let outcome: TakeOutcome = "unknown";
    try {
      const answer = await withDeadline(
        takeOutStock({ itemId, locationId, amount, key }),
      );
      if (!answer.ok) {
        // A refusal is an answer. An answer that says the server failed is not: it may or may not have taken it.
        outcome = outcomeOfAnswerError(answer.error.code);
        if (mounted.current) {
          dispatch(
            outcome === "unknown"
              ? {
                  type: "unknown",
                  text: takeFailureText("unknown", answer.error.message),
                }
              : { type: "refused", message: answer.error.message },
          );
          focusStatus.current = true;
        }
        if (outcome === "refused" && mounted.current) {
          // Nothing was removed: the sheet is drawn again from the server (the counts, the limit, a blocked state).
          // A redraw that fails changes nothing: the refusal stands.
          try {
            const fresh = await takeOutViewAction({ itemId, locationId });
            if (fresh.ok && mounted.current) {
              dispatch({ type: "view", view: fresh.data.view });
            }
          } catch {
            // The sheet keeps what it shows.
          }
        }
        return;
      }
      const result = answer.data;
      // Read now, when the answer is here, not when the press was made: what covers the pop-up is what is open now.
      const gone = !mounted.current;
      const after = afterAnswer(
        "ok",
        gone,
        gone && (anotherSheetOpenRef.current?.() ?? false),
      );
      outcome = after.key;
      // The green pop-up is shown whether or not the sheet is still there, for an answer that came within the 20 s
      // (`withDeadline`); a take that answers later is not reported, and keeps its key.
      toast.show({
        kind: "done",
        message: doneText(result.removed, result.item),
        action: {
          label: "Undo",
          onAction: () => {
            // A person who pressed Undo has seen the take: a key kept for a late success ends here, and the next press
            // of the same part, place and number is a take of its own, not this one answered again.
            keys.spend(subject, key);
            void undoTaken(
              toast,
              {
                itemId,
                locationId,
                movementId: result.movementId,
                removed: result.removed,
              },
              { undo: undoFromScan, view: takeOutViewAction },
            ).then(() => onUndoneRef.current?.());
          },
        },
      });
      if (after.closeSheet) {
        dispatch({ type: "taken" });
        onClose();
      }
    } catch (error) {
      if (mounted.current) {
        dispatch({
          type: "unknown",
          text: takeFailureText(
            error instanceof NoAnswerError ? "silent" : "thrown",
          ),
        });
        focusStatus.current = true;
      }
    } finally {
      pressing.current = false;
      // Known answers spend the key; an unknown one keeps it two minutes, and so does a success that came after the
      // sheet was gone while another sheet covers the pop-up (the person may not have seen it) until the pop-up's Undo
      // is pressed.
      keys.settle(subject, outcome, now());
    }
  }, [keys, toast, onClose, inSheet]);

  return (
    <TakeOutFrame
      open
      onClose={onClose}
      state={state}
      onAmount={(value) => dispatch({ type: "amount", value })}
      onOverMax={(value) => dispatch({ type: "over", value })}
      onPlace={(locationId) => dispatch({ type: "place", locationId })}
      onPress={() => void press()}
      statusRef={statusRef}
    />
  );
}
