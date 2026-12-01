/** The help under the typed field in Put away: a barcode is typed there too. */
export const PUT_AWAY_ENTRY_HELP =
  "The six characters on a Bindex label, or the number under a barcode.";

/** The help under the typed field in the other modes. */
export const ENTRY_HELP = "Six characters, printed on the label.";

/**
 * What a press of Find does with the typed text: `text` is what is looked up
 * (null when the field holds nothing but spaces), `next` what the field holds
 * afterwards. Only Put away clears the field (`clearAfterSubmit`): a second
 * reader scan must not be appended to the first. In Look up, Take out and
 * Count the text stays, as it always did: a cleared field there would let each
 * reader scan in Take out remove one more, with nothing like the camera's
 * repeat filter to guard the typed path.
 */
export function submitTyped(
  code: string,
  clearAfterSubmit: boolean,
): { text: string | null; next: string } {
  const text = code.trim();
  if (!text) return { text: null, next: code };
  return { text, next: clearAfterSubmit ? "" : code };
}
