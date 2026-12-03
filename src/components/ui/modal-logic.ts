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
      env: {
        activeElement: () => Focusable | null;
        focusTitle: () => void;
        /**
         * Runs after the opener is known and before the dialog opens: lets the
         * page let go of a container the browser focused instead of the pressed
         * button (see opener.ts), so the native dialog does not restore focus
         * to it, with a ring, when it closes.
         */
        settleFocus?: () => void;
      },
    ) {
      if (open && !dialog.open) {
        opener ??= env.activeElement();
        env.settleFocus?.();
        dialog.showModal();
        env.focusTitle();
      } else if (!open && dialog.open) {
        dialog.close();
      }
    },
    /**
     * The cleanup of the mount effect: never leave the page inert. A shell
     * that goes away while it is open (an owner that gives it a new key when
     * it closes) also gives the focus back, as `handleClose` does for a shell
     * that stays; a hidden or removed opener takes none. The opener is kept,
     * for the reopen after StrictMode's rehearsal.
     */
    dispose(dialog: DialogLike) {
      if (!dialog.open) return;
      swallow += 1;
      dialog.close();
      restoreFocus(opener);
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

/** What the leave watch reads from the shell, at the moment the page is left. */
export type LeaveSnapshot = {
  open: boolean;
  /** Put away's opt-out: the sheet stays open across a navigation. */
  keepWhenLeft: boolean;
  onClose: () => void;
  /**
   * Whether the shell's dialog is still in the document. A page that Activity
   * hides keeps its elements (hidden); a sheet whose page is only drawn again
   * is taken out and mounted anew, and its owner keeps it open. Left out, the
   * dialog counts as there.
   */
  attached?: () => boolean;
};

/**
 * Tells a shell's owner to close it when the page that holds it is left, kept
 * apart from React so it can be tested without a browser.
 *
 * With Cache Components Next keeps a page the visitor has left, hidden with
 * React Activity, state and all. A sheet that was open stays open in that
 * state and is drawn again, modal over the page, when the visitor comes back.
 * Activity runs a hidden page's layout-effect cleanups, so the shell's layout
 * effect returns what `mount` gives: a cleanup that, when the shell was open,
 * schedules a close. It is a microtask, not a call, because StrictMode (in
 * development) runs the cleanup and the mount again at once: the next `mount`
 * bumps the generation, and a close scheduled by an older one is dropped. The
 * native dialog itself is already closed by the controller's dispose. A shell
 * whose dialog has been removed from the document by then was not left but
 * drawn again, and tells nobody.
 */
export function createLeaveWatch(
  schedule: (task: () => void) => void = queueMicrotask,
) {
  let generation = 0;
  return {
    /** The layout effect of a shell; `read` gives its latest props. Returns the cleanup. */
    mount(read: () => LeaveSnapshot): () => void {
      generation += 1;
      const mine = generation;
      return () => {
        const { open, keepWhenLeft, attached } = read();
        if (!open || keepWhenLeft) return;
        schedule(() => {
          if (generation !== mine) return;
          // Taken out of the document, not hidden: the page was drawn again and this sheet is mounted anew (a place that
          // gains a grid swaps its view). Its owner still wants it open.
          if (attached && !attached()) return;
          read().onClose();
        });
      };
    },
  };
}
