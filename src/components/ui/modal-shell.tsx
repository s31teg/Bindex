"use client";

import { X } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cx } from "./cx";
import { IconButton } from "./icon-button";
import { footerRoom, isUnderFooter } from "./modal-footer";
import {
  createLeaveWatch,
  createModalController,
  isBackdropClick,
} from "./modal-logic";
import {
  currentOpener,
  listenForPresses,
  releaseContainerFocus,
} from "./opener";

// Safari does not focus a button that is pressed: remember presses, so a sheet has an opener to return focus to.
listenForPresses();

/*
 * What shows beside a sticky footer. The footer is as wide as the column of
 * content, and the sheet has a gutter on each side of it (16 px on a phone, 24
 * px in the desktop dialog). Content that reaches into a gutter (a row of
 * chips scrolls to the sheet's edge) would show beside the footer as it
 * scrolls under it. So the footer paints the sheet's surface colour (the
 * theme's token, so it follows the scheme) into each gutter, for its own
 * height, with its own flat shadows: the footer's box, its top rule and
 * everything in it stay where they are, and a sheet with nothing in a gutter
 * looks as it did.
 *
 * A phone's sheet is square at the bottom: one shadow a side, 1.5rem wide
 * (the desktop dialog's gutter, the widest; a safe area can be wider still).
 *
 * A dialog has rounded corners (10 px), and a shadow that reached into the
 * bottom corner would paint over the dialog's anti-aliased border arc and
 * change it. So each side is two flat shadows that together cover the whole
 * gutter except the 10 px square in the corner: one 14 px wide, from the
 * footer's edge inward and full height, and one that starts at the sheet's
 * edge and stops 10 px above the bottom (a negative spread of 5 px, moved 5 px
 * up).
 */
// Whole class names, written out: Tailwind finds a class by reading the source, so none is built from parts.
const GUTTERS_PHONE =
  "[box-shadow:calc(-1*max(1.5rem,env(safe-area-inset-left)))_0_0_0_var(--color-surface),max(1.5rem,env(safe-area-inset-right))_0_0_0_var(--color-surface)]";
const GUTTERS_ROUND =
  "[box-shadow:-14px_0_0_0_var(--color-surface),-29px_-5px_0_-5px_var(--color-surface),14px_0_0_0_var(--color-surface),29px_-5px_0_-5px_var(--color-surface)]";
const GUTTERS_ROUND_FROM_MD =
  "md:[box-shadow:-14px_0_0_0_var(--color-surface),-29px_-5px_0_-5px_var(--color-surface),14px_0_0_0_var(--color-surface),29px_-5px_0_-5px_var(--color-surface)]";

export type ModalShellProps = {
  open: boolean;
  /** Called when the user dismisses it (Escape, backdrop, Close). Set `open` to false in response. */
  onClose: () => void;
  title: string;
  description?: ReactNode;
  /**
   * A second paragraph that matters as much as the description, in ink and
   * read with it: a screen reader announces both when the dialog opens.
   */
  detail?: ReactNode;
  children?: ReactNode;
  /** Actions, right-aligned: secondary first, then the primary or danger button. */
  footer?: ReactNode;
  /** Layout: a centred dialog, or a sheet that attaches to the bottom on phones. */
  variant: "dialog" | "sheet";
  /**
   * A sheet whose content can be longer than the screen keeps its footer in
   * view: it sticks to the bottom edge while the content scrolls under it.
   * Off by default; only the sheets that grow with what they hold set it.
   */
  stickyFooter?: boolean;
  /** Close when the scrim is clicked. Defaults to true. */
  dismissOnBackdrop?: boolean;
  /**
   * By default a sheet that is open when its page is left (a link in it, the
   * browser's back) tells its owner to close, so it is not open when the page
   * is shown again. Put away is designed to stay open and be drawn again.
   */
  keepWhenLeft?: boolean;
  className?: string;
};

/**
 * Internal: the native <dialog> behind Dialog and BottomSheet. showModal()
 * gives the focus trap, inert page, top layer and Escape. Focus moves to the
 * title on open and returns to the opener on close. Mounting it already open
 * works, StrictMode included (see createModalController).
 */
