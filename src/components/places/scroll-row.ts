/** The part of an element's box a scroll container needs to place it. */
export type Box = { top: number; bottom: number };

/**
 * How far to scroll a container so a row is fully inside it: 0 when it already
 * is, the shortest distance (plus a margin) otherwise. Positive scrolls down.
 * Pure, so the rule can be tested without a browser.
 */
export function scrollDelta(row: Box, container: Box, margin = 8): number {
  if (row.bottom > container.bottom) {
    return Math.min(
      row.bottom - container.bottom + margin,
      // Never push the row's top out of view while bringing its bottom in.
      row.top - container.top,
    );
  }
  if (row.top < container.top) return row.top - container.top - margin;
  return 0;
}

/** The nearest ancestor that scrolls vertically, or null when the page itself does. */
export function scrollParent(element: HTMLElement): HTMLElement | null {
  for (
    let parent = element.parentElement;
    parent;
    parent = parent.parentElement
  ) {
    const overflow = getComputedStyle(parent).overflowY;
    if (
      (overflow === "auto" || overflow === "scroll") &&
      parent.scrollHeight > parent.clientHeight
    ) {
      return parent;
    }
  }
  return null;
}

/**
 * Scrolls the container that holds `row` (only that one, never the page) so
 * the row is in view. Used for the place tree, which scrolls on its own beside
 * the open place.
 */
export function revealRow(row: HTMLElement): void {
  const scroller = scrollParent(row);
  if (!scroller) return;
  const delta = scrollDelta(
    row.getBoundingClientRect(),
    scroller.getBoundingClientRect(),
  );
  if (delta !== 0) scroller.scrollTop += delta;
}
