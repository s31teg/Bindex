/**
 * The room a sheet with a sticky footer keeps under whatever it scrolls to.
 * Pure arithmetic, kept apart so it can be tested without a browser.
 */

/**
 * The room the shell has always kept (the dialog's `scroll-pb-28`, 7rem): it
 * fits a footer of 81 px with some air, and no sheet gets less than it.
 */
export const FOOTER_ROOM_MIN = 112;

/** The air between a scrolled-to control and the footer's top edge. */
export const FOOTER_GAP = 16;

/**
 * The scroll padding under the content: the footer's real height plus a small
 * gap, and never less than the room the shell has always kept. A height that
 * cannot be measured (a closed dialog has none) keeps the old room.
 */
export function footerRoom(footerHeight: number): number {
  if (!Number.isFinite(footerHeight) || footerHeight <= 0) {
    return FOOTER_ROOM_MIN;
  }
  return Math.max(FOOTER_ROOM_MIN, Math.ceil(footerHeight) + FOOTER_GAP);
}

/** A control whose bottom edge is lower than the footer's top edge is partly under it. */
export function isUnderFooter(
  controlBottom: number,
  footerTop: number,
): boolean {
  return controlBottom > footerTop;
}
