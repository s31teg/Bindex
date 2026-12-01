/**
 * Whether a Put away sheet has been closed by the browser (Escape) while the
 * scanner has not heard of it yet. A dialog that the browser closes loses its
 * `open` state at once, but the app is told by the dialog's `close` event, a
 * task later. A hand-held reader's scan that ends in that moment must not be
 * answered with a notice on a sheet nobody can see: the sheet is over, and the
 * scan is a new one.
 */
export function sheetClosedUnderneath(
  dialog: { open: boolean } | null,
): boolean {
  return dialog !== null && !dialog.open;
}
