import { useSyncExternalStore } from "react";

/**
 * How a hydrated component writes a time that depends on the clock (a "3 h
 * ago"): the server stamps the instant it rendered at on the data it sends
 * (`renderedAt`, an ISO time), the component's first render computes from that
 * stamp, so the server and the browser write the same text, and once React has
 * hydrated it reads the browser's own clock instead. Never `new Date()` in the
 * render of a component that is rendered on the server and hydrated.
 */

const subscribe = (): (() => void) => () => {};

/** The browser's own clock: read only through the two hooks below, and only once hydrated. */
const browserClock = (): Date => new Date();

/**
 * False on the server and while React hydrates, true from the first render the
 * browser makes after that (a component first drawn in the browser, for
 * instance after a navigation, gets true at once). React takes the server's
 * answer while hydrating and then renders again with the browser's, so this is
 * not a mismatch.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/** The "now" to write a clock-dependent text with; split from the hook so a test can call it. */
export function nowFor(
  hydrated: boolean,
  renderedAt: string,
  browserNow: () => Date,
): Date {
  return hydrated ? browserNow() : new Date(renderedAt);
}

/** The server's render time until the browser has hydrated, then the browser's clock. */
export function useNow(renderedAt: string): Date {
  return nowFor(useHydrated(), renderedAt, browserClock);
}

/** The browser's clock once hydrated, `null` before; split from the hook so a test can call it. */
export function browserNowFor(
  hydrated: boolean,
  browserNow: () => Date,
): Date | null {
  return hydrated ? browserNow() : null;
}

/**
 * For a text the server wrote in its own time zone and that the browser may
 * write again in its own, but only once hydrated: `null` on the server and
 * while React hydrates (show what the server wrote), the browser's clock after.
 * With it `clock.ts` stays the one file that reads the browser's clock during
 * a render.
 */
export function useBrowserNow(): Date | null {
  return browserNowFor(useHydrated(), browserClock);
}
