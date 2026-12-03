import {
  test as base,
  type Cookie,
  expect,
  type Page,
  type Response,
} from "@playwright/test";
import { WEBKIT_CUT_OFF } from "../../test/helpers/webkit-noise";
import { e2eEnv, OWNER_USERNAME } from "./env";

/**
 * The `test` every spec imports. It adds:
 *
 * - `baseURL`: the app global setup started (its port is only known then);
 * - `app`: a helper that visits pages, signs in, and fails the test on a
 *   console error, an uncaught page error or a sideways overflow of the
 *   document. Every page visit in a spec goes through `app.visit`.
 */

export { expect };

export type VisitOptions = {
  /** The status the page is expected to answer with (default: any below 400). */
  status?: number;
};

export type App = {
  page: Page;
  /** Opens a path on the app, waits for it to load, then runs `check`. */
  visit(path: string, options?: VisitOptions): Promise<Response | null>;
  /** Waits until React has hydrated the current document, so a click is not lost. */
  hydrated(): Promise<void>;
  /** Fails when the page logged a console error or threw, or overflows sideways. */
  check(): Promise<void>;
  /** Signs the owner in through the sign-in form (the first call), then reuses the session. */
  signIn(next?: string): Promise<void>;
  /** Console errors that are expected from now on (for example a deliberate 401). */
  allowConsoleError(pattern: RegExp): void;
  /** Same-origin JSON request with the signed-in session, for arranging data. */
  api: Api;
};

export type Api = {
  get<T = unknown>(path: string): Promise<T>;
  post<T = unknown>(path: string, body?: unknown): Promise<T>;
  patch<T = unknown>(path: string, body?: unknown): Promise<T>;
  delete<T = unknown>(path: string): Promise<T>;
};

let cachedSession: Cookie[] | undefined;

/**
 * Forgets the session `app.signIn` reuses. A spec that turns sign-in on again
 * ends every other session, this one's included in effect for the specs after
 * it, so it calls this and the next `signIn` signs in with the password.
 */
export function forgetSession(): void {
  cachedSession = undefined;
}

/**
 * A background prefetch that was under way when the session ended. When the
 * owner signs out, the router fetches the links on the page again; one that
 * leaves a moment after the cookie is gone is redirected to the sign-in page,
 * and Next answers that redirected prefetch (/login?...&_rsc=...) with 404.
 * The browser logs the 404; nothing is shown and nothing is wrong, and whether
 * it happens depends on timing (it does on a slow machine). Anything else that
 * fails to load is still an error.
 */
function isPrefetchSentToSignIn(text: string, address: string): boolean {
  if (!/Failed to load resource/.test(text) || !/\b404\b/.test(text)) {
    return false;
  }
  try {
    const url = new URL(address);
    return url.pathname === "/login" && url.searchParams.has("_rsc");
  } catch {
    return false;
  }
}

const WEBKIT_CUT_OFF_MS = 5_000;

