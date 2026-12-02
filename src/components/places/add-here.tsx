"use client";

import {
  ChevronRight,
  LayoutGrid,
  ListPlus,
  type LucideIcon,
  MapPin,
  Package,
  Plus,
  ShoppingBag,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import {
  createContext,
  type Dispatch,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { ActionBar } from "@/components/action-bar";
import { RowList } from "@/components/row-list";
import { BottomSheet, Button, Icon } from "@/components/ui";
import { Pressable } from "@/components/ui/pressable";
import {
  ADD_HERE,
  ADD_HERE_GROUP,
  type AddHereBlock,
  type AddRow,
  type AddRowIcon,
  addRowGroups,
  addSheetTitle,
  afterDialogClose,
  barShown,
  focusAfterClose,
  nextPlaceActions,
  PLACE_ACTIONS_START,
  type PlaceActionsEvent,
  type PlaceActionsState,
  type PlaceSheetKey,
  pressedByTouch,
  tapTooSoon,
} from "./add-here-model";

/**
 * Everything that adds something to a place sits behind one button, "Add here"
 * (design-spec amendment 50). On a phone it is alone in an action bar above the
 * tab bar; from 1024 px it stands beside the page's title. It opens the sheet
 * "Add to <place>": what this place can take, one 72 px row each.
 *
 * The page keeps one small state in `PlaceActionsProvider`: whether the Add
 * sheet is open, which sub-sheet is open and whether the Edit panel is open.
 * A row with a sheet of its own closes the Add sheet and, once the dialog has
 * said it is closed, opens that sheet: every sub-sheet component takes a
 * `sheet` prop and reads its open state through `usePlaceSheet`.
 */

type PlaceActionsValue = {
  state: PlaceActionsState;
  dispatch: Dispatch<PlaceActionsEvent>;
  /** The "Add here" (or card button) that opened the sheet in view: focus goes back to it. */
  opener: RefObject<HTMLElement | null>;
  /** "Show Unarchive" was pressed and the Edit panel has not drawn its Unarchive button yet: the panel focuses it when it mounts. */
  pendingUnarchive: RefObject<boolean>;
  /** When the sheet in view was opened: the time of the press that opened it (`event.timeStamp`). */
  openedAt: RefObject<number | null>;
  /** The pointer type of the last pointerdown (or "touch" for a touchstart) seen on the page: what began the press now being clicked. */
  downType: RefObject<string | null>;
};

const PlaceActionsContext = createContext<PlaceActionsValue | null>(null);

export function PlaceActionsProvider({
  children,
  initial,
}: {
  children: ReactNode;
  /** @internal tests only: the state to start in. */
  initial?: Partial<PlaceActionsState>;
}) {
  const [state, dispatch] = useReducer(nextPlaceActions, {
    ...PLACE_ACTIONS_START,
    ...initial,
  });
  const opener = useRef<HTMLElement | null>(null);
  const pendingUnarchive = useRef(false);
  const openedAt = useRef<number | null>(null);
  const downType = useRef<string | null>(null);
  // The click of a press does not say what pressed: WebKit reports a finger's click as a mouse click. The pointerdown
  // (and the touchstart) that began the press does, and it comes first. Capture listeners see it before anything stops it.
  useEffect(() => {
    const down = (event: PointerEvent) => {
      downType.current = event.pointerType || null;
    };
    const touched = () => {
      downType.current = "touch";
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("touchstart", touched, {
      capture: true,
      passive: true,
    });
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("touchstart", touched, true);
    };
  }, []);
  // The Add sheet and the sheets it hands over to give focus back, when they close, to the element that was focused when
  // they opened (the shell does it). The page behind can change while one is open: it is drawn again and the sheet's
  // dialog is mounted anew (the shell then remembers the body), or the opener is replaced, or it is no longer drawn
  // (the window grew across 1024 px). Focus then falls to the body. So when such a dialog has closed and focus is lost,
  // it goes to the opener if it is still there and drawn and otherwise to the "Add here" in view (`focusAfterClose`).
  // A close event does not bubble: a capture listener sees it first, and the one it adds to the dialog runs after the
  // shell's own (added when the dialog mounted) and after the hand-over to the next sheet.
  const sheetOpen = state.add || state.sheet !== null;
  const armed = useRef(false);
  useEffect(() => {
    if (sheetOpen) armed.current = true;
  }, [sheetOpen]);
  useEffect(() => {
    const settle = () => {
      // Lost: on the body, or on an element that is not drawn (the closed dialog's own title, until the browser moves focus on).
      const focused = document.activeElement;
      if (
        focused &&
        focused !== document.body &&
        focused.getClientRects().length > 0
      ) {
        return;
      }
      const drawn = (element: HTMLElement) => ({
        element,
        visible: element.getClientRects().length > 0,
      });
      const target = focusAfterClose({
        opener: opener.current ? drawn(opener.current) : null,
        addHere: [
          ...document.querySelectorAll<HTMLElement>("[data-add-here]"),
        ].map(drawn),
      });
      if (!target) return;
      opener.current = target;
      target.focus();
    };
    const closed = (event: Event) => {
      const dialog = event.target;
      // A dialog that is open again is the shell tearing one down for a remount: not a close.
      if (!armed.current || !(dialog instanceof HTMLDialogElement)) return;
      if (dialog.open) return;
      armed.current = false;
      dialog.addEventListener("close", settle, { once: true });
    };
    window.addEventListener("close", closed, true);
    return () => window.removeEventListener("close", closed, true);
  }, []);
  // The router keeps a page it has left, and with it this state (Activity); a sheet that was open when a link in it
  // was followed must not open again by itself when Back shows the page. The cleanup runs when the page is hidden
  // and when it unmounts; "pageshow" is the same for a page the browser itself kept (Safari's back-forward cache).
  useLayoutEffect(() => {
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) dispatch({ type: "close-add" });
    };
    window.addEventListener("pageshow", shown);
    return () => {
      window.removeEventListener("pageshow", shown);
      dispatch({ type: "close-add" });
    };
  }, []);
  const value = useMemo(
    () => ({ state, dispatch, opener, pendingUnarchive, openedAt, downType }),
    [state],
  );
  return (
    <PlaceActionsContext.Provider value={value}>
      {children}
    </PlaceActionsContext.Provider>
  );
}

