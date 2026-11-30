import type { Page } from "@playwright/test";

/**
 * Holds back parts of a server response the page is streaming, so that a spec
 * can stand in the window a slow machine or connection opens: the page has
 * some of what the server sent and not the rest, for as long as the spec says
 * and not for as long as the machine takes. Nothing depends on speed.
 *
 * Next streams a server action's answer, and the page a link opens, as rows:
 * a row is complete in itself and may arrive at any moment after the rows
 * before it. The page's own `fetch` is wrapped (before any script of the page
 * runs) and the next matching response is given to the page in stages: the
 * bytes up to each cut, one stage per `release`. A cut is the start or the end
 * of the line that holds the first match of a pattern.
 *
 * What a spec sees is what an owner on a slow phone or a slow line could see
 * and wait for: the page is there, and a piece of it is still on its way.
 */

export type Cut = { pattern: string; at: "start" | "end" };

export type Hold = {
  /** What to hold: the answer of the next server action, or of the next page navigation (an RSC request). */
  request: "action" | "navigation";
  /** Only a request whose address matches this pattern is held (a prefetch of another link is not). */
  url?: string;
  /** Where the response is cut; the first stage is let through at once. */
  cuts: Cut[];
};

type HoldState = {
  armed: Hold | null;
  /** Stages not yet released, oldest first. */
  waiting: (() => void)[];
  /** How many responses were held so far. */
  started: number;
};

declare global {
  interface Window {
    __flightHold?: HoldState;
  }
}

/** Wraps the page's fetch. Call it before the first `visit`: it runs in every document the page loads. */
export async function installFlightHold(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state: HoldState = { armed: null, waiting: [], started: 0 };
    window.__flightHold = state;
    const real = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const res = await real(input, init);
      const armed = state.armed;
      if (!armed || !res.body) return res;
      const request = input instanceof Request ? input : null;
      const headers = new Headers(init?.headers ?? request?.headers);
      const isAction = headers.has("next-action");
      const isNavigation =
        !isAction &&
        headers.get("rsc") === "1" &&
        !headers.has("next-router-prefetch");
      if (armed.request === "action" ? !isAction : !isNavigation) return res;
      const address = request?.url ?? String(input);
      if (armed.url && !new RegExp(armed.url).test(address)) return res;
      state.armed = null;
      state.started += 1;

      const bytes = new Uint8Array(await res.arrayBuffer());
      let text = "";
      for (const byte of bytes) text += String.fromCharCode(byte);
      const positions = armed.cuts
        .map((cut) => {
          const hit = new RegExp(cut.pattern).exec(text);
          if (!hit) return null;
          const lineStart = text.lastIndexOf("\n", hit.index) + 1;
          if (cut.at === "start") return lineStart;
          const lineEnd = text.indexOf("\n", hit.index + hit[0].length);
          return lineEnd < 0 ? text.length : lineEnd + 1;
        })
        .filter((at): at is number => at !== null)
        .sort((a, b) => a - b);
      const edges = [0, ...positions, bytes.length];
      const stages: Uint8Array[] = [];
      for (let i = 0; i + 1 < edges.length; i += 1) {
        stages.push(bytes.slice(edges[i], edges[i + 1]));
      }
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const [first, ...rest] = stages;
          if (first) controller.enqueue(first);
          rest.forEach((stage, index) => {
            state.waiting.push(() => {
              controller.enqueue(stage);
              if (index === rest.length - 1) controller.close();
            });
          });
          if (rest.length === 0) controller.close();
        },
      });
      return new Response(stream, { status: res.status, headers: res.headers });
    };
  });
}

/** Holds back the response of the next request that matches. */
export async function holdNext(page: Page, hold: Hold): Promise<void> {
  await page.evaluate((next) => {
    if (!window.__flightHold)
      throw new Error("installFlightHold was not called");
    window.__flightHold.armed = next;
  }, hold);
}

/** Waits until a response was cut and its first stage was given to the page. */
export async function waitUntilHeld(page: Page): Promise<void> {
  await page.waitForFunction(
    () => (window.__flightHold?.waiting.length ?? 0) > 0,
  );
}

/** Lets the next held stage through. Returns how many stages are still held. */
export async function releaseStage(page: Page): Promise<number> {
  return page.evaluate(() => {
    const state = window.__flightHold;
    state?.waiting.shift()?.();
    return state?.waiting.length ?? 0;
  });
}

/** Lets every held stage through (a spec ends with it, so nothing stays held). */
export async function releaseAll(page: Page): Promise<void> {
  await page
    .evaluate(() => {
      const state = window.__flightHold;
      while (state?.waiting.length) state.waiting.shift()?.();
    })
    .catch(() => {});
}
