"use client";

import {
  backDistance,
  createPressGuard,
  isPointerClick,
  panelOfItem,
  runBefore,
  withoutPanel,
} from "@/lib/navigation/back";

/** How long after a press that went back a pointer's click anywhere is swallowed (the page it lands on is drawn under the finger). */
export const SWALLOW_MS = 500;

type EntryLike = { url: string | null; key?: string };

type NavigationLike = {
  currentEntry: { index: number } | null;
  entries(): EntryLike[];
  /** The Navigation API's traversal to one exact entry; absent in an engine that has only `history`. */
  traverseTo?(key: string): {
    committed: Promise<unknown>;
    finished: Promise<unknown>;
  };
  addEventListener(
    type: "currententrychange",
    listener: () => void,
    options?: { once?: boolean },
  ): void;
};

type ClickLike = {
  preventDefault(): void;
  stopPropagation(): void;
  detail?: number;
  pointerType?: string;
};

/** What the press reads from the browser; tests give it a fake. */
export type BackEnvironment = {
  now(): number;
  navigation(): NavigationLike | undefined;
  origin(): string;
  /** `history.go(delta)`: the way back where an entry cannot be named by its key. */
  go(delta: number): void;
  /** Runs `listener` for every click before the page sees it (capture phase). */
  onClickCapture(listener: (event: ClickLike) => void): void;
  /**
   * Runs `listener` once, in a task of its own, after the next `popstate` has been dispatched
   * (so after Next's own listener, which restores the page the traversal reached). Returns
   * the cancel: it takes the waiting listener away, for a traversal that will never end in one.
   */
  afterPopstate(listener: () => void): () => void;
};

const guard = createPressGuard();
let swallowUntil = 0;
let installed = false;

function browser(): BackEnvironment {
  return {
    now: () => performance.now(),
    navigation: () =>
      (window as unknown as { navigation?: NavigationLike }).navigation,
    origin: () => window.location.origin,
    go: (delta) => window.history.go(delta),
    onClickCapture: (listener) =>
      window.addEventListener("click", listener, true),
    afterPopstate: (listener) => {
      const run = () => setTimeout(listener, 0);
      window.addEventListener("popstate", run, { once: true });
      return () => window.removeEventListener("popstate", run);
    },
  };
}

/** The state of one document's guard, for tests. */
export function resetBackPressForTests(): void {
  guard.landed();
  swallowUntil = 0;
  installed = false;
}

/** Starts, once per document, the swallow of a pointer's clicks while `swallowUntil` is ahead. */
function ensureSwallow(env: BackEnvironment): void {
  if (installed) return;
  installed = true;
  env.onClickCapture((click) => {
    // A key's click (Enter, Space, a form's Enter, a reader's Enter) is never eaten: only a finger's or a mouse's.
    if (env.now() < swallowUntil && isPointerClick(click)) {
      click.preventDefault();
      click.stopPropagation();
    }
  });
}

/**
 * Whether the tab's own history holds the page `href` names, so that a Back,
 * or a form's Save, would go back to it instead of following a link. Reads
 * only: nothing moves.
 */
export function canGoBackTo(
  href: string,
  env: BackEnvironment = browser(),
): boolean {
  const navigation = env.navigation();
  if (!navigation?.currentEntry) return false;
  return (
    backDistance(
      navigation.entries(),
      navigation.currentEntry.index,
      href,
      env.origin(),
    ) > 0
  );
}

/**
 * Goes back to `href` when the tab's own history holds the page it names
 * (`backDistance`): to that exact entry, by its key (`navigation.traverseTo`),
 * so an entry the browser would skip with `history.go` (one added with no
 * gesture) can never make it land one page too far. (WebKit 2359 gives two
 * entries of one address, made by a second load of the same address, one key;
 * `traverseTo` then lands on the first, as `history.go` does: the same page.) Next restores the page as
 * it does for the browser's own back. Without a key, or when the traversal is
 * refused, it counts steps with `history.go`. Returns whether it went back; a
 * false is "nothing to go back to: follow the link (or replace)". Nothing else
 * is touched: no pushState, no replaceState, no router state.
 */
export function goBack(
  href: string,
  env: BackEnvironment = browser(),
  stepOver?: (address: URL) => boolean,
): boolean {
  const navigation = env.navigation();
  if (!navigation?.currentEntry) return false;
  const distance = backDistance(
    navigation.entries(),
    navigation.currentEntry.index,
    href,
    env.origin(),
    undefined,
    stepOver,
  );
  if (distance === 0) return false;
  ensureSwallow(env);
  // Only a press that went back swallows clicks: the restored page is drawn under the finger.
  swallowUntil = env.now() + SWALLOW_MS;
  travel(env, navigation, distance);
  return true;
}

