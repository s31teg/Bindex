import type { Page } from "@playwright/test";
import {
  type DocumentArming,
  type DocumentCut,
  type DocumentHold,
  startDocumentHold,
} from "./document-hold";
import { e2eEnv } from "./env";
import type { App } from "./test";

/**
 * Opens a page with its document held back (support/document-hold.ts); flows
 * 87 (a redirect) and 88 (a thing that is not there) both do it.
 */

export const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

export type HeldVisitOptions = DocumentArming & {
  /**
   * Runs once the first stage is out and the page has settled, just before the
   * rest is sent: the hold knows then what the request for the document
   * carried (`heldRequestHeaders`).
   */
  beforeRelease?: (stream: DocumentHold) => Promise<void> | void;
};

/**
 * Opens `path` with the document cut at `cuts`, lets the page work with the
 * first part, sends the rest, and runs `then` while the proxy is still up (a
 * page asks its own address for more after it loads, and a refused connection
 * would be an error of the spec, not of the page). `then` gets the hold, for
 * the text of the stages it sent.
 *
 * `path` is the address as the browser asks for it, with its query: the hold
 * arms on exactly that.
 */
export async function visitHeld(
  app: App,
  page: Page,
  path: string,
  cuts: DocumentCut[],
  then: (stream: DocumentHold) => Promise<void>,
  options: HeldVisitOptions = {},
): Promise<void> {
  const stream = await startDocumentHold(e2eEnv("E2E_APP_URL"));
  try {
    const { beforeRelease, ...arming } = options;
    stream.arm(new RegExp(`^${escapeRegExp(path)}$`), cuts, arming);
    await page.goto(`${stream.url}${path}`, { waitUntil: "commit" });
    await stream.waitUntilHeld();
    await stream.settle(page);
    await beforeRelease?.(stream);
    stream.releaseAll();
    await page.waitForLoadState("load");
    await app.hydrated();
    await then(stream);
  } finally {
    await stream.close();
  }
}
