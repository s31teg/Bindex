import type { Page, Request } from "@playwright/test";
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