/**
 * The open state of one sub-sheet, from the provider: null when `sheet` is
 * undefined (the component keeps its own state and its own trigger) or when
 * there is no provider (only unit tests render a page's parts alone).
 */
export function usePlaceSheet(sheet: PlaceSheetKey | undefined): {
  open: boolean;
  show: (opener?: HTMLElement | null) => void;
  close: () => void;
  opener: HTMLElement | null;
} | null {
  const context = useContext(PlaceActionsContext);
  const dispatch = context?.dispatch;
  const openerRef = context?.opener;
  const show = useCallback(
    (opener?: HTMLElement | null) => {
      if (opener && openerRef) openerRef.current = opener;
      if (sheet && dispatch) dispatch({ type: "open-sheet", sheet });
    },
    [sheet, dispatch, openerRef],
  );
  const close = useCallback(() => {
    if (sheet && dispatch) dispatch({ type: "close-sheet", sheet });
  }, [sheet, dispatch]);
  if (!context || !sheet) return null;
  return {
    open: context.state.sheet === sheet,
    show,
    close,
    opener: context.opener.current,
  };
}

/**
 * What a sub-sheet component reads: whether it is open and how to open and
 * close it. With a `sheet` key inside a provider the state is the page's; with
 * none (the component has its own trigger) or with no provider (a unit test)
 * it is the component's own. `setOpen(true, opener)` names the element focus
 * goes back to when it is not the one that was focused.
 */
export function useSheetOpen(sheet: PlaceSheetKey | undefined): {
  open: boolean;
  setOpen: (next: boolean, opener?: HTMLElement | null) => void;
  /** The provider's side of it, or null. */
  lifted: ReturnType<typeof usePlaceSheet>;
} {
  const lifted = usePlaceSheet(sheet);
  const [local, setLocal] = useState(false);
  const show = lifted?.show;
  const hide = lifted?.close;
  const setOpen = useCallback(
    (next: boolean, opener?: HTMLElement | null) => {
      if (show && hide) {
        if (next) show(opener);
        else hide();
        return;
      }
      setLocal(next);
    },
    [show, hide],
  );
  return { open: lifted ? lifted.open : local, setOpen, lifted };
}

/**
 * Whether the Edit panel is open. Inside a provider it is the page's shared
 * state (the bar hides while it is open); alone it is a local state, so a
 * screen still renders by itself in a test.
 */
