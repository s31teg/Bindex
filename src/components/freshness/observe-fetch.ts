/**
 * Next's own marker on the answer to a server action call that the server did
 * not recognise (NEXT_ACTION_NOT_FOUND_HEADER in
 * next/dist/client/components/app-router-headers). The router reads it to
 * throw UnrecognizedActionError. It is pinned here, in a module the browser
 * may load, and observe-fetch.test.ts fails if Next's constant ever differs.
 */
export const ACTION_NOT_FOUND_HEADER = "x-nextjs-action-not-found";

export type FetchHandlers = {
  /** A response carried the header: the server does not know this page's action ids. */
  onActionNotFound: () => void;
  /** A request to this origin failed at the network level (no response at all). */
  onFailed: () => void;
};

/** What observeFetch needs of `window`: its fetch and the address of the page. */
export type FetchTarget = {
  fetch: typeof fetch;
  location: { href: string };
};

function sameOrigin(input: Parameters<typeof fetch>[0], base: string): boolean {
  try {
    const raw =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    return new URL(raw, base).origin === new URL(base).origin;
  } catch {
    return false;
  }
}

function aborted(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

/**
 * Watches `target.fetch` without changing what it does. The call returns what
 * the original returns (the same promise), a body is never read, and nothing
 * thrown by a handler reaches the caller.
 *
 * - A response with the not-found header set to "1" calls onActionNotFound.
 * - A same-origin request that rejects calls onFailed. A rejection is what a
 *   network failure looks like, and also what a redirect to another origin
 *   looks like (a sign-in page in front of the app). A request the caller
 *   aborted is not a failure.
 *
 * Why fetch is observed and not each call site: every server action call goes
 * through the one fetch, and the call sites each have their own catch.
 *
 * Returns a function that undoes the wrap. When something else has wrapped
 * fetch since, it leaves that alone and makes its own wrapper pass straight
 * through.
 */
export function observeFetch(
  target: FetchTarget,
  handlers: FetchHandlers,
): () => void {
  const original = target.fetch;
  let active = true;

  const safely = (handler: () => void) => {
    try {
      handler();
    } catch {
      // A handler must never break a request.
    }
  };

  const wrapped = function observedFetch(
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
  ): Promise<Response> {
    const result = original.call(target, input, init);
    if (!active) return result;
    const same = sameOrigin(input, target.location.href);
    Promise.resolve(result).then(
      (response) => {
        if (active && response?.headers?.get(ACTION_NOT_FOUND_HEADER) === "1") {
          safely(handlers.onActionNotFound);
        }
      },
      (error) => {
        if (active && same && !aborted(error)) safely(handlers.onFailed);
      },
    );
    return result;
  } as typeof fetch;

  target.fetch = wrapped;

  return () => {
    active = false;
    if (target.fetch === wrapped) target.fetch = original;
  };
}
