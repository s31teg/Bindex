/**
 * Where focus goes back to when the control that held it is replaced while the
 * overlaid detail panel is open (DockBehaviour). The panel's content arrives in
 * pieces: a placeholder is swapped for the item's details, and the details
 * for the label block, so the focused control can be removed from the page. The
 * browser then drops focus on the page behind the scrim, outside the modal.
 *
 * A control is told apart by its label (its aria-label, else its text), which
 * is what a person hears; the placeholder's Close link and the real one have
 * the same label, so focus stays on Close.
 */

/** What was focused inside the panel: its label and its place among the focusable controls. */
export type FocusMark = { label: string; index: number };

/** The label of a control: its aria-label, else its text, with white space made single. */
export function controlLabel(
  ariaLabel: string | null,
  text: string | null,
): string {
  return (ariaLabel ?? text ?? "").replace(/\s+/g, " ").trim();
}

/**
 * The control that now stands where the marked one was: the one with the same
 * label (the nearest one when several have it), else the one at the same place
 * in the list, else the last. Null when there is no mark or nothing is
 * focusable, and the panel itself takes the focus then.
 */
export function restoreIndex(
  mark: FocusMark | null,
  labels: readonly string[],
): number | null {
  if (!mark || labels.length === 0) return null;
  let best: number | null = null;
  labels.forEach((label, index) => {
    if (label === "" || label !== mark.label) return;
    if (
      best === null ||
      Math.abs(index - mark.index) < Math.abs(best - mark.index)
    ) {
      best = index;
    }
  });
  return best ?? Math.min(mark.index, labels.length - 1);
}
