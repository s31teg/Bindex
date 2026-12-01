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
 *
 * The proxy sends Origin and Referer as the app's own. The browser sends the
 * proxy's address in them, and the proxy sets Host to the app's, and Next
 * refuses a server action whose Origin is not its Host (a 500). A held page
 * that lands on a page which calls a server action when it loads, such as the
 * sign-in page, which clears a stale session that way, would fail for a reason
 * that has nothing to do with the page. The path and query of Referer are kept.
 */

export type DocumentCut = { pattern: string; at: "start" | "end" };

export type DocumentArming = {
  /**
   * A piece of the document (the first match of this pattern, when there is
   * one) that goes last, just before `</body>`, wherever the server wrote it.
   * A server writes the pieces of a streamed page in the order it finishes
   * them, which varies with the load, and a spec that needs one piece to
   * arrive after another would otherwise get that only when the server
   * happened to write it so. The cuts are found in the document as moved.
   */
  last?: string;
};

export type DocumentHold = {
  /** The proxy's address: visit `${hold.url}/some/path`. */
  readonly url: string;
  /** Holds the next document request whose path matches `path`. */
  arm(path: RegExp, cuts: DocumentCut[], options?: DocumentArming): void;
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
  /** The held document's stages as text (latin1), in the order they are sent: stage 0 goes out at once. */
  readonly stages: readonly string[];
  /**
   * The headers the browser sent with the request for the held document, as
   * the proxy received them (null before one was held). A spec that depends on
   * what the request carried, the session cookie for one, asks here and does
   * not trust what the browser's cookie jar said earlier.
   */
  readonly heldRequestHeaders: Readonly<http.IncomingHttpHeaders> | null;
  close(): Promise<void>;
};

export async function startDocumentHold(target: string): Promise<DocumentHold> {
  const upstream = new URL(target);
  let armed: {
    path: RegExp;
    cuts: DocumentCut[];
    options: DocumentArming;
  } | null = null;
  let announceHeld: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    announceHeld = resolve;
  });
  const waiting: (() => void)[] = [];
  const stagesText: string[] = [];
  let heldRequestHeaders: http.IncomingHttpHeaders | null = null;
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
    // Said as the app's own, so the app sees what it sees without the proxy (see the top of the file).
    if (headers.origin !== undefined) headers.origin = upstream.origin;
    if (typeof headers.referer === "string") {
      try {
        const referer = new URL(headers.referer);
        headers.referer = `${upstream.origin}${referer.pathname}${referer.search}`;
      } catch {
        // Not an address: pass it on as it is.
      }
    }
    const isDocument =
      request.method === "GET" &&
      !headers.rsc &&
      (headers.accept ?? "").includes("text/html");
    const arming =
      isDocument && armed?.path.test(request.url ?? "") ? armed : null;
    if (arming) {
      armed = null;
      heldRequestHeaders = { ...request.headers };
    }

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
          // latin1 keeps one character per byte, so a position in the text is a position in the bytes.
          let text = Buffer.concat(chunks).toString("latin1");
          const piece = arming.options.last
            ? new RegExp(arming.options.last).exec(text)
            : null;
          if (piece) {
            const without =
              text.slice(0, piece.index) +
              text.slice(piece.index + piece[0].length);
            const end = without.lastIndexOf("</body>");
            const at = end < 0 ? without.length : end;
            text = without.slice(0, at) + piece[0] + without.slice(at);
          }
          const bytes = Buffer.from(text, "latin1");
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
          for (const stage of stages) stagesText.push(stage.toString("latin1"));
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
    stages: stagesText,
    get heldRequestHeaders() {
      return heldRequestHeaders;
    },
    arm(path, cuts, options = {}) {
      armed = { path, cuts, options };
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
