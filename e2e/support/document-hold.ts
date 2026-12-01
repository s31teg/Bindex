import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";
import { freePort } from "./app-server";

/**
 * Holds back parts of a page's HTML while it streams in, so that a spec can
 * stand in the window a slow machine or connection opens: the browser has the
 * first part of the document and has run its scripts on it, and the rest is
 * still on its way, for as long as the spec says and not for as long as the
 * machine takes. Nothing depends on speed.
 *
 * flight-hold.ts does this for the answer of a server action and for the page
 * a link opens (both are fetches of the page's own). The document the browser
 * asks for itself is not a fetch, so this one sits in front of the app as a
 * small proxy on 127.0.0.1: the spec visits its pages at the proxy's address,
 * the proxy answers every request by passing it straight through, except the
 * one armed document, which it reads whole, cuts, and gives to the browser in
 * stages. The browser sees what it would see from a slow server.
 *
 * A cut is the start or the end of the first match of a pattern in the HTML as
 * the server wrote it. The first stage goes out at once; `release` sends the
 * next one, `releaseAll` the rest.
 */

export type DocumentCut = { pattern: string; at: "start" | "end" };

export type DocumentHold = {
  /** The proxy's address: visit `${hold.url}/some/path`. */
  readonly url: string;
  /** Holds the next document request whose path matches `path`. */
  arm(path: RegExp, cuts: DocumentCut[]): void;
  /** Resolves when a document was cut and its first stage has been sent. */
  waitUntilHeld(): Promise<void>;
  /**
   * Lets the page do what it can with what it has: resolves when no request
   * has been in flight for `quietMs` and then `idleMs` more have passed (the
   * time its scripts need to run on what they have, 6 times longer under
   * E2E_CPU_THROTTLE).
   */
  settle(page: Page): Promise<void>;
  /** Sends the next held stage; returns how many are still held. */
  release(): number;
  /** Sends every held stage. */
  releaseAll(): void;
  close(): Promise<void>;
};

export async function startDocumentHold(target: string): Promise<DocumentHold> {
  const upstream = new URL(target);
  let armed: { path: RegExp; cuts: DocumentCut[] } | null = null;
  let announceHeld: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    announceHeld = resolve;
  });
  const waiting: (() => void)[] = [];
  const open = new Set<http.ServerResponse>();
  let inFlight = 0;
  let lastActivity = Date.now();

  const server = http.createServer((request, response) => {
    const headers: http.IncomingHttpHeaders = {
      ...request.headers,
      host: upstream.host,
    };
    // The cut positions are found in the text as written, so it is not compressed.
    delete headers["accept-encoding"];
    const isDocument =
      request.method === "GET" &&
      !headers.rsc &&
      (headers.accept ?? "").includes("text/html");
    const arming =
      isDocument && armed?.path.test(request.url ?? "") ? armed : null;
    if (arming) armed = null;

    inFlight += 1;
    let counted = true;
    const done = () => {
      if (!counted) return;
      counted = false;
      inFlight -= 1;
      lastActivity = Date.now();
    };
    response.on("close", done);

    const forward = http.request(
      {
        host: upstream.hostname,
        port: upstream.port,
        method: request.method,
        path: request.url,
        headers,
      },
      (answer) => {
        const status = answer.statusCode ?? 502;
        if (!arming) {
          response.writeHead(status, answer.headers);
          answer.pipe(response);
          return;
        }
        const chunks: Buffer[] = [];
        answer.on("data", (chunk: Buffer) => chunks.push(chunk));
        answer.on("end", () => {
          // A held document is not "in flight": it waits for the spec.
          done();
          const bytes = Buffer.concat(chunks);
          // latin1 keeps one character per byte, so a position in the text is a position in the bytes.
          const text = bytes.toString("latin1");
          const positions = arming.cuts
            .map((cut) => {
              const hit = new RegExp(cut.pattern).exec(text);
              if (!hit) {
                throw new Error(`document-hold: no match for ${cut.pattern}`);
              }
              return cut.at === "start" ? hit.index : hit.index + hit[0].length;
            })
            .sort((a, b) => a - b);
          const edges = [0, ...positions, bytes.length];
          const stages: Buffer[] = [];
          for (let i = 0; i + 1 < edges.length; i += 1) {
            stages.push(bytes.subarray(edges[i], edges[i + 1]));
          }
          const outgoing = { ...answer.headers };
          delete outgoing["content-length"];
          response.writeHead(status, outgoing);
          open.add(response);
          response.on("close", () => open.delete(response));
          const [first, ...rest] = stages;
          if (first) response.write(first);
          let unsent = rest.length;
          for (const stage of rest) {
            waiting.push(() => {
              unsent -= 1;
              if (response.destroyed) return;
              response.write(stage);
              if (unsent === 0) response.end();
            });
          }
          if (rest.length === 0) response.end();
          announceHeld();
        });
      },
    );
    forward.on("error", () => {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
    request.pipe(forward);
  });

  const port = await freePort();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const address = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${address.port}`,
    arm(path, cuts) {
      armed = { path, cuts };
    },
    waitUntilHeld: () => held,
    async settle(page) {
      const quietMs = 1000;
      while (inFlight > 0 || Date.now() - lastActivity < quietMs) {
        await page.waitForTimeout(100);
      }
      const throttle = Number(process.env.E2E_CPU_THROTTLE ?? 0);
      await page.waitForTimeout(3000 + 500 * throttle);
    },
    release() {
      waiting.shift()?.();
      return waiting.length;
    },
    releaseAll() {
      while (waiting.length) waiting.shift()?.();
    },
    close() {
      return new Promise<void>((resolve) => {
        while (waiting.length) waiting.shift()?.();
        for (const response of open) response.destroy();
        server.closeAllConnections();
        server.close(() => resolve());
      });
    },
  };
}
