import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/**
 * The Back specs (flow 62) and the Take out sheet's phone flow (flow 63) in
 * WebKit, on a machine that has Playwright's WebKit build. Neither
 * `npm run e2e` nor CI uses this file: the suite GitHub runs is Chrome's,
 * unchanged.
 *
 *   npm run build
 *   PLAYWRIGHT_WEBKIT_PATH=<the installed WebKit's pw_run.sh> \
 *   E2E_DATABASE_URL=postgres://.../bindex_e2e \
 *   npx playwright test -c playwright.webkit.config.ts
 *
 * It runs 01-first-run first (it makes the account, as it does in the whole
 * suite), then every 62-back spec and the phone file of flow 63: the phone
 * ones at 390 x 844 with touch, the desktop ones at 1440 x 900. A project's
 * own testMatch replaces the global one, so each project names its files.
 * `isMobile` stays unset: the WebKit runner does not support it. The build is
 * started through its executable, because the project's Playwright may expect
 * a newer one than is installed.
 */
const executablePath = process.env.PLAYWRIGHT_WEBKIT_PATH;
if (!executablePath) {
  throw new Error(
    "Set PLAYWRIGHT_WEBKIT_PATH to the pw_run.sh of an installed Playwright WebKit build (see CONTRIBUTING.md).",
  );
}

const webkit = {
  browserName: "webkit" as const,
  channel: undefined,
  launchOptions: { executablePath },
};

export default defineConfig({
  ...base,
  testMatch: [
    "**/01-first-run.spec.ts",
    "**/62-back*.spec.ts",
    "**/63-take-out-sheet.spec.ts",
  ],
  reporter: [["list"]],
  projects: [
    {
      name: "webkit-phone",
      testIgnore: ["**/*desktop.spec.ts"],
      use: {
        ...webkit,
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        hasTouch: true,
      },
    },
    {
      name: "webkit-desktop",
      testMatch: ["**/62-back*desktop.spec.ts"],
      use: {
        ...webkit,
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
      },
    },
  ],
});
