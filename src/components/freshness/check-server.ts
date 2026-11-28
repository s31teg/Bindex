/** What one look at /api/health says about the page that asked. */
export type ServerCheck = "signed-out" | "updated" | "current" | "unknown";

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

/** A check that has not answered by then says "unknown" and frees the next one. */
export const CHECK_TIMEOUT_MS = 10_000;

/**
 * One GET of /api/health, never cached and never followed when it redirects.
 *
 * - An opaque redirect (or a 3xx) means something in front of Bindex answers
 *   instead of it, most likely a sign-in page: "signed-out". /api/health is
 *   public and Bindex itself never redirects it.
 * - A build id that differs from this page's: "updated". The same: "current".
 * - Everything else, including an error, a reply that is not the expected
 *   JSON, a missing id on either side, and no answer within `timeoutMs`
 *   (a stalled tunnel holds the connection open): "unknown".
 *
 * The time limit matters because the caller runs one check at a time: a check
 * that never ended would stop every later one.
 *
 * `fetchFn` should be the browser's own fetch, not the observed one, so a
 * failed check does not start another check.
 */
export async function checkServer(
  fetchFn: typeof fetch,
  myBuild: string | null,
  timeoutMs: number = CHECK_TIMEOUT_MS,
): Promise<ServerCheck> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<ServerCheck>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve("unknown");
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      look(fetchFn, myBuild, controller.signal),
      limit,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function look(
  fetchFn: typeof fetch,
  myBuild: string | null,
  signal: AbortSignal,
): Promise<ServerCheck> {
  try {
    const response = await fetchFn("/api/health", {
      cache: "no-store",
      redirect: "manual",
      signal,
    });
    if (
      response.type === "opaqueredirect" ||
      (response.status >= 300 && response.status < 400)
    ) {
      return "signed-out";
    }
    const body: unknown = await response.json();
    const theirs =
      typeof body === "object" && body !== null
        ? (body as { build?: unknown }).build
        : undefined;
    if (!nonEmpty(theirs) || !nonEmpty(myBuild)) return "unknown";
    return theirs === myBuild ? "current" : "updated";
  } catch {
    return "unknown";
  }
}
