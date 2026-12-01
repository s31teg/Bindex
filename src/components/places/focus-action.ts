/**
 * After "Add bags" is pressed in the empty state ("No bags yet"), the page
 * refreshes and that button goes: the rows and the action bar's own "Add bags"
 * take its place. Focus would fall to the page behind, so it goes to the action
 * bar's button of the same name, like the opener's place in the page.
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
 * `[data-place-actions]` button that says `label`, unless the owner has since
 * focused something else. Looks every 100 ms for 4 seconds; an opener that
 * stays (the action bar's own button) needs nothing and is left alone.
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
      ...document.querySelectorAll<HTMLElement>("[data-place-actions] button"),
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