export function usePlaceEditing(): [boolean, (next: boolean) => void] {
  const context = useContext(PlaceActionsContext);
  const dispatch = context?.dispatch;
  const [local, setLocal] = useState(false);
  const setShared = useCallback(
    (next: boolean) => dispatch?.({ type: "set-editing", editing: next }),
    [dispatch],
  );
  return context ? [context.state.editing, setShared] : [local, setLocal];
}

/**
 * What a press that opens the Add sheet does: focus the pressed element (Safari
 * does not focus a button when it is pressed, and the sheet gives focus back to
 * it on close), remember it as the opener, note the time of the press and open
 * the sheet. The bar's and the header's "Add here" press it; so does the
 * button of an archived organiser box's compartment card, which says why
 * nothing can be put there by opening the same blocked sheet. A press with no
 * provider (a unit test of a screen alone) does nothing.
 */
export function useOpenAdd(): (event: MouseEvent<HTMLElement>) => void {
  const context = useContext(PlaceActionsContext);
  const dispatch = context?.dispatch;
  const opener = context?.opener;
  const openedAt = context?.openedAt;
  return useCallback(
    (event) => {
      if (!dispatch || !opener || !openedAt) return;
      event.currentTarget.focus({ preventScroll: true });
      opener.current = event.currentTarget;
      openedAt.current = event.timeStamp;
      dispatch({ type: "open-add" });
    },
    [dispatch, opener, openedAt],
  );
}

/** Notes the time of the press that opens a dialog of the page's own (the blocked Check), for the same double-tap guard. */
export function useStampOpened(): (event: MouseEvent<HTMLElement>) => void {
  const openedAt = useContext(PlaceActionsContext)?.openedAt;
  return useCallback(
    (event) => {
      if (openedAt) openedAt.current = event.timeStamp;
    },
    [openedAt],
  );
}

/**
 * Whether this press, on a row of the sheet, is the second half of a double tap
 * on the button that opened it (a finger, within a third of a second of the
 * sheet opening): the press is then ignored, and a link does not navigate.
 * A keyboard press (`detail` 0) and a mouse are never ignored.
 */
function useIgnoresDoubleTap(): (event: MouseEvent<HTMLElement>) => boolean {
  const openedAt = useContext(PlaceActionsContext)?.openedAt;
  const downType = useContext(PlaceActionsContext)?.downType;
  return useCallback(
    (event) => {
      const native = event.nativeEvent as globalThis.MouseEvent & {
        pointerType?: string;
      };
      const touch = pressedByTouch({
        downType: downType?.current ?? null,
        clickType: native.pointerType,
        detail: event.detail,
        coarse:
          typeof window !== "undefined" &&
          window.matchMedia("(pointer: coarse)").matches,
      });
      if (
        !tapTooSoon({
          openedAt: openedAt?.current ?? null,
          at: event.timeStamp,
          touch,
        })
      ) {
        return false;
      }
      event.preventDefault();
      return true;
    },
    [openedAt, downType],
  );
}

/**
 * The one Add button. `bar`: below 1024 px, alone in an action bar above the
 * tab bar (52 px); not drawn while the Edit panel is open. `header`: from 1024
 * px, 44 px and secondary, beside the page's title (the place tree's "Add
 * place" is that screen's primary); it stays while the panel is open. Nothing
 * outside a provider. A view draws it only where the sheet has something to
 * show.
 */
export function AddHereButton({
  placement,
  variant = "primary",
}: {
  placement: "bar" | "header";
  variant?: "primary" | "secondary";
}) {
  const context = useContext(PlaceActionsContext);
  const press = useOpenAdd();
  if (!context) return null;
  if (placement === "bar" && !barShown(context.state)) return null;
  if (placement === "header") {
    return (
      <Button
        size="md"
        variant="secondary"
        icon={Plus}
        aria-haspopup="dialog"
        data-add-here=""
        onClick={press}
      >
        {ADD_HERE}
      </Button>
    );
  }
  return (
    <ActionBar label={ADD_HERE_GROUP} className="lg:hidden">
      <Button
        size="lg"
        variant={variant}
        icon={Plus}
        aria-haspopup="dialog"
        data-add-here=""
        onClick={press}
      >
        {ADD_HERE}
      </Button>
    </ActionBar>
  );
}

