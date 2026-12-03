/*
 * The control that opened a sheet, for focus to return to when it closes.
 *
 * Safari does not focus a button that is pressed (Chrome does), so when a
 * sheet opens `document.activeElement` is the page's body, or the nearest
 * focusable container of the button (the `main` landmark, which takes
 * programmatic focus), and there is nothing to return to: in WebKit focus used
 * to be dropped there. The press is
 * remembered instead. Giving the pressed button focus at the press would draw
 * a focus ring in WebKit after a pointer press (its script focus matches
 * :focus-visible after the native dialog's own restore: measured), where there
 * was none; remembering it and focusing it only when the sheet closes draws
 * none, as in Chrome.
 */

/** A press this long ago or less may be what opened a sheet that opens now. */
export const PRESS_WINDOW_MS = 1000;

export type Pressed<E> = { element: E; at: number };

/**
 * The opener of a sheet that opens now: the focused element when it is a
 * control (a button, a link, a field), as in Chrome and when the keyboard
 * pressed it. When the focus is on something that is not a control (the body,
 * or the container the browser focused instead of the pressed button), the
 * control pressed within PRESS_WINDOW_MS, if it is still on the page, else
 * whatever is focused.
 */
export function pickOpener<E extends { isConnected: boolean }>(input: {
  active: E | null;
  isControl: (element: E) => boolean;
  pressed: Pressed<E> | null;
  now: number;
}): E | null {
  const { active, isControl, pressed, now } = input;
  if (active && isControl(active)) return active;
  if (
    pressed?.element.isConnected &&
    now - pressed.at >= 0 &&
    now - pressed.at <= PRESS_WINDOW_MS
  ) {
    return pressed.element;
  }
  return active;
}

/** What counts as a pressed control: a button, a link, or something that says it is one. */
export const PRESSABLE = 'button, a[href], [role="button"], summary';

/** What counts as a focused control: a pressable one, a field, or anything the keyboard can reach by Tab. */
const CONTROL = `${PRESSABLE}, input, select, textarea, [contenteditable], [tabindex]:not([tabindex="-1"])`;

let pressed: Pressed<Element> | null = null;

/** Remembers the control a click landed on (nothing when it was not on a control). */
export function notePress(target: EventTarget | null, now: number): void {
  const control = target instanceof Element ? target.closest(PRESSABLE) : null;
  pressed = control ? { element: control, at: now } : null;
}

let listening = false;

/** Starts remembering presses for the whole document, once. */
export function listenForPresses(): void {
  if (listening || typeof document === "undefined") return;
  listening = true;
  document.addEventListener(
    "click",
    (event) => notePress(event.target, performance.now()),
    true,
  );
}

/** The opener of a sheet that opens now. */
export function currentOpener(): HTMLElement | null {
  const active = document.activeElement as HTMLElement | null;
  const found = pickOpener<Element>({
    active,
    isControl: (element) => element.matches(CONTROL),
    pressed,
    now: performance.now(),
  });
  return found instanceof HTMLElement ? found : active;
}

/**
 * Lets go of the focus when it is on something that is not a control (the
 * `main` landmark Safari focuses instead of the pressed button), before a
 * sheet opens. The native dialog gives focus back, when it closes, to what was
 * focused when it opened; in WebKit that focus restore matches :focus-visible
 * and the next script focus (the opener's) inherits it, which drew a ring on
 * the opener after a pointer press. With nothing focused the restore is clean
 * (measured). A control keeps its focus (Chrome, the keyboard).
 */
export function releaseContainerFocus(): void {
  const active = document.activeElement;
  if (
    active instanceof HTMLElement &&
    active !== document.body &&
    active !== document.documentElement &&
    !active.matches(CONTROL)
  ) {
    active.blur();
  }
}
