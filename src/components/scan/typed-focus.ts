/**
 * Where focus goes when a Put away or Take out sheet that the typed-code form
 * opened closes (the lead's decision D3 of the Put away work).
 *
 * In Put away and Take out the typed field is cleared after every Find, so
 * its Find button is unavailable (natively disabled) by the time the sheet
 * closes, and the browser cannot give the button its focus back: it would fall
 * to the page body, which a keyboard or a screen reader user cannot use. The form is where
 * the next code is typed, so focus goes to its code field. A sheet that the
 * camera (or a reader, or a tap) opened leaves focus where the browser put it,
 * as every scan sheet does.
 */

/** What holds focus once the sheet has closed. */
export type FocusHolder =
  /** Nothing: the page body, or no element at all. */
  | "nothing"
  /** An element that cannot hold focus any more (a disabled button) or that has left the page. */
  | "unusable"
  /** Something a person can use. */
  | "something";

/** The few facts of an element that tell whether it is a usable holder of focus. */
export type FocusedElement = {
  isBody: boolean;
  disabled: boolean;
  isConnected: boolean;
};

/** Names what holds focus, from the facts of `document.activeElement` (null when there is none). */
export function focusHolder(active: FocusedElement | null): FocusHolder {
  if (!active || active.isBody) return "nothing";
  if (active.disabled || !active.isConnected) return "unusable";
  return "something";
}

/**
 * True when focus should be put in the typed form's code field: the sheet that
 * closed was opened by that form, and focus is not on anything usable.
 */
export function shouldFocusCodeField(facts: {
  openedByTypedForm: boolean;
  holder: FocusHolder;
}): boolean {
  return facts.openedByTypedForm && facts.holder !== "something";
}

/**
 * Whether the sheet now open (or just opened) was begun by the typed form.
 * `fromForm` is true while a typed Find is being answered; a sheet that comes
 * after another one (M32 chosen into M31) keeps the origin of the chain, and a
 * sheet opened with nothing open before it starts again from `fromForm`.
 */
export function openedByTypedForm(facts: {
  fromForm: boolean;
  sheetWasOpen: boolean;
  chainOrigin: boolean;
}): boolean {
  return facts.fromForm || (facts.sheetWasOpen && facts.chainOrigin);
}
