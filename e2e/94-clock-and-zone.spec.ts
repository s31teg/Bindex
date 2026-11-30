import { clockAndZone } from "./support/clock-and-zone";

/**
 * Flow 94 on a phone (390 x 844): the screens that write a time or a date,
 * opened by a browser whose clock is ahead of the server's and by one in
 * another zone and locale. The desktop's twin is 94-clock-and-zone-desktop.spec.ts;
 * the screens, and what a failure means, are in e2e/support/clock-and-zone.ts.
 */
clockAndZone("phone");