export function ModalShell({
  open,
  onClose,
  title,
  description,
  detail,
  children,
  footer,
  variant,
  dismissOnBackdrop = true,
  stickyFooter = false,
  keepWhenLeft = false,
  className,
}: ModalShellProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  const detailId = useId();
  const describedBy =
    [description ? descId : null, detail ? detailId : null]
      .filter(Boolean)
      .join(" ") || undefined;
  const sheet = variant === "sheet";
  const [controller] = useState(createModalController);
  const [leave] = useState(createLeaveWatch);
  const latest = useRef({ open, keepWhenLeft, onClose });
  latest.current = { open, keepWhenLeft, onClose };

  // The page that holds this sheet was left (Activity hid it): tell the owner to close it. A dialog that has left the
  // document instead was drawn again with its page, not left: the owner keeps it open.
  useLayoutEffect(
    () =>
      leave.mount(() => {
        const dialog = ref.current;
        return {
          ...latest.current,
          attached: () => dialog === null || dialog.isConnected,
        };
      }),
    [leave],
  );

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    controller.sync(dialog, open, {
      activeElement: currentOpener,
      settleFocus: releaseContainerFocus,
      focusTitle: () => titleRef.current?.focus(),
    });
  }, [open, controller]);

  // A dialog that moves on to its next step (a new title) while open: the
  // button that was pressed is gone, so focus goes to the new title, which
  // is also what a screen reader then announces.
  const shownTitle = useRef(title);
  useEffect(() => {
    if (shownTitle.current === title) return;
    shownTitle.current = title;
    if (open) titleRef.current?.focus();
  }, [title, open]);

  // A sticky footer is as tall as what it holds: 81 px with its buttons only,
  // taller while a sentence stands above them (and taller still when that
  // sentence wraps). The room kept under a scrolled-to control follows the
  // footer's real height, so a control that takes focus is never under it, and
  // when the footer grows while a control in the content has focus, that
  // control is brought back above it. Nothing is measured unless the footer is
  // sticky and the sheet is open, and the observer goes when the sheet closes.
  const hasFooter = Boolean(footer);
  useEffect(() => {
    if (!stickyFooter || !open || !hasFooter) return;
    const dialog = ref.current;
    const footerNode = footerRef.current;
    if (!dialog || !footerNode || typeof ResizeObserver === "undefined") return;
    const follow = () => {
      const box = footerNode.getBoundingClientRect();
      dialog.style.scrollPaddingBottom = `${footerRoom(box.height)}px`;
      const focused = document.activeElement;
      if (
        focused instanceof HTMLElement &&
        dialog.contains(focused) &&
        !footerNode.contains(focused) &&
        isUnderFooter(focused.getBoundingClientRect().bottom, box.top)
      ) {
        focused.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    };
    const observer = new ResizeObserver(follow);
    observer.observe(footerNode);
    return () => {
      observer.disconnect();
      dialog.style.removeProperty("scroll-padding-bottom");
    };
  }, [stickyFooter, open, hasFooter]);

  // Unmounting while open must not leave the page inert.
  useEffect(() => {
    const dialog = ref.current;
    return () => {
      if (dialog) controller.dispose(dialog);
    };
  }, [controller]);

  function handleClose() {
    // Fires for Escape and for close(); the controller restores focus and says
    // whether the owner should be told.
    if (controller.handleClose(open)) onClose();
  }

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: clicking the scrim is a pointer shortcut; Escape and the Close button are the keyboard paths
    <dialog
      ref={ref}
      data-modal={variant}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      onClose={handleClose}
      onClick={(event) => {
        if (
          isBackdropClick(event.target, event.currentTarget, dismissOnBackdrop)
        ) {
          onClose();
        }
      }}
      className={cx(
        "box-border max-h-[calc(100dvh-16px)] overflow-auto border border-wall bg-surface p-0 text-ink open:flex open:flex-col backdrop:bg-scrim",
        sheet
          ? "m-0 mt-auto w-full max-w-none rounded-t-lg border-b-0 open:animate-sheet-in md:m-auto md:w-[calc(100%-32px)] md:max-w-110 md:rounded-lg md:border-b md:open:animate-fade-in"
          : "m-auto w-[calc(100%-32px)] max-w-110 rounded-lg open:animate-fade-in",
        // Room under a scrolled-to element for the sticky footer: 7rem, which
        // fits a footer of 81 px. A taller footer raises it (see the effect above).
        stickyFooter && "scroll-pb-28",
        className,
      )}
    >
      <div
        className={cx(
          "flex flex-col gap-4 p-6",
          sheet &&
            "gap-3 pt-2 pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(16px+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] md:p-6",
        )}
      >
        {sheet && (
          <span
            aria-hidden="true"
            className="block h-1 w-9 self-center rounded-sm bg-muted md:hidden"
          />
        )}
        <div className="flex items-start justify-between gap-3">
          <h2
            ref={titleRef}
            id={titleId}
            tabIndex={-1}
            className="type-h2 min-w-0 flex-1 outline-none"
          >
            {title}
          </h2>
          {sheet && (
            <IconButton
              icon={X}
              label="Close"
              onClick={onClose}
              className="-mt-1 -mr-2"
            />
          )}
        </div>
        {description && (
          <p id={descId} className="type-body text-muted">
            {description}
          </p>
        )}
        {detail && (
          <p id={detailId} className="type-body m-0">
            {detail}
          </p>
        )}
        {children}
        {footer && (
          <div
            ref={footerRef}
            data-modal-footer=""
            className={cx(
              "flex flex-wrap justify-end gap-2",
              stickyFooter &&
                cx(
                  sheet ? GUTTERS_PHONE : GUTTERS_ROUND,
                  sheet && GUTTERS_ROUND_FROM_MD,
                  "sticky bottom-0 z-10 -mb-[calc(16px+env(safe-area-inset-bottom))] border-line border-t bg-surface pt-3 pb-[calc(16px+env(safe-area-inset-bottom))] md:-mb-6 md:pb-6",
                ),
            )}
          >
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}
