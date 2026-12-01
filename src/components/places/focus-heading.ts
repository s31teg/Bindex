/**
 * After "Add place" opens a new storage box, focus goes to the page's h1
 * (amendment 44), so a screen reader starts on "Box 07" and not where the
 * sheet's button was. The page arrives a moment after `router.push`, so the
 * heading is looked for until it shows, for a few seconds at most.
 */

/** One heading as the page has it. */
export type HeadingFacts = { text: string; visible: boolean };

/** The index of the visible h1 that says `name`, or -1. A page has two (phone header, desktop title); one is hidden. */
export function pickHeading(
  headings: readonly HeadingFacts[],
  name: string,
): number {
  const wanted = name.trim();
  return headings.findIndex(
    (heading) => heading.visible && heading.text.trim() === wanted,
  );
}

const TRIES = 40;
const EVERY_MS = 100;

/**
 * Focuses the visible h1 whose text is `name`, trying every 100 ms for 4
 * seconds. It does nothing if the page never shows it (the owner went
 * elsewhere), and never steals focus from a field the owner is already typing in.
 */
export function focusHeadingOf(name: string): void {
  if (typeof document === "undefined") return;
  let tries = 0;
  const look = () => {
    tries += 1;
    const found = [...document.querySelectorAll<HTMLElement>("h1")];
    const index = pickHeading(
      found.map((h1) => ({
        text: h1.textContent ?? "",
        visible: h1.getClientRects().length > 0,
      })),
      name,
    );
    const heading = found[index];
    if (heading) {
      const now = document.activeElement;
      const typing =
        now instanceof HTMLInputElement ||
        now instanceof HTMLTextAreaElement ||
        now instanceof HTMLSelectElement;
      if (typing) return;
      heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
      return;
    }
    if (tries < TRIES) setTimeout(look, EVERY_MS);
  };
  setTimeout(look, EVERY_MS);
}
