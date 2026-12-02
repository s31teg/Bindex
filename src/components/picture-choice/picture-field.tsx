"use client";

import { Package, TriangleAlert } from "lucide-react";
import {
  type FocusEvent,
  type PointerEvent,
  type Ref,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { DrawingPicture } from "@/components/part-picture";
import { Button, Icon } from "@/components/ui";
import type { ItemKind } from "@/lib/domain";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import {
  PICTURE_FIELD_DELAY_MS,
  type PictureFieldButton,
  type PictureFieldState,
  pictureFieldState,
} from "@/lib/picture-choice/field";
import { suggestSpecs } from "@/lib/picture-choice/suggest";
import {
  CHOOSE_PICTURE,
  DID_YOU_MEAN,
  FIELD_LABEL,
  LET_BINDEX_DECIDE,
  PICTURE_REFUSED,
  SHOW_NO_PICTURE,
  specWas,
  UNDO,
  unitsTogether,
} from "@/lib/picture-choice/words";
import { specAsStored } from "@/lib/spec";
import { ChoosePictureSheet } from "./choose-picture-sheet";
import { useSettled } from "./use-settled";

/**
 * The Picture field of the add and edit forms (design-spec amendment 48, 7.40):
 * what Bindex draws for what is typed, or why it draws none; a corrected spec
 * to tap; and the buttons that choose a picture, or none.
 *
 * `PictureFieldView` draws a `PictureFieldState` and nothing else, so the
 * server renders it with the state of the values the page opens with.
 * `PictureField` adds the hooks: the late update (`useSettled`) and the press
 * hold, so nothing in the field moves between a finger going down and the click.
 */

/** The words `error` takes when the server refuses the picture a form posted. */
export const PICTURE_ERROR = PICTURE_REFUSED;

/** The label of each of the state's buttons. */
const BUTTON_LABEL: Record<PictureFieldButton, string> = {
  choose: CHOOSE_PICTURE,
  "show-none": SHOW_NO_PICTURE,
  "let-bindex-decide": LET_BINDEX_DECIDE,
};

export type PictureFieldViewProps = {
  state: PictureFieldState;
  /** The spec as it was before a "Did you mean" tap, while Spec still holds the tapped text; else null. */
  specBefore?: string | null;
  /** The server's message for the field. */
  error?: string;
  /** The status (the line and the caption), a polite live region that can take focus. */
  statusRef?: Ref<HTMLDivElement>;
  /** The root, for the press hold and for moving focus to a button. */
  rootRef?: Ref<HTMLDivElement>;
  onPointerDown?: (event: PointerEvent<HTMLDivElement>) => void;
  /** Focus entering and leaving anything inside the field (they bubble). */
  onFocus?: (event: FocusEvent<HTMLDivElement>) => void;
  onBlur?: (event: FocusEvent<HTMLDivElement>) => void;
  onSuggestion?: (spec: string) => void;
  onUndo?: () => void;
  onChoose?: () => void;
  onShowNone?: () => void;
  onLetBindexDecide?: () => void;
};

/** The field as markup. No hooks beyond ids: it renders the same on the server and in the browser. */
export function PictureFieldView({
  state,
  specBefore = null,
  error,
  statusRef,
  rootRef,
  onPointerDown,
  onFocus,
  onBlur,
  onSuggestion,
  onUndo,
  onChoose,
  onShowNone,
  onLetBindexDecide,
}: PictureFieldViewProps) {
  const labelId = useId();
  const didYouMeanId = useId();
  const press: Record<PictureFieldButton, (() => void) | undefined> = {
    choose: onChoose,
    "show-none": onShowNone,
    "let-bindex-decide": onLetBindexDecide,
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of a picture, its words and buttons; a fieldset would draw its own frame and legend
    <div
      ref={rootRef}
      role="group"
      aria-labelledby={labelId}
      data-picture-field=""
      onPointerDown={onPointerDown}
      onFocus={onFocus}
      onBlur={onBlur}
      className="flex flex-col gap-2"
    >
      <span id={labelId} className="type-small-strong text-ink">
        {FIELD_LABEL}
      </span>
      <div className="flex min-h-16 items-start gap-3">
        <div className="size-16 flex-none" data-picture-box="">
          {state.drawing ? (
            <DrawingPicture
              key={JSON.stringify(state.drawing)}
              drawing={state.drawing}
              slot={{ width: 64, height: 64 }}
              loading="eager"
            />
          ) : (
            // No picture: the quiet frame the item page shows for a part with
            // none (PhotoFrame's: a 1 px line, the small radius, surface 2, the
            // package icon, muted), filling the box so nothing moves when a
            // picture comes. Decoration: the words beside it say there is none.
            <span
              aria-hidden="true"
              className="box-border flex size-full items-center justify-center overflow-hidden rounded-md border border-line bg-surface-2 text-muted"
            >
              <Icon icon={Package} size={24} />
            </span>
          )}
        </div>
        <div
          ref={statusRef}
          aria-live="polite"
          tabIndex={-1}
          data-picture-status=""
          className="flex min-w-0 flex-1 flex-col gap-1 outline-none"
        >
          <p className="type-small m-0 text-ink [overflow-wrap:anywhere]">
            {unitsTogether(state.line)}
          </p>
          <p className="type-caption m-0 text-muted [overflow-wrap:anywhere]">
            {unitsTogether(state.caption)}
          </p>
        </div>
      </div>
      {state.suggestions.length > 0 && (
        // biome-ignore lint/a11y/useSemanticElements: a line of words and buttons that wraps; a fieldset would draw its own frame and legend
        <div
          role="group"
          aria-labelledby={didYouMeanId}
          className="flex flex-col gap-2"
        >
          <span id={didYouMeanId} className="type-small text-ink">
            {DID_YOU_MEAN}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {state.suggestions.map((spec) => (
              <Button
                key={spec}
                variant="secondary"
                size="md"
                data-picture-action="suggestion"
                onClick={() => onSuggestion?.(spec)}
              >
                <span className="type-mono-field">{spec}</span>
              </Button>
            ))}
          </div>
        </div>
      )}
      {specBefore !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="type-small min-w-0 text-muted [overflow-wrap:anywhere]">
            {specWas(specBefore)}
          </span>
          <Button
            variant="ghost"
            size="md"
            data-picture-action="undo"
            onClick={() => onUndo?.()}
          >
            {UNDO}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {state.buttons.map((name) => (
          <Button
            key={name}
            variant="secondary"
            size="md"
            data-picture-action={name}
            {...(name === "choose" ? { "aria-haspopup": "dialog" } : {})}
            onClick={() => press[name]?.()}
          >
            {BUTTON_LABEL[name]}
          </Button>
        ))}
      </div>
      {error && (
        <p
          role="alert"
          className="type-caption m-0 flex items-center gap-1 font-semibold text-danger-text"
        >
          <Icon icon={TriangleAlert} size={16} />
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * How long after a press ends the field applies what waited. The click that
 * follows a pointer's release can come in a task of its own (a finger on a
 * phone), so the hold lets go a moment later, not in the same breath.
 */
export const PRESS_RELEASE_MS = 80;

export type PictureFieldProps = {
  /** What the form holds now, as typed. */
  typed: { name: string; spec: string; material: string };
  kind: ItemKind;
  /** The picture the form carries now: null lets Bindex decide. */
  choice: PictureChoice | null;
  /** Changes whenever the text must be read at once (a field left, Find, a tap, Undo). */
  flushKey: number;
  /** The server's message for the field (`fieldError("picture")`), if any. */
  error?: string;
  onChoose: (choice: PictureChoice | null) => void;
  /** Writes a spec into the form's Spec field (a Did-you-mean tap, or Undo). */
  onUseSpec: (spec: string) => void;
};

/** The Picture field, live. Nothing is shown for a tool. */
export function PictureField({
  typed,
  kind,
  choice,
  flushKey,
  error,
  onChoose,
  onUseSpec,
}: PictureFieldProps) {
  const [held, setHeld] = useState(false);
  const [ownFlush, setOwnFlush] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  // The spec before a "Did you mean" tap, and the text the tap wrote.
  const [tap, setTap] = useState<{ before: string; applied: string } | null>(
    null,
  );
  const settled = useSettled(
    typed,
    PICTURE_FIELD_DELAY_MS,
    flushKey + ownFlush,
    held,
  );
  // Read again only when the settled text, the kind or the choice changes, not
  // on every keystroke: the reading is a search that grows with the spec.
  const state = useMemo(
    () => pictureFieldState({ ...settled, kind }, choice),
    [settled, kind, choice],
  );

  const root = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLDivElement>(null);
  // The control that takes focus once the one pressed has gone. "status" waits
  // until the field shows what the form holds, so the first thing a screen
  // reader reads from it is the new sentence, not the old one.
  const focusAfter = useRef<PictureFieldButton | "status" | null>(null);
  // The element inside the field that last took focus: if it is removed under
  // the focus (the Did-you-mean row goes when the text is read again), focus
  // goes to the status, never to the page.
  const lastFocused = useRef<Element | null>(null);
  const reads =
    settled.name === typed.name &&
    settled.spec === typed.spec &&
    settled.material === typed.material;
  useLayoutEffect(() => {
    const name = focusAfter.current;
    if (name === "status") {
      if (held || !reads) return;
      focusAfter.current = null;
      lastFocused.current = null;
      status.current?.focus();
      return;
    }
    if (name) {
      focusAfter.current = null;
      root.current
        ?.querySelector<HTMLElement>(`[data-picture-action="${name}"]`)
        ?.focus();
      return;
    }
    const gone = lastFocused.current;
    if (!gone || gone.isConnected) return;
    lastFocused.current = null;
    if (!document.activeElement || document.activeElement === document.body) {
      status.current?.focus();
    }
  });

  // Focus is on its way into the field (Tab from Name, Spec or Material onto a
  // suggestion) while the text it leaves is read at once, which can remove that
  // very button before the browser reaches it. The status takes the focus, so
  // the keyboard is not dropped on the page. Seen in the capture phase, before
  // the page has changed.
  useEffect(() => {
    const onFocusOut = (event: globalThis.FocusEvent) => {
      const next = event.relatedTarget;
      if (!(next instanceof Element) || !root.current?.contains(next)) return;
      setTimeout(() => {
        // Gone with the press that is being answered: the post-render effect
        // gives the status focus once it says the new words.
        if (next.isConnected || focusAfter.current) return;
        if (
          !document.activeElement ||
          document.activeElement === document.body
        ) {
          status.current?.focus();
        }
      }, 0);
    };
    document.addEventListener("focusout", onFocusOut, true);
    return () => document.removeEventListener("focusout", onFocusOut, true);
  }, []);

  // A press holds the field until just after it ends.
  useEffect(() => {
    if (!held) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = () => {
      if (timer === undefined) {
        timer = setTimeout(() => setHeld(false), PRESS_RELEASE_MS);
      }
    };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [held]);

  if (!state) return null;

  // "Spec was …" stands while Spec holds the tapped text, in the field and in what the field shows.
  const specBefore =
    tap &&
    typed.spec === tap.applied &&
    specAsStored(settled.spec) === specAsStored(tap.applied)
      ? tap.before
      : null;

  const tapSuggestion = (spec: string) => {
    // What the form holds now, not what the field shows: the owner may have changed
    // the name or the material in the last moment. A spec no longer offered is not written.
    const offered = suggestSpecs({ ...typed, kind }).some(
      (suggestion) => suggestion.spec === spec,
    );
    focusAfter.current = "status";
    if (!offered) {
      setOwnFlush((n) => n + 1);
      return;
    }
    setTap({ before: typed.spec, applied: spec });
    onUseSpec(spec);
  };
  const undo = () => {
    if (!tap) return;
    const before = tap.before;
    setTap(null);
    focusAfter.current = "status";
    onUseSpec(before);
  };

  return (
    <>
      <PictureFieldView
        state={state}
        specBefore={specBefore}
        error={error}
        rootRef={root}
        statusRef={status}
        onPointerDown={() => {
          focusAfter.current = null;
          setHeld(true);
        }}
        onFocus={(event) => {
          lastFocused.current = event.target;
        }}
        onBlur={(event) => {
          const left = event.target;
          // A blur with the element still in the page is a move away; one that
          // comes while it is being removed is not (it is gone by the next task).
          queueMicrotask(() => {
            if (lastFocused.current === left && left.isConnected) {
              lastFocused.current = null;
            }
          });
        }}
        onSuggestion={tapSuggestion}
        onUndo={undo}
        onChoose={() => {
          // Safari does not focus a button when it is pressed. Focus it now, so
          // the sheet gives focus back to it when it closes.
          root.current
            ?.querySelector<HTMLElement>('[data-picture-action="choose"]')
            ?.focus();
          setSheetOpen(true);
        }}
        onShowNone={() => {
          focusAfter.current = "let-bindex-decide";
          onChoose({ source: "none" });
        }}
        onLetBindexDecide={() => {
          focusAfter.current = "show-none";
          onChoose(null);
        }}
      />
      <ChoosePictureSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        typed={{ ...typed, kind }}
        choice={choice}
        onChoose={(next) => onChoose(next)}
      />
    </>
  );
}
