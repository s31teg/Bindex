/**
 * Pure rules of the QuantityStepper, kept apart from the component so they
 * can be tested without a DOM.
 */

/** A quantity never goes below zero. */
export const MIN_QUANTITY = 0;

/** What Page Up and Page Down move by, in steps. */
export const PAGE_STEPS = 10;

/** Clamps to a whole number between 0 and `max`; NaN and infinities become 0. */
export function clampQuantity(n: number, max: number): number {
  if (!Number.isFinite(n)) return MIN_QUANTITY;
  return Math.min(max, Math.max(MIN_QUANTITY, Math.floor(n)));
}

/**
 * The signed change a key asks for in the numeric input, or null when the key
 * is not a spin key: Arrow Up and Down move one step, Page Up and Page Down
 * ten. Home and End are left to the caret.
 */
export function keyDelta(key: string, step: number): number | null {
  switch (key) {
    case "ArrowUp":
      return step;
    case "ArrowDown":
      return -step;
    case "PageUp":
      return step * PAGE_STEPS;
    case "PageDown":
      return -step * PAGE_STEPS;
    default:
      return null;
  }
}

/**
 * What typing did: `draft` is the digits to show (possibly empty while the
 * person retypes), `value` the clamped quantity to report, or null while the
 * field is empty. With `keepOver`, a number above `max` is not clamped: the
 * digits stay as typed, `value` is null (nothing is reported) and `over` is
 * true, so a screen can say the number is too big instead of acting on a
 * clamped one (a hand-held reader's 13 digits typed into a focused amount
 * field must never become the largest amount).
 */
export function readDraft(
  typed: string,
  max: number,
  keepOver = false,
): { draft: string; value: number | null; over?: true } {
  const digits = typed.replace(/\D/g, "");
  if (digits === "") return { draft: "", value: null };
  const number = Number(digits);
  if (keepOver && number > max) {
    return { draft: digits, value: null, over: true };
  }
  return { draft: digits, value: clampQuantity(number, max) };
}

/**
 * Whether a press of a button that changes the value by `delta` does
 * anything. The minus button at 0 and the plus button at the maximum are
 * aria-disabled, not disabled, so keyboard focus is never dropped on them.
 */
export function canMove(current: number, delta: number, max: number): boolean {
  return delta < 0 ? current > MIN_QUANTITY : current < max;
}
