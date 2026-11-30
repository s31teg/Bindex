/**
 * What global setup tells the specs. Global setup runs in the Playwright runner
 * process and sets these variables; the worker processes it starts inherit
 * them. Read through `e2eEnv()` so a missing value gives one clear sentence.
 */

export const OWNER_USERNAME = "e2e-owner";
export const PUBLIC_BASE_URL = "https://bindex.example.com";

type Name =
  | "E2E_APP_URL"
  | "E2E_APP_DIR"
  | "E2E_MEDIA_DIR"
  | "E2E_OWNER_PASSWORD"
  | "E2E_SETUP_CODE"
  | "E2E_PRINTER_CONTROL"
  | "E2E_PRINTER_PORT";

export function e2eEnv(name: Name): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set: the end-to-end suite must be started with "npm run e2e" so global setup can run.`,
    );
  }
  return value;
}
