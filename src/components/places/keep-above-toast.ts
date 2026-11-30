"use client";

import { type RefObject, useEffect } from "react";

/** The top and bottom of a box on the screen, in px from the top of the viewport. */
export type Band = { top: number; bottom: number };

/** The room kept between a field and the toast above which it stands. */
export const TOAST_GAP = 8;

/**
 * How far to scroll the page down (px) so that `field` stands above `toast`
 * with `gap` between them. 0 when there is no toast (a box with no height is
 * none), when the field is clear of it, or when the field is below it
 * altogether (then the toast is not on the field, and the page's own room for
 * its action bar is what keeps the field reachable).
 */
export function scrollToClearToast(
  field: Band,
  toast: Band | null,
  gap = TOAST_GAP,
): number {
  if (!toast || toast.bottom - toast.top <= 0) return 0;
  const covered = field.bottom > toast.top - gap && field.top < toast.bottom;
  return covered ? Math.ceil(field.bottom - (toast.top - gap)) : 0;
}

/**
 * Keeps `ref` (a field the owner is about to use) out from under the toast.
 * While `active` it looks when it appears and whenever the toast's box changes
 * (a toast comes up, is replaced or goes), and scrolls the page just far enough
 * that the field stands above the toast. The toast sits at the bottom of the
 * screen for up to ten seconds, and a field below a map is down there too.
 *
 * On Arrange bins, the one screen that uses it, every toast comes with a
 * change of what is chosen, so the look on appearing is what does the work
 * there (flow 77). Watching the toast's box is the safeguard for a screen
 * where a toast comes up while its field stays as it is.
 */
export function useKeepAboveToast(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
): void {
  useEffect(() => {
    if (!active) return;
    const box = document.querySelector("[data-toast-box]");
    let frame = 0;
    const look = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const field = ref.current;
        if (!field || !box) return;
        const by = scrollToClearToast(
          field.getBoundingClientRect(),
          box.getBoundingClientRect(),
        );
        // At once, not smoothly: a chosen cell scrolls itself into view in
        // the same moment, and that would cancel a smooth scroll half way.
        if (by > 0) window.scrollBy({ top: by, behavior: "instant" });
      });
    };
    look();
    const observer = box ? new MutationObserver(look) : null;
    if (box) observer?.observe(box, { childList: true, subtree: true });
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ref, active]);
}
