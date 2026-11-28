/**
 * What the draft page does about being hidden and shown again after Discard.
 *
 * The router keeps a page's state while another page is open on top of it, so
 * Back after Discard shows the discarded draft again with its dialog stuck on
 * "Discarding…". When the page is hidden, the dialog's state is put back to
 * rest; when it is shown again after a discard, the owner is sent to /add,
 * because the draft is gone.
 */
export function createDiscardRest(actions: {
  /** Closes the confirm dialog and ends "Discarding…". */
  reset: () => void;
  /** Sends the owner to /add. */
  leave: () => void;
}) {
  let discarded = false;
  return {
    /** The server has discarded the draft. */
    markDiscarded() {
      discarded = true;
    },
    /** The page is hidden (another page opens on top of it) or goes away. */
    hidden() {
      actions.reset();
    },
    /** The page is shown again, or the browser restores it from its cache. */
    shown() {
      if (discarded) actions.leave();
    },
    get discarded() {
      return discarded;
    },
  };
}
