/**
 * Small rules of the native-dialog shell, kept apart so they can be tested
 * without a browser.
 */

/**
 * A click closes the dialog only when it lands on the dialog element itself
 * (the backdrop is part of it), not on something inside the panel, and only
 * when backdrop dismissal is on.
 */
export function isBackdropClick(
  target: unknown,
  currentTarget: unknown,
  dismissOnBackdrop: boolean,
): boolean {
  return dismissOnBackdrop && target === currentTarget;
}

type Focusable = { isConnected: boolean; focus: () => void };

/**
 * Returns focus to the element that was focused when the dialog opened, if it
 * is still on the page. Reports whether it did.
 */
export function restoreFocus(opener: Focusable | null | undefined): boolean {
  if (!opener?.isConnected) return false;
  opener.focus();
  return true;
}

/** The part of a native <dialog> the lifecycle touches. */
export type DialogLike = {
  open: boolean;
  showModal: () => void;
  close: () => void;
};

/**
 * The open/close lifecycle of the native <dialog> behind Dialog and
 * BottomSheet, kept apart from React so it can be tested without a browser.
 *
 * Why it is not three lines in an effect: `close()` fires its `close` event
 * *later* (a queued task), not at once. React StrictMode runs every effect's
 * cleanup and then the effect again on mount, in development. A shell that is
 * mounted already open is therefore closed by its own cleanup, opened again by
 * the effect, and then receives the first close's event, which looks like the
 * user dismissing it: the owner's `onClose` runs and the sheet vanishes. A
 * close the shell itself causes while tearing down is counted and its event
 * swallowed, with the opener kept for the reopen.
 */
export function createModalController() {
  let opener: Focusable | null = null;
  let swallow = 0;

  return {
    /** The effect that follows the `open` prop. */
    sync(
      dialog: DialogLike,
      open: boolean,
      env: { activeElement: () => Focusable | null; focusTitle: () => void },
    ) {
      if (open && !dialog.open) {
        opener ??= env.activeElement();
        dialog.showModal();
        env.focusTitle();
      } else if (!open && dialog.open) {
        dialog.close();
      }
    },
    /** The cleanup of the mount effect: never leave the page inert. */
    dispose(dialog: DialogLike) {
      if (!dialog.open) return;
      swallow += 1;
      dialog.close();
    },
    /**
     * The native `close` event (Escape, `close()`). Restores focus and says
     * whether the owner should hear of it: not when the shell's own teardown
     * caused it, and not when the owner already has it closed.
     */
    handleClose(open: boolean): boolean {
      if (swallow > 0) {
        swallow -= 1;
        return false;
      }
      restoreFocus(opener);
      opener = null;
      return open;
    },
  };
}
