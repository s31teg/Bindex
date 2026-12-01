import type { Page } from "@playwright/test";
import { cell, createBox, tag } from "./support/data";
import type { DocumentCut } from "./support/document-hold";
import { visitHeld } from "./support/held-visit";
import { leave, trackRequests } from "./support/quiet-page";
import { type App, expect, test } from "./support/test";

/**
 * Flow 87: a page that redirects after it has begun to stream. These pages
 * answer with a first part and a stream, call `redirect()` when they learn
 * where the visitor must go, and the browser ends at the target with nothing
 * reported. Unlike `notFound()` (flow 88; see "A page that has begun to stream
 * does not throw" in docs/architecture.md), a redirect needs no special care
 * in Bindex, and the protection is not Bindex's: React can raise error #419
 * for the boundary the redirect marked as failed, and only when the script
 * that marks it (`$RX("B:n","NEXT_REDIRECT;...")`) reaches the browser before
 * the row that carries the redirect (`n:E{"digest":"NEXT_REDIRECT;..."}`, the
 * "E row"),
 * and Next's router (handleUnhandledRedirect in
 * next/dist/client/components/app-router.js) has a listener on the window for
 * "error" and "unhandledrejection" that recognises the redirect, stops the
 * error (preventDefault) and navigates. A not-found error has no such listener.
 *
 * This spec pins that. Four pages, one of each kind, are opened with their
 * document held back in that order: the first stage has the $RX script (and
 * the meta tag) and has run, the E row is held (support/document-hold.ts holds
 * it for as long as the spec says, on any machine). A Next that loses the
 * listener reports the error here every time, as an uncaught page error,
 * instead of now and then on a busy runner.
 *
 *  - a compartment's own address, which a printed label of a compartment
 *    opens: it redirects to its box with the cell chosen, inside the app's shell;
 *  - /I/<compartment> in upper case: a chain of two redirects, the first
 *    document held;
 *  - a session cookie that is well formed and not a live session, on a box:
 *    the layout and the page both redirect, so two boundaries are marked as
 *    failed in one document, and the sign-in page then loads and clears the
 *    cookie by a server action (which is why the hold passes Origin and
 *    Referer on as the app's own);
 *  - /login with a live session, which goes on to Inventory.
 *
 * The cut is just before the script that carries the E row, and that script is
 * sent last (the hold's `last`). Of the cuts the two measurements of these
 * pages tried (a dozen, about 3 000 held visits) this one raised the error
 * most reliably, but without `last` the order was not always reachable: a
 * server writes the pieces of a page in the order it finishes them, which
 * varies with the load, and in some visits it wrote the E row before the $RX
 * script, so no cut could hold the row back after it. The window saw the error
 * in 20 of 25 held visits of the compartment's own address, 23 of 24 of /login,
 * 24 of 24 of the stale cookie and 11 of 12 of the chain. With the E row sent
 * last the window saw the error in each of 120 visits (30 of each page), so
 * the spec asserts it: an `error` event that names error #419, whose digest is
 * the redirect's, and that was prevented. The other assertions do not depend
 * on the event: the stages really were cut in that order (asserted on their
 * text), the browser ends at the right address, shows what that address shows,
 * and nothing was reported (app.check, which fails on a console error or an
 * uncaught page error).
 *
 * What a visit starts from is pinned too, so that no visit is judged on
 * something else. The page before it is left (support/quiet-page.ts: about:blank,
 * and every request it made has finished or failed) before the cookies are
 * touched, because an answer to one of its prefetches carries the session
 * cookie (src/proxy.ts re-issues it on every request it lets through) and would
 * put the live session back over the stale one. The test then reads the
 * browser's cookies, and the hold reports the cookie the request for the held
 * document carried: both must be the session the test means to visit with.
 *
 * A visit is made up to ATTEMPTS times. A visit whose document did not come
 * out cut in that order (no $RX script in the first stage, or no E row to hold
 * back) is left and made again before anything is asserted about where it
 * ended, and is not judged: it is not in the order the spec is about, so it
 * says nothing about the router's handler. The retry is not there for the cookie
 * checks above, which are assertions and fail the test. Each test notes how
 * many visits it needed in its annotations ("visits"), so a run that needed a
 * second one can be seen and counted.
 */

/** The script that carries the E row, up to the cut: the start of the script, then the row. */
const E_SCRIPT_UP_TO_ROW =
  '<script>self\\.__next_f\\.push\\(\\[1,"(?:(?!</script>)[\\s\\S])*?[0-9a-f]+:E\\{';

/**
 * Where the stream is cut: just before the script that carries the E row, which
 * goes last (the $RX script and the meta tag come before it). A document that
 * has no E row, which a page that is not streamed is, is cut at its end and
 * is not in the order (see `inDangerousOrder`).
 */
const BEFORE_E_ROW: DocumentCut = {
  pattern: `(?:${E_SCRIPT_UP_TO_ROW}|$)`,
  at: "start",
};
const E_ROW_LAST = { last: `${E_SCRIPT_UP_TO_ROW}[\\s\\S]*?</script>` };