const ICONS: Record<AddRowIcon, LucideIcon> = {
  package: Package,
  wrench: Wrench,
  "list-plus": ListPlus,
  "map-pin": MapPin,
  "layout-grid": LayoutGrid,
  "shopping-bag": ShoppingBag,
};

const ROW_CLASS =
  "box-border flex min-h-18 w-full flex-1 items-center gap-3 border-0 bg-transparent px-4 py-2 text-left text-ink no-underline focus-visible:outline-offset-[-2px] active:bg-surface-2";

function AddHereRowView({
  row,
  onChoose,
}: {
  row: AddRow;
  onChoose: (row: AddRow, event: MouseEvent<HTMLElement>) => void;
}) {
  const labelId = useId();
  const hintId = useId();
  const ignoresDoubleTap = useIgnoresDoubleTap();
  const body = (
    <>
      <Icon icon={ICONS[row.icon]} size={24} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span id={labelId} className="type-body-strong">
          {row.label}
        </span>
        <span
          id={hintId}
          className={
            row.blocked ? "type-caption text-ink" : "type-caption text-muted"
          }
        >
          {row.hint}
        </span>
      </span>
      <Icon icon={ChevronRight} size={20} className="text-muted" />
    </>
  );
  return (
    <li className="m-0 flex">
      {row.href ? (
        <Pressable
          href={row.href}
          className={ROW_CLASS}
          aria-labelledby={labelId}
          aria-describedby={hintId}
          onClick={(event) => {
            ignoresDoubleTap(event);
          }}
        >
          {body}
        </Pressable>
      ) : (
        <Pressable
          className={ROW_CLASS}
          aria-labelledby={labelId}
          aria-describedby={hintId}
          aria-haspopup={row.blocked ? undefined : "dialog"}
          onClick={(event) => {
            if (!ignoresDoubleTap(event)) onChoose(row, event);
          }}
        >
          {body}
        </Pressable>
      )}
    </li>
  );
}

function AddHereGroup({
  group,
  onChoose,
}: {
  group: ReturnType<typeof addRowGroups>[number];
  onChoose: (row: AddRow, event: MouseEvent<HTMLElement>) => void;
}) {
  const captionId = useId();
  return (
    <div className="flex flex-col gap-2">
      {group.caption && (
        <h3 id={captionId} className="type-caps-label m-0 text-muted">
          {group.name}
        </h3>
      )}
      <RowList
        label={group.caption ? undefined : group.name}
        labelledBy={group.caption ? captionId : undefined}
      >
        {group.rows.map((row) => (
          <AddHereRowView key={row.key} row={row} onChoose={onChoose} />
        ))}
      </RowList>
    </div>
  );
}

/** The sheet's content: the rows under their captions. Presentational, exported for the static tests. */
export function AddHereList({
  rows,
  onChoose,
}: {
  rows: readonly AddRow[];
  onChoose: (row: AddRow, event: MouseEvent<HTMLElement>) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      {addRowGroups(rows).map((group) => (
        <AddHereGroup key={group.name} group={group} onChoose={onChoose} />
      ))}
    </div>
  );
}

/**
 * Puts focus on the Unarchive button of the Edit panel's "Archive or delete"
 * card (it carries `data-unarchive`), scrolled into view. False when the panel
 * is not open, so there is no such button.
 */
function focusUnarchiveButton(): boolean {
  if (typeof document === "undefined") return false;
  const target = document.querySelector<HTMLElement>("[data-unarchive]");
  if (!target) return false;
  target.scrollIntoView({ block: "center" });
  target.focus({ preventScroll: true });
  return true;
}

/**
 * "Show Unarchive": opens the Edit panel and puts focus on its Unarchive
 * button. With the panel already open the focus is made at once; otherwise the
 * provider holds the request until the panel has drawn the button
 * (`useFocusUnarchiveWhenAsked`, called by the panel): no timer.
 */
export function useShowUnarchive(): () => void {
  const context = useContext(PlaceActionsContext);
  const dispatch = context?.dispatch;
  const pending = context?.pendingUnarchive;
  return useCallback(() => {
    if (focusUnarchiveButton()) return;
    if (!dispatch || !pending) return;
    pending.current = true;
    dispatch({ type: "set-editing", editing: true });
  }, [dispatch, pending]);
}

