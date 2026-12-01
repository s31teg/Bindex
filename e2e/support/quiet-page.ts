import type { Page, Request, Route } from "@playwright/test";
import { expect } from "@playwright/test";

/**
 * Leaves a page so that nothing it started can still answer.
 *
 * A page that has loaded keeps asking its own address for more (the router
 * prefetches the links it shows), and a response that arrives later changes
 * the browser's state: src/proxy.ts re-issues the session cookie on every
 * request it lets through, so a prefetch answer that comes after a spec has
 * swapped the session cookie puts the old value back. A spec that changes
 * cookies after a page with links has loaded calls `leave` first.
 *
 * `trackRequests` is installed before the first visit; `leave` goes to
 * about:blank (which cancels what the page had under way) and waits, for the
 * page's own events and not for a time, until every request the page made has
 * finished or failed. A request that has finished or failed can set no cookie
 * any more, so after this nothing of the earlier page can reach the cookie jar.
 *
 * A spec that must change the cookie while the page it loaded stays open (the
 * page is what the spec then acts on, so it cannot be left) calls
 * `changeCookiesWhileQuiet` instead.
 */
export type RequestTracker = { pending(): number };

export function trackRequests(page: Page): RequestTracker {
  const pending = new Set<Request>();
  page.on("request", (request) => pending.add(request));
  const done = (request: Request) => pending.delete(request);
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  return { pending: () => pending.size };
}

export async function leave(page: Page, tracker: RequestTracker) {
  await page.goto("about:blank");
  await expect
    .poll(() => tracker.pending(), {
      message: "requests of the page just left are still under way",
    })
    .toBe(0);
}

/**
 * Runs `change` (a spec's change to the browser's cookies) on a page that stays
 * open, with no request of that page under way and none able to start.
 *
 * What goes wrong is a request that leaves with the old cookie and is answered
 * after the change: the answer carries the old session cookie and puts it back.
 * So from the moment this is called, every request the page starts is held
 * before it is sent (it leaves, with the browser's cookies of that moment, only
 * after `change` has finished), the requests that were already under way are
 * waited for, `change` runs, and the held requests are let go. They then carry
 * the new cookie and so can only re-issue the new one. It waits for the page's
 * own events and not for a time, and ends when every request of the page has
 * finished or failed again, so what the spec reads next is the settled cookie.
 *
 * `leave` is the other way and is used where the spec does not need the page
 * afterwards.
 */
export async function changeCookiesWhileQuiet(
  page: Page,
  tracker: RequestTracker,
  change: () => Promise<void>,
) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = 0;
  const hold = async (route: Route) => {
    held += 1;
    await gate;
    await route.continue();
  };
  await page.route("**/*", hold);
  try {
    // The held requests are in the tracker too: they are not under way.
    await expect
      .poll(() => tracker.pending() - held, {
        message: "requests of the page are still under way",
      })
      .toBe(0);
    await change();
  } finally {
    release();
  }
  await expect
    .poll(() => tracker.pending(), {
      message: "requests held during the change have not finished",
    })
    .toBe(0);
  await page.unroute("**/*", hold);
}
