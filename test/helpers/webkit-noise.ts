/**
 * The one message the WebKit run does not count as an error (and only there:
 * the suite GitHub runs is Chrome's, which says nothing of the kind).
 *
 * When a navigation cuts off a request that the page had in flight (the
 * health check, the prefetch of a link), WebKit reports the request as failed
 * with this sentence, once as a console error ("Fetch API cannot load
 * http://127.0.0.1:<port>/api/health due to access control checks.") and once
 * as an uncaught page error, whose message arrives without the words before
 * the address ("/127.0.0.1:<port>/api/health due to access control
 * checks."). The page catches the failure itself and nothing is wrong.
 *
 * It names this server (127.0.0.1 or localhost) and nothing else, so any other
 * page error still fails the test; e2e/support/test.ts forgives it only within
 * a few seconds of a navigation the test itself made.
 */
export const WEBKIT_CUT_OFF =
  /^(?:Fetch API cannot load https?:)?\/{1,2}(?:127\.0\.0\.1|localhost):\d+\/\S* due to access control checks\.?$/;
