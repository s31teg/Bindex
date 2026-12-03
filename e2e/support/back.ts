import type { Page } from "@playwright/test";
import { createItem, createPlace, tag } from "./data";
import { type Api, expect } from "./test";

/**
 * Helpers of the Back specs (flow 62): what the tab's history looks like, and
 * a list long enough to scroll.
 */

export type HistoryState = {
  /** `history.length`: the entries in this tab. */
  length: number;
  /** The Navigation API's index of the current entry (null where the browser has none). */
  index: number | null;
  /** The address of this entry, path, query and hash. */
  url: string;
};

export function historyOf(page: Page): Promise<HistoryState> {
  return page.evaluate(() => {
    const navigation = (
      window as unknown as {
        navigation?: { currentEntry: { index: number } | null };
      }
    ).navigation;
    return {
      length: history.length,
      index: navigation?.currentEntry?.index ?? null,
      url: location.pathname + location.search + location.hash,
    };
  });
}

/** The visible Back link of a phone page: the only link named "Back" or "Back to …" that is shown. */
export function phoneBack(page: Page) {
  return page
    .locator("a[data-back]")
    .filter({ visible: true })
    .filter({ has: page.locator("svg") });
}

/** `count` parts whose names carry `id`, so `/inventory?q=<id>` lists them and nothing else. */
export async function manyParts(
  api: Api,
  count: number,
): Promise<{ id: string; names: string[]; codes: string[] }> {
  const id = tag();
  const room = await createPlace(api, { kind: "room", name: `Room ${id}` });
  const names: string[] = [];
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const name = `Wing nut ${id} ${String(i + 1).padStart(3, "0")}`;
    const made = await createItem(api, {
      name,
      spec: "M4",
      placement: { locationId: room.id, quantity: 20 },
    });
    names.push(name);
    codes.push(made.code);
  }
  return { id, names, codes };
}

/**
 * The visible Back once it can be pressed as the app means it: its address is
 * `href`, the page has replaced its loading page, and React has hydrated the
 * link. The loading page has a Back of its own, and for some pages it is the
 * very same one (an item's Back to the list, a room's Back to Places), so the
 * address alone can be satisfied by the loading page, which is then replaced
 * under the press. A press before hydration is a plain link: a full page
 * load, which is right but is not what these specs measure.
 */
export async function hydratedBack(page: Page, href: string | RegExp) {
  const source = href instanceof RegExp ? href.source : href;
  const isRegExp = href instanceof RegExp;
  await page.waitForFunction(
    ({ source, isRegExp }) => {
      const link = [
        ...document.querySelectorAll<HTMLAnchorElement>("a[data-back]"),
      ].find((a) => a.getClientRects().length > 0 && a.querySelector("svg"));
      if (!link) return false;
      if (document.querySelector("main [data-skeleton]")) return false;
      const address = link.getAttribute("href") ?? "";
      const same = isRegExp
        ? new RegExp(source).test(address)
        : address === source;
      return (
        same && Object.keys(link).some((key) => key.startsWith("__reactProps"))
      );
    },
    { source, isRegExp },
  );
  return phoneBack(page);
}

/** Scrolls the window to `y` and waits until it stays there (the list may still be streaming in). */
export async function scrollWindowTo(page: Page, y: number) {
  await page.waitForFunction((target) => {
    window.scrollTo(0, target);
    return Math.round(window.scrollY) === target;
  }, y);
}

/**
 * The detail panel's "Close details" once the panel has its details and React
 * has hydrated the link: the placeholder the panel shows while it streams in
 * has a Close of its own, which is a plain link until then.
 */
export async function hydratedClose(page: Page, href: string) {
  await page.waitForFunction((address) => {
    const link = document.querySelector<HTMLAnchorElement>(
      'a[aria-label="Close details"]',
    );
    return (
      link !== null &&
      link.getAttribute("href") === address &&
      Object.keys(link).some((key) => key.startsWith("__reactProps"))
    );
  }, href);
  return page.getByRole("link", { name: "Close details" });
}

/** The addresses of every entry of this tab's history, oldest first, and which is current (the Navigation API). */
export function entriesOf(
  page: Page,
): Promise<{ urls: string[]; index: number }> {
  return page.evaluate(() => {
    const navigation = (
      window as unknown as {
        navigation: {
          entries(): { url: string | null }[];
          currentEntry: { index: number };
        };
      }
    ).navigation;
    return {
      urls: navigation.entries().map((entry) => {
        const url = new URL(entry.url ?? "about:blank", location.href);
        return url.pathname + url.search;
      }),
      index: navigation.currentEntry.index,
    };
  });
}

/**
 * Does `press` and waits for `effect`, pressing again while nothing came of
 * it. A press in the half second after a Back that went back is swallowed on
 * purpose (the page it returned to is drawn under the finger), and a script
 * is faster than a finger: it presses again, as a person would, instead of
 * waiting a fixed time. Safe to repeat: a second press of Back within a second
 * of one that went is ignored, and a press that already did its work changes
 * nothing the effect has not already seen.
 */
export async function pressUntil(
  _page: Page,
  press: () => Promise<unknown>,
  effect: () => Promise<unknown>,
): Promise<void> {
  await expect(async () => {
    await press();
    await effect();
  }).toPass({ timeout: 15_000, intervals: [100, 250, 500, 500, 1000] });
}

/**
 * Presses the visible Back (once it is the link `href` and hydrated) and
 * checks that it went back: the address is `lands`, no entry was added
 * (`history.length` is as it was) and the Navigation API's index is `steps`
 * lower. Waits for what the page shows, never for a time.
 */
export async function backAndCheck(
  page: Page,
  options: {
    href: string | RegExp;
    lands: string | RegExp;
    steps?: number;
  },
): Promise<HistoryState> {
  const before = await historyOf(page);
  const back = await hydratedBack(page, options.href);
  await pressUntil(
    page,
    () => back.click({ timeout: 2000 }),
    () => expect(page).toHaveURL(options.lands, { timeout: 1500 }),
  );
  const after = await historyOf(page);
  expect(after.length, "Back went back: no entry was added").toBe(
    before.length,
  );
  expect(after.index, "Back went back by the entries it steps over").toBe(
    (before.index as number) - (options.steps ?? 1),
  );
  return after;
}

/**
 * The browser's own back, after the app's: it lands on `lands` (the entry
 * before the one Back returned to), and nothing bounces forward to the page
 * Back came from.
 */
export async function browserBackTo(
  page: Page,
  lands: string | RegExp,
): Promise<HistoryState> {
  const before = await historyOf(page);
  await page.goBack();
  await expect(page).toHaveURL(lands);
  await expect(
    page.locator("main").filter({ visible: true }).first(),
  ).toBeVisible();
  const after = await historyOf(page);
  expect(after.index, "the browser's back went one entry back").toBe(
    (before.index as number) - 1,
  );
  expect(after.length, "nothing was added").toBe(before.length);
  await expect(page).toHaveURL(lands);
  return after;
}

/** The index (among the rows' links) of a row whose link is wholly in view without scrolling the page. */
export async function rowInView(page: Page): Promise<number> {
  const index = await page.locator('a[href^="/i/"]').evaluateAll((links) =>
    links.findIndex((link) => {
      const box = link.getBoundingClientRect();
      return box.top > 120 && box.bottom < 700 && box.height > 0;
    }),
  );
  expect(index, "a row in view").toBeGreaterThanOrEqual(0);
  return index;
}