function createApp(
  page: Page,
  baseURL: string,
  browserName: string,
  forgiven: (text: string) => void,
): App {
  const problems: string[] = [];
  const allowed: RegExp[] = [];
  let lastNavigation = Number.NEGATIVE_INFINITY;
  const cutOffByNavigation = (text: string) => {
    const cut =
      browserName === "webkit" &&
      WEBKIT_CUT_OFF.test(text) &&
      Date.now() - lastNavigation < WEBKIT_CUT_OFF_MS;
    if (cut) forgiven(text);
    return cut;
  };

  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) lastNavigation = Date.now();
  });
  page.on("request", (request) => {
    if (request.isNavigationRequest()) lastNavigation = Date.now();
  });
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (allowed.some((pattern) => pattern.test(text))) return;
    if (isPrefetchSentToSignIn(text, message.location().url)) return;
    if (cutOffByNavigation(text)) return;
    problems.push(`console error on ${page.url()}: ${text}`);
  });
  page.on("pageerror", (error) => {
    if (cutOffByNavigation(error.message)) return;
    problems.push(`uncaught page error on ${page.url()}: ${error.message}`);
  });

  const app: App = {
    page,
    allowConsoleError(pattern) {
      allowed.push(pattern);
    },
    async check() {
      const overflow = await page
        .evaluate(() => {
          const root = document.documentElement;
          const body = document.body;
          const width = Math.max(root.scrollWidth, body ? body.scrollWidth : 0);
          return { width, viewport: root.clientWidth };
        })
        .catch(() => null);
      if (overflow && overflow.width > overflow.viewport + 1) {
        problems.push(
          `the document overflows sideways on ${page.url()}: ${overflow.width}px wide in a ${overflow.viewport}px viewport`,
        );
      }
      const found = problems.splice(0);
      if (found.length > 0) throw new Error(found.join("\n"));
    },
    async hydrated() {
      await page.waitForFunction(() =>
        Object.keys(document).some((key) => key.startsWith("__reactContainer")),
      );
    },
    async visit(path, options = {}) {
      const response = await page.goto(path, { waitUntil: "load" });
      await app.hydrated();
      if (response) {
        const status = response.status();
        if (options.status !== undefined) {
          expect(status, `status of ${path}`).toBe(options.status);
        } else {
          expect(status, `status of ${path}`).toBeLessThan(400);
        }
      }
      await app.check();
      return response;
    },
    async signIn(next = "/inventory") {
      if (cachedSession) {
        await page.context().addCookies(cachedSession);
        await app.visit(next);
        return;
      }
      await app.visit(`/login?next=${encodeURIComponent(next)}`);
      const password = e2eEnv("E2E_OWNER_PASSWORD");
      // While no account exists /login sends the visitor on to /setup.
      await page
        .getByRole("heading", { name: /^(Sign in|Set up Bindex)$/ })
        .waitFor();
      if (new URL(page.url()).pathname === "/setup") {
        // A spec run on its own, before the first-run spec has made the account.
        await page.getByLabel("Setup code").fill(e2eEnv("E2E_SETUP_CODE"));
        await page.getByLabel("Username").fill(OWNER_USERNAME);
        await page.getByLabel("Password", { exact: true }).fill(password);
        await page.getByLabel("Confirm password").fill(password);
        await page.getByRole("button", { name: "Create account" }).click();
        // Setup always ends on the Inventory: it sends the visitor to "/", which sends on to "/inventory". Visiting
        // before that has finished cut the visit off in WebKit ("Navigation to /inventory is interrupted by another
        // navigation to /inventory"), when a spec ran alone on a fresh database.
        await page.waitForURL((url) => url.pathname === "/inventory");
        await app.hydrated();
        cachedSession = await page.context().cookies();
        await app.visit(next);
        return;
      }
      await page.getByLabel("Username").fill(OWNER_USERNAME);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.waitForURL((url) => !url.pathname.startsWith("/login"));
      cachedSession = await page.context().cookies();
      await app.check();
    },
    api: {
      async get(path) {
        const response = await page.request.get(path);
        expect(response.ok(), `GET ${path}: ${response.status()}`).toBe(true);
        return response.json();
      },
      async post(path, body) {
        const response = await page.request.post(path, {
          data: body ?? {},
          headers: { origin: baseURL },
        });
        expect(
          response.ok(),
          `POST ${path}: ${response.status()} ${await response.text()}`,
        ).toBe(true);
        return response.json();
      },
      async patch(path, body) {
        const response = await page.request.patch(path, {
          data: body ?? {},
          headers: { origin: baseURL },
        });
        expect(
          response.ok(),
          `PATCH ${path}: ${response.status()} ${await response.text()}`,
        ).toBe(true);
        return response.json();
      },
      async delete(path) {
        const response = await page.request.delete(path, {
          headers: { origin: baseURL },
        });
        expect(
          response.ok(),
          `DELETE ${path}: ${response.status()} ${await response.text()}`,
        ).toBe(true);
        return response.json();
      },
    },
  };
  return app;
}

export const test = base.extend<{ app: App }>({
  baseURL: async ({ browser: _browser }, use) => {
    await use(e2eEnv("E2E_APP_URL"));
  },
  app: async ({ page, baseURL, browserName }, use, testInfo) => {
    // E2E_CPU_THROTTLE=6 runs the page as on a slow runner (Chrome's CPU throttling, 6 times slower).
    const throttle = Number(process.env.E2E_CPU_THROTTLE ?? 0);
    if (throttle > 1) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
    }
    const app = createApp(page, baseURL as string, browserName, (text) =>
      // Counted in the report: how often WebKit said it.
      testInfo.annotations.push({ type: "webkit-cut-off", description: text }),
    );
    await use(app);
    // A test that already failed reports its own reason.
    if (testInfo.status === "passed" || testInfo.status === undefined) {
      await app.check();
    }
  },
});
