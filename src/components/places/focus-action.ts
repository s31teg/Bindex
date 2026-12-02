/**
 * After "Add bags" is pressed in the empty state ("No bags yet"), or after a
 * grid is added, the page refreshes and the button that was pressed goes. Focus
 * would fall to the page behind, so it goes to the page's visible "Add here":
 * the bar's on a phone, the header's from 1024 px (design-spec amendment 50).
 */

/** One button as the page has it. */
export type ButtonFacts = { text: string; visible: boolean };

/** The index of the first visible button that says `label`, or -1. */
export function pickButton(
  buttons: readonly ButtonFacts[],
  label: string,
): number {
  const wanted = label.trim();
  return buttons.findIndex(
    (button) => button.visible && button.text.trim() === wanted,
  );
}

const TRIES = 40;
const EVERY_MS = 100;

/**
 * Once `opener` has left the page (and only then), puts focus on the visible
 * "Add here" button (`[data-add-here]`) that says `label`, unless the owner
 * has since focused something else. Looks every 100 ms for 4 seconds; an opener
 * that stays (the Add here button itself) needs nothing and is left alone.
 */
export function focusActionAfterRemoval(
  opener: HTMLElement | null,
  label: string,
): void {
  if (typeof document === "undefined" || !opener) return;
  let tries = 0;
  const look = () => {
    tries += 1;
    if (opener.isConnected) {
      if (tries < TRIES) setTimeout(look, EVERY_MS);
      return;
    }
    const now = document.activeElement;
    if (now && now !== document.body) return;
    const found = [
      ...document.querySelectorAll<HTMLElement>("button[data-add-here]"),
    ];
    const index = pickButton(
      found.map((button) => ({
        text: button.textContent ?? "",
        visible: button.getClientRects().length > 0,
      })),
      label,
    );
    const button = found[index];
    if (button) button.focus({ preventScroll: true });
    else if (tries < TRIES) setTimeout(look, EVERY_MS);
  };
  setTimeout(look, EVERY_MS);
}