/**
 * Goes `distance` entries back, to that exact entry by its key when the
 * browser has `traverseTo`, else by `history.go`. `landed` runs once the entry
 * has been reached and Next has been told (after the `popstate`), so a
 * navigation started in it comes after Next's own restoring of that page: the
 * traversal's `finished` promise settles before the `popstate`, and a
 * navigation started there is overwritten by the restore (measured). A
 * traversal that is superseded (a tap that navigated meanwhile) never reaches
 * a `popstate` of its own, so its waiting listener is taken away: it must not
 * run for the next, unrelated `popstate`. Without a `landed` nothing waits for
 * the `popstate`, and no listener is left. (The page Next shows is the copy it
 * kept; refreshing it here, to catch a change made on another device, was
 * tried and measured: in WebKit a browser's back, or a link followed, within
 * the refresh's reach was overtaken by it.)
 */
function travel(
  env: BackEnvironment,
  navigation: NavigationLike,
  distance: number,
  landed?: () => void,
): void {
  const entries = navigation.entries();
  const index = navigation.currentEntry?.index ?? 0;
  navigation.addEventListener("currententrychange", () => guard.landed(), {
    once: true,
  });
  const cancel = landed ? env.afterPopstate(landed) : () => {};
  const key = entries[index - distance]?.key;
  if (key && typeof navigation.traverseTo === "function") {
    try {
      const travelled = navigation.traverseTo(key);
      // The entry went away between the read and the call (InvalidStateError): count steps instead,
      // which ends in a popstate too. Any other refusal (a newer navigation superseded this one:
      // AbortError) is left alone, and its listener is taken away.
      travelled.committed.catch((error: unknown) => {
        if ((error as { name?: string } | null)?.name === "InvalidStateError") {
          env.go(-distance);
        } else {
          cancel();
        }
      });
      travelled.finished.catch((error: unknown) => {
        if ((error as { name?: string } | null)?.name !== "InvalidStateError") {
          cancel();
        }
      });
      return;
    } catch {
      // fall through to history.go
    }
  }
  env.go(-distance);
}

/**
 * After a Delete: the item's page no longer exists, so the visitor leaves it
 * the way Back does, to `href` (the page's own Back target, the one value its
 * header uses) and never leaves it behind. Where Back would go back, this goes
 * back to that entry; where it would follow its link, it `replace`s the page
 * with that link's target. With `panel` set (the page was opened from the
 * Inventory list's panel of this very item: `href` is that panel's address),
 * the target is the list as it stands with the panel closed, the entries that
 * showed the deleted item's panel are walked over, and when only those are
 * behind the page the visitor goes back to the first of them and replaces it
 * with the list, so no entry shows a panel for an item that is gone.
 * `replace` is the router's (a navigation of Next's own that adds no entry).
 */
export function leaveDeleted(
  href: string,
  options: {
    /** The deleted item, when `href` is the Inventory list with its panel open. */
    panel?: { code: string | null; id: string };
    replace: (href: string) => void;
  },
  env: BackEnvironment = browser(),
): void {
  const target = options.panel ? withoutPanel(href) : href;
  const item = options.panel;
  const stepOver = item
    ? (address: URL) => panelOfItem(address, item)
    : undefined;
  if (goBack(target, env, stepOver)) return;
  const navigation = env.navigation();
  const run =
    item && navigation?.currentEntry
      ? runBefore(
          navigation.entries(),
          navigation.currentEntry.index,
          env.origin(),
          (address) => panelOfItem(address, item),
        )
      : 0;
  if (!navigation || run === 0) {
    options.replace(target);
    return;
  }
  ensureSwallow(env);
  swallowUntil = env.now() + SWALLOW_MS;
  travel(env, navigation, run, () => options.replace(target));
}

/**
 * The press handler of a Back: `next/link` calls it for an unmodified primary
 * click on a hydrated link to this origin (modified clicks and the middle
 * button are the browser's: a new tab for the link's address). In this order:
 * a second press within a second is ignored; without the Navigation API the
 * link navigates; when the previous entries of this tab are the page the link
 * names the navigation is cancelled and the browser goes back instead
 * (`goBack`), after which a pointer's clicks are swallowed for half a second (a
 * double tap must not open a row of the list Back returned to; a press that
 * merely follows its link swallows nothing).
 */
export function onBackNavigate(
  href: string,
  env: BackEnvironment = browser(),
): (event: { preventDefault(): void }) => void {
  return (event) => {
    ensureSwallow(env);
    if (guard.press(env.now()) === "ignore") {
      event.preventDefault();
      return;
    }
    if (goBack(href, env)) event.preventDefault();
  };
}