/** The script that marks a boundary as failed by a redirect, and the E row (`\\"` is how a row sits in a script). */
const MARKED_FAILED = /\$RX\("B:\d+","NEXT_REDIRECT;/g;
const E_ROW = /[0-9a-f]+:E\{/;
const E_ROW_OF_REDIRECT = /[0-9a-f]+:E\{\\"digest\\":\\"NEXT_REDIRECT;/;

type Seen = { message: string; digest: string; prevented: boolean };

/**
 * Notes every `error` event the window gets, in every document the page loads
 * (the held one is left for the next soon after the error), and whether
 * someone stopped it with `preventDefault()`. This changes nothing in the app.
 */
async function watchWindowErrors(page: Page): Promise<Seen[]> {
  const seen: Seen[] = [];
  await page.exposeFunction(
    "__bindexSeenError",
    (message: string, digest: string, prevented: boolean) => {
      seen.push({ message, digest, prevented });
    },
  );
  await page.addInitScript(() => {
    window.addEventListener(
      "error",
      (event) => {
        const digest = (event.error as { digest?: unknown } | null)?.digest;
        // After the other listeners have run: one of them may stop the event.
        setTimeout(() => {
          (
            window as unknown as {
              __bindexSeenError: (m: string, d: string, p: boolean) => void;
            }
          ).__bindexSeenError(
            String(event.message),
            typeof digest === "string" ? digest : "",
            event.defaultPrevented,
          );
        }, 0);
      },
      true,
    );
  });
  return seen;
}

/** The session cookie's name (src/lib/auth-paths.ts) and a value that has the shape of a token and is no session. */
const SESSION_COOKIE = "bindex_session";
const STALE_SESSION = "A".repeat(43);

type Arranged = {
  id: string;
  boxCode: string;
  cellCode: string;
  cellName: string;
};

type Redirecting = {
  name: string;
  /** Where the browser starts. */
  path: (a: Arranged) => string;
  /** How many boundaries the document marks as failed. */
  boundaries: number;
  /** Where it must end (path and query). */
  end: (a: Arranged) => string;
  /** What the landing page shows. */
  shows: (page: Page, a: Arranged) => Promise<void>;
  /** Which session the visit is made with: the live one, or the stale cookie `beforeVisit` puts in its place. */
  session: "live" | "stale";
  /** Changes the browser's cookies, after the data is made and the earlier page is left. */
  beforeVisit?: (page: Page) => Promise<void>;
  /** What the landing page does by itself after it loads, which the spec waits for. */
  afterLanding?: (page: Page) => Promise<void>;
};

async function boxWithCellChosen(page: Page, a: Arranged): Promise<void> {
  await expect(
    page.getByRole("heading", { name: `Redirects box ${a.id}`, level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: `Compartment ${a.cellName}` }),
  ).toBeVisible();
}

const REDIRECTING: Redirecting[] = [
  {
    name: "a compartment's own address: its box, with the cell chosen",
    path: (a) => `/places/${a.cellCode}`,
    boundaries: 1,
    session: "live",
    end: (a) => `/places/${a.boxCode}?cell=${a.cellCode}`,
    shows: boxWithCellChosen,
  },
  {
    name: "a label link in upper case to a compartment: the chain of two redirects",
    path: (a) => `/I/${a.cellCode.toUpperCase()}`,
    boundaries: 1,
    session: "live",
    end: (a) => `/places/${a.boxCode}?cell=${a.cellCode}`,
    shows: boxWithCellChosen,
  },
  {
    name: "a session cookie that is not a live session: layout and page both redirect to sign-in",
    path: (a) => `/places/${a.boxCode}`,
    boundaries: 2,
    session: "stale",
    end: (a) => `/login?next=${encodeURIComponent(`/places/${a.boxCode}`)}`,
    beforeVisit: async (page) => {
      const context = page.context();
      await context.clearCookies();
      await context.addCookies([
        {
          name: SESSION_COOKIE,
          value: STALE_SESSION,
          domain: "127.0.0.1",
          path: "/",
          httpOnly: true,
          sameSite: "Lax",
        },
      ]);
    },
    shows: async (page) => {
      await expect(
        page.getByRole("heading", { name: "Sign in", level: 1 }),
      ).toBeVisible();
    },
    // The sign-in page asks the server to clear the stale cookie as soon as it is up (a server action).
    afterLanding: async (page) => {
      await expect
        .poll(async () =>
          (await page.context().cookies()).some(
            (c) => c.name === SESSION_COOKIE,
          ),
        )
        .toBe(false);
    },
  },
  {
    name: "the sign-in page with a live session: on to Inventory",
    path: () => "/login",
    boundaries: 1,
    session: "live",
    end: () => "/inventory",
    shows: async (page) => {
      await expect(
        page.getByRole("heading", { name: "Inventory", level: 1 }),
      ).toBeVisible();
    },
  },
];

async function arrange(app: App): Promise<Arranged> {
  const id = tag();
  const box = await createBox(app.api, {
    name: `Redirects box ${id}`,
    rows: 2,
    cols: 2,
  });
  const a1 = cell(box, "A1");
  return {
    id,
    boxCode: box.box.code as string,
    cellCode: a1.code as string,
    cellName: a1.name,
  };
}

/**
 * Whether the document was cut in the order that raises the error: two
 * stages, the first with the script that marks each boundary as failed and no
 * E row, the second with the E row of the redirect.
 */
function inDangerousOrder(stages: readonly string[], boundaries: number) {
  const [first, rest] = stages;
  return (
    stages.length === 2 &&
    first !== undefined &&
    rest !== undefined &&
    first.match(MARKED_FAILED)?.length === boundaries &&
    !E_ROW.test(first) &&
    E_ROW_OF_REDIRECT.test(rest)
  );
}

/**
 * How many times a page is opened to get its document in that order: a visit
 * whose document did not come out cut in that order is left and made again.
 */
const ATTEMPTS = 5;

/** The value of the session cookie in a Cookie request header. */
function sessionOfHeader(header: string | undefined): string | undefined {
  for (const pair of (header ?? "").split(";")) {
    const [name, ...value] = pair.trim().split("=");
    if (name === SESSION_COOKIE) return value.join("=");
  }
  return undefined;
}

/** The value of the session cookie in the browser's cookies now. */
async function sessionInBrowser(page: Page): Promise<string | undefined> {
  return (await page.context().cookies()).find((c) => c.name === SESSION_COOKIE)
    ?.value;
}

test.describe("a page that redirects after it has begun to stream", () => {
  for (const redirecting of REDIRECTING) {
    test(`${redirecting.name}: held in the order that raises error #419, nothing reported`, async ({
      app,
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      const seen = await watchWindowErrors(page);
      const requests = trackRequests(page);
      await app.signIn("/inventory");
      const liveSession = await sessionInBrowser(page);
      expect(liveSession, "signed in").toMatch(/^[A-Za-z0-9_-]{43}$/);
      const a = await arrange(app);
      const meant =
        redirecting.session === "stale" ? STALE_SESSION : liveSession;

      let visits = 0;
      let reached = false;
      for (let attempt = 1; attempt <= ATTEMPTS && !reached; attempt += 1) {
        visits += 1;
        const seenBefore = seen.length;

        // 0. The state the visit starts from: nothing of an earlier page can still answer
        // (its answers carry the session cookie), then the cookies, which are read back.
        await leave(page, requests);
        await redirecting.beforeVisit?.(page);
        expect(
          await sessionInBrowser(page),
          `the browser holds the ${redirecting.session} session before the visit`,
        ).toBe(meant);

        await visitHeld(
          app,
          page,
          redirecting.path(a),
          [BEFORE_E_ROW],
          async (stream) => {
            reached = inDangerousOrder(stream.stages, redirecting.boundaries);
            if (!reached) {
              // Not streamed as a redirect, or not in the order: not judged, made again.
              await page.goto("about:blank");
              return;
            }

            // 1. Nothing was reported while the page held the first part: an error that React
            // raises for the failed boundary and nobody stops is an uncaught page error, and it
            // is reported here.
            await app.check();

            // 2. It ends at the right address and shows what that address shows.
            await expect
              .poll(() => {
                const url = new URL(page.url());
                return `${url.pathname}${url.search}`;
              })
              .toBe(redirecting.end(a));
            await redirecting.shows(page, a);
            await redirecting.afterLanding?.(page);

            // 3. The window saw the error, it was a redirect's, and it was stopped.
            const reports = seen
              .slice(seenBefore)
              .filter((s) => s.message.includes("#419"));
            expect(
              reports.length,
              "the window saw error #419 raised for the redirect",
            ).toBeGreaterThan(0);
            for (const report of reports) {
              expect(report.digest).toMatch(/^NEXT_REDIRECT;/);
              expect(report.prevented, "the router stopped the error").toBe(
                true,
              );
            }

            // 4. Nothing was reported on the way, or by the page it ended on. The page is left
            // before the proxy goes: the page asks its own address for more (it prefetches the
            // links it shows), and a refused connection would be an error of the spec.
            await app.check();
            await page.goto("about:blank");
          },
          {
            ...E_ROW_LAST,
            // The request for the document carried the session the visit means to make it with.
            beforeRelease: (stream) => {
              expect(
                sessionOfHeader(stream.heldRequestHeaders?.cookie),
                `the request for the held document carried the ${redirecting.session} session`,
              ).toBe(meant);
            },
          },
        );
      }
      testInfo.annotations.push({ type: "visits", description: `${visits}` });

      // The first stage held the script that marks the boundary(ies) as failed, and the E row was held back.
      expect(
        reached,
        `the document was cut in the order that raises error #419 in one of ${ATTEMPTS} visits`,
      ).toBe(true);
    });
  }
});
