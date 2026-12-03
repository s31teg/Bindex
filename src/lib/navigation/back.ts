/*
 * Back goes back, or follows its link. These are the pure rules: which entry
 * of the tab's history is the page a Back names, and how a double press is
 * held off. The browser's side (reading the Navigation API, calling
 * `history.go`) is in src/components/back/back-press.ts.
 */

/** Pages a finished form leaves behind: Back may step over them. */
export const LEFT_BEHIND: readonly RegExp[] = [
  /^\/add$/,
  /^\/add\/[^/]+$/,
  /^\/inventory\/new$/,
  /^\/i\/[^/]+\/edit$/,
];

/**
 * Parameters that make another page out of the same path: for the Inventory
 * list, the item whose panel is open. Both absent, or equal, is the same page.
 * Any other parameter is not compared: the page may have rewritten its own
 * address since the link was drawn (a box's chosen compartment, a search).
 */
export const IDENTITY_PARAMS: Readonly<Record<string, readonly string[]>> = {
  "/inventory": ["item"],
};

type Entry = { url: string | null };

function parse(address: string | null | undefined, origin: string): URL | null {
  if (!address) return null;
  try {
    return new URL(address, origin);
  } catch {
    return null;
  }
}

/**
 * How many entries back the page `target` names is: 1 = the previous entry,
 * 0 = Back is a link. Walks back from `currentIndex - 1`, at most `maxSteps`
 * entries. For each entry:
 *  - its pathname is the target's: that many steps when every
 *    IDENTITY_PARAMS parameter of that path agrees (missing = ""), else 0;
 *  - its pathname is one of LEFT_BEHIND: keep walking;
 *  - its pathname is the current entry's, and the current pathname is not the
 *    target's: keep walking (an earlier state of this page: "Load more", a
 *    mode chip);
 *  - anything else: 0.
 * A null url, another origin, an address that does not parse (the entry's,
 * the current entry's or the target's), `currentIndex` below 1, or no match
 * within `maxSteps`: 0. Paths compare exactly, case included.
 *
 * `stepOver` names one more kind of entry to walk over, tested before the
 * rest: after a Delete the item's page is left for the list, and the
 * Inventory entries that showed this item's panel are walked over (see
 * `panelOfItem`), so the list lands as it was before the panel opened.
 */
export function backDistance(
  entries: readonly Entry[],
  currentIndex: number,
  target: string,
  origin: string,
  maxSteps = 6,
  stepOver?: (address: URL) => boolean,
): number {
  if (!Number.isInteger(currentIndex) || currentIndex < 1) return 0;
  const goal = parse(target, origin);
  const here = parse(entries[currentIndex]?.url, origin);
  if (!goal || !here || goal.origin !== origin || here.origin !== origin) {
    return 0;
  }
  const identity = IDENTITY_PARAMS[goal.pathname] ?? [];
  for (let step = 1; step <= maxSteps; step += 1) {
    const before = parse(entries[currentIndex - step]?.url, origin);
    if (!before || before.origin !== origin) return 0;
    if (stepOver?.(before)) continue;
    if (before.pathname === goal.pathname) {
      const same = identity.every(
        (name) =>
          (before.searchParams.get(name) ?? "") ===
          (goal.searchParams.get(name) ?? ""),
      );
      return same ? step : 0;
    }
    if (LEFT_BEHIND.some((pattern) => pattern.test(before.pathname))) continue;
    if (before.pathname === here.pathname) continue;
    return 0;
  }
  return 0;
}

/**
 * How many entries just before the current one are all `match`, nearest
 * first, at most `maxSteps`: 0 when the entry before is not one or its address
 * is not this origin's. The cold panel's way out of a Delete: the entries that
 * showed the deleted item's panel are all there is behind its page.
 */
export function runBefore(
  entries: readonly Entry[],
  currentIndex: number,
  origin: string,
  match: (address: URL) => boolean,
  maxSteps = 6,
): number {
  if (!Number.isInteger(currentIndex) || currentIndex < 1) return 0;
  let run = 0;
  for (let step = 1; step <= maxSteps; step += 1) {
    const before = parse(entries[currentIndex - step]?.url, origin);
    if (!before || before.origin !== origin || !match(before)) break;
    run = step;
  }
  return run;
}

/**
 * Whether an Inventory address shows the panel of one item: `item` is its
 * code or its id. Both a Back to the list and a Delete use it, so the panel of
 * a deleted item is never a page left behind.
 */
export function panelOfItem(
  address: URL,
  item: { code: string | null; id: string },
): boolean {
  if (address.pathname !== "/inventory") return false;
  const open = address.searchParams.get("item");
  return open !== null && (open === item.id || open === item.code);
}

/** The Inventory address without the open panel: the list as it stands. */
export function withoutPanel(href: string): string {
  const url = new URL(href, "http://bindex.invalid");
  url.searchParams.delete("item");
  const query = url.searchParams.toString();
  return `${url.pathname}${query ? `?${query}` : ""}`;
}

/** How long after a press another press is ignored, unless the page landed sooner. */
export const PRESS_HOLD_MS = 1000;

/**
 * A second press on Back while the first is still going is ignored: it is a
 * double tap, and the page it would land on is already being drawn.
 * `press(now)` says whether this press goes; after a "go" every press is
 * ignored for PRESS_HOLD_MS, or until `landed()` says the first one arrived.
 */
export function createPressGuard() {
  let until = 0;
  return {
    press(now: number): "go" | "ignore" {
      if (now < until) return "ignore";
      until = now + PRESS_HOLD_MS;
      return "go";
    },
    landed(): void {
      until = 0;
    },
  };
}

/**
 * Whether a click came from a pointer (a finger, a mouse, a pen) and not from
 * a key. The half second after a Back that went back swallows only these: the
 * restored page is drawn under a finger. An Enter or Space on a focused
 * control, the click a browser makes on a form's submit button when Enter is
 * pressed in a field, a hand-held reader that types a code and Enter, and a
 * script's `click()` have a `detail` of 0 and an empty `pointerType`; a
 * pointer's click has `pointerType` "mouse", "touch" or "pen" and a `detail`
 * of 1 or more (measured in Chrome 158 and WebKit 2359, touch and mouse).
 * Either sign is enough, so an engine that fills only one is still caught.
 */
export function isPointerClick(event: {
  detail?: number;
  pointerType?: string;
}): boolean {
  if (typeof event.detail === "number" && event.detail > 0) return true;
  return (
    event.pointerType === "mouse" ||
    event.pointerType === "touch" ||
    event.pointerType === "pen"
  );
}

/**
 * Whether this browser lacks the Navigation API, so Back is only ever its
 * link and the app says so quietly (More, Account). Takes `window.navigation`
 * as it is, so it is tested without a window.
 */
export function navigationMissing(navigation: unknown): boolean {
  return navigation === undefined || navigation === null;
}

/**
 * The quiet line More and Account show where the browser cannot say where the
 * visitor came from. Not an alert, with no button.
 */
export const NO_NAVIGATION_WORDS =
  "This browser cannot tell Bindex where you came from, so Back opens the page above instead. On an iPhone, iOS 26.2 or later fixes this.";
