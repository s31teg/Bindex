"use client";

import { X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { cx } from "./cx";
import { IconButton } from "./icon-button";
import { createModalController, isBackdropClick } from "./modal-logic";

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
  className,
}: ModalShellProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const descId = useId();
  const detailId = useId();
  const describedBy =
    [description ? descId : null, detail ? detailId : null]
      .filter(Boolean)
      .join(" ") || undefined;
  const sheet = variant === "sheet";
  const [controller] = useState(createModalController);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    controller.sync(dialog, open, {
      activeElement: () => document.activeElement as HTMLElement | null,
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
        // Room under a scrolled-to element for the sticky footer.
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
            data-modal-footer=""
            className={cx(
              "flex flex-wrap justify-end gap-2",
              stickyFooter &&
                "sticky bottom-0 z-10 -mb-[calc(16px+env(safe-area-inset-bottom))] border-line border-t bg-surface pt-3 pb-[calc(16px+env(safe-area-inset-bottom))] md:-mb-6 md:pb-6",
            )}
          >
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}
