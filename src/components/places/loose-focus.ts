/**
 * Where keyboard focus goes after something on the Loose contents card
 * changed what the card shows (design-spec amendment 42, 9.3).
 *
 * A sheet gives focus back to the control that opened it, but that control is
 * often gone by then: the first photo or list moves the card from the foot of
 * the page to its top (a new card, so every control is new), "Type a list"
 * stops existing once a list does, the "Read the photo" that started a reading
 * becomes "Review the suggestion". Focus then falls to the page, and the owner
 * of a keyboard or a screen reader is left at the top of it.
 *
 * `followFocus` waits until the page's data has caught up and no sheet is
 * open, and only when focus really is lost (on nothing, on the page, on a
 * control that is gone or disabled) puts it on the next sensible control of the
 * card, scrolling a card that moved out of view. It looks the card up by the
 * place's id each time, so it survives the card being drawn again somewhere
 * else. It never moves focus that is somewhere sensible, and it gives up after
 * a few seconds. It is a plain module with its environment handed in, so it is
 * tested without a browser.
 */

/** The part of an element this uses. */
export type FocusNode = {
  querySelector(selector: string): FocusNode | null;
  querySelectorAll(selector: string): ArrayLike<FocusNode>;
  getAttribute(name: string): string | null;
  focus(options?: { preventScroll?: boolean }): void;
  scrollIntoView?(options: { block: "start" }): void;
  getBoundingClientRect?(): { top: number };
};

export type FocusEnv = {
  /** The card of a place, or null while it is not on the page. */
  root(placeId: string): FocusNode | null;
  /** A native dialog is open: focus is the sheet's. */
  dialogOpen(): boolean;
  /** Focus is on nothing useful: the page, a control that is gone, a disabled one. */
  focusLost(): boolean;
  viewportHeight(): number;
  /** Runs `fn` after `ms`; returns the function that cancels it. */
  later(fn: () => void, ms: number): () => void;
};

export type FocusStep = {
  placeId: string;
  /** The control to focus, found in the card; null when there is none yet. */
  target: (root: FocusNode) => FocusNode | null;
  /** True once the page shows what was done (the photo gone, the line gone, the suggestion here). Default: at once. */
  ready?: (root: FocusNode) => boolean;
  /** Bring a card that is out of view to the top first. */
  scroll?: boolean;
  /** Tried when `target` finds nothing by the end. */
  fallback?: (root: FocusNode) => FocusNode | null;
};

export const FOCUS_TICK_MS = 50;
export const FOCUS_GIVE_UP_MS = 3000;

/** The first of these selectors that finds an enabled control in the card. */
export function firstOf(
  ...selectors: string[]
): (root: FocusNode) => FocusNode | null {
  return (root) => {
    for (const selector of selectors) {
      const found = root.querySelector(selector);
      if (found) return found;
    }
    return null;
  };
}

/** The first enabled button of the card's button row: the next step of whatever state the card is in. */
export const FIRST_CONTROL = "[data-loose-controls] button:not([disabled])";
export const PHOTO_BUTTON = "[data-loose-photo]:not([disabled])";
export const EDIT_BUTTON = "[data-loose-edit]:not([disabled])";
export const REVIEW_BUTTON = "[data-loose-review]:not([disabled])";

let running: (() => void) | null = null;

/**
 * Puts focus on the step's target once the card shows the new state and focus
 * has been lost. Starting a step cancels the one before it. Returns the
 * function that cancels it.
 */
export function followFocus(
  step: FocusStep,
  env: FocusEnv = browserEnv(),
): () => void {
  running?.();
  let cancelTimer: (() => void) | null = null;
  let waited = 0;
  let stopped = false;

  const stop = () => {
    stopped = true;
    cancelTimer?.();
    cancelTimer = null;
    if (running === stop) running = null;
  };

  const place = (root: FocusNode, node: FocusNode) => {
    if (step.scroll) {
      const top = root.getBoundingClientRect?.().top ?? 0;
      if (top < 0 || top > env.viewportHeight() * 0.6) {
        root.scrollIntoView?.({ block: "start" });
      }
    }
    node.focus();
  };

  const tick = () => {
    if (stopped) return;
    const root = env.root(step.placeId);
    const last = waited >= FOCUS_GIVE_UP_MS;
    if (root && !env.dialogOpen() && env.focusLost()) {
      if (step.ready?.(root) ?? true) {
        const node = step.target(root);
        if (node) {
          place(root, node);
          stop();
          return;
        }
      }
      if (last) {
        const node = step.fallback?.(root) ?? null;
        if (node) place(root, node);
      }
    }
    if (last) {
      stop();
      return;
    }
    waited += FOCUS_TICK_MS;
    cancelTimer = env.later(tick, FOCUS_TICK_MS);
  };

  running = stop;
  cancelTimer = env.later(tick, FOCUS_TICK_MS);
  return stop;
}

/** The browser's own environment. */
export function browserEnv(): FocusEnv {
  return {
    root: (placeId) =>
      document.querySelector<HTMLElement>(
        `[data-loose-root="${CSS.escape(placeId)}"]`,
      ),
    dialogOpen: () => document.querySelector("dialog[open]") !== null,
    focusLost: () => {
      const active = document.activeElement as HTMLElement | null;
      if (!active || active === document.body) return true;
      if (!active.isConnected) return true;
      return (active as HTMLButtonElement).disabled === true;
    },
    viewportHeight: () => window.innerHeight,
    later: (fn, ms) => {
      const id = window.setTimeout(fn, ms);
      return () => window.clearTimeout(id);
    },
  };
}