/** Called by the Edit panel: when "Show Unarchive" asked for it, focus its Unarchive button now that it is drawn. */
export function useFocusUnarchiveWhenAsked(): void {
  const pending = useContext(PlaceActionsContext)?.pendingUnarchive;
  useEffect(() => {
    if (!pending?.current) return;
    pending.current = false;
    focusUnarchiveButton();
  }, [pending]);
}

/**
 * The one button of a blocked sheet or dialog. On the archived place's own
 * page, "Show Unarchive": it closes the sheet or dialog (`closeThen` waits for
 * its native `close` event) and then opens Edit with focus on Unarchive. On a
 * place inside an archived one there is nothing to unarchive here: a link of
 * the same size and weight, "Open <archived name>", to that place's page.
 */
export function ArchivedButton({
  block,
  size,
  wide = false,
  closeThen,
}: {
  block: AddHereBlock;
  size: "md" | "lg";
  /** Full width. */
  wide?: boolean;
  closeThen: (event: MouseEvent<HTMLElement>, next: () => void) => void;
}) {
  const showUnarchive = useShowUnarchive();
  const ignoresDoubleTap = useIgnoresDoubleTap();
  // The archived place's name is in the link's words, and a name can be long: the words wrap (52 px at least) instead of leaving the button.
  if (block.open) {
    return (
      <Button
        size={size}
        block={wide}
        wrap
        href={block.open.href}
        onClick={(event) => {
          ignoresDoubleTap(event);
        }}
      >
        {block.open.label}
      </Button>
    );
  }
  return (
    <Button
      size={size}
      block={wide}
      wrap
      onClick={(event) => {
        if (!ignoresDoubleTap(event)) closeThen(event, showUnarchive);
      }}
    >
      {block.show}
    </Button>
  );
}

/**
 * The warning of a blocked sheet, with its icon (never colour alone). It is the
 * dialog's own detail paragraph, so a screen reader announces it with the title
 * when the sheet opens, as it does for the blocked Check dialog.
 */
function ArchivedWarning({ block }: { block: AddHereBlock }) {
  return (
    <span className="flex items-start gap-2">
      <Icon icon={TriangleAlert} size={20} className="mt-0.5" />
      <span>{block.warning}</span>
    </span>
  );
}

/**
 * The sheet "Add to <place>". Nothing without rows (or a blocked state) and
 * nothing outside a provider. Like every sheet of the app, the closed dialog
 * carries its title and Close in the first HTML and its body only while open.
 * A row with a sheet of its own closes this one and, when the dialog's native
 * `close` event has fired, opens that sheet; a blocked row moves focus to
 * `onBlocked`'s target in the same order.
 */
export function AddHereSheet({
  placeName,
  rows,
  blocked = null,
  onBlocked,
}: {
  placeName: string;
  rows: readonly AddRow[];
  /** An archived place: the sheet shows a warning and one button (Show Unarchive, or a link to the archived place) instead of rows. */
  blocked?: AddHereBlock | null;
  onBlocked?: (target: "map" | "edit") => void;
}) {
  const context = useContext(PlaceActionsContext);
  if (!context || (rows.length === 0 && !blocked)) return null;
  const { state, dispatch, opener } = context;

  function closeThen(event: MouseEvent<HTMLElement>, next: () => void): void {
    const dialog = event.currentTarget.closest("dialog");
    if (!dialog) {
      dispatch({ type: "close-add" });
      next();
      return;
    }
    afterDialogClose(dialog, () => dispatch({ type: "close-add" }), next);
  }

  function choose(row: AddRow, event: MouseEvent<HTMLElement>) {
    closeThen(event, () => {
      if (row.blocked) {
        onBlocked?.(row.blocked);
        return;
      }
      const sheet = row.sheet;
      if (!sheet) return;
      // The shell has given focus back to "Add here"; the next sheet records it as its opener.
      opener.current?.focus({ preventScroll: true });
      dispatch({ type: "open-sheet", sheet });
    });
  }

  return (
    <BottomSheet
      open={state.add}
      onClose={() => dispatch({ type: "close-add" })}
      title={addSheetTitle(placeName)}
      {...(state.add && blocked
        ? { detail: <ArchivedWarning block={blocked} /> }
        : {})}
    >
      {state.add &&
        (blocked ? (
          <ArchivedButton
            block={blocked}
            size="lg"
            wide
            closeThen={closeThen}
          />
        ) : (
          <AddHereList rows={rows} onChoose={choose} />
        ))}
    </BottomSheet>
  );
}
