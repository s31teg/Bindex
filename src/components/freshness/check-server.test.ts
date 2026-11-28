import { afterEach, describe, expect, it, vi } from "vitest";
import { checkServer } from "./check-server";

function fetchReturning(response: unknown) {
  return vi.fn(async () => response) as unknown as typeof fetch & {
    mock: { calls: [string, RequestInit][] };
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("checkServer", () => {
  afterEach(() => vi.useRealTimers());

  it("says unknown when the answer never comes, even if fetch ignores the abort", async () => {
    vi.useFakeTimers();
    const never = vi.fn(() => new Promise(() => {})) as unknown as typeof fetch;
    const result = checkServer(never, "a", 10_000);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toBe("unknown");
  });

  it("aborts the request when the time is up", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const slow = vi.fn((_url: unknown, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise(() => {});
    }) as unknown as typeof fetch;
    const result = checkServer(slow, "a", 5_000);
    await vi.advanceTimersByTimeAsync(5_000);
    await result;
    expect(signal?.aborted).toBe(true);
  });

  it("says unknown when the body never arrives", async () => {
    vi.useFakeTimers();
    const stalled = vi.fn(async () => ({
      type: "basic",
      status: 200,
      json: () => new Promise(() => {}),
    })) as unknown as typeof fetch;
    const result = checkServer(stalled, "a", 10_000);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toBe("unknown");
  });

  it("asks /api/health once, without a cache and without following a redirect", async () => {
    const fetchFn = fetchReturning(json({ build: "a" }));
    await checkServer(fetchFn, "a");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0]).toEqual([
      "/api/health",
      {
        cache: "no-store",
        redirect: "manual",
        signal: expect.any(AbortSignal),
      },
    ]);
  });

  it("says signed-out for an opaque redirect and for a 3xx", async () => {
    expect(
      await checkServer(
        fetchReturning({ type: "opaqueredirect", status: 0 }),
        "a",
      ),
    ).toBe("signed-out");
    expect(
      await checkServer(fetchReturning({ type: "basic", status: 302 }), "a"),
    ).toBe("signed-out");
    // Even when this page has no id.
    expect(
      await checkServer(
        fetchReturning({ type: "opaqueredirect", status: 0 }),
        null,
      ),
    ).toBe("signed-out");
  });

  it("says updated when the build differs, current when it is the same", async () => {
    expect(
      await checkServer(fetchReturning(json({ build: "new" })), "old"),
    ).toBe("updated");
    expect(
      await checkServer(fetchReturning(json({ build: "same" })), "same"),
    ).toBe("current");
  });

  it("reads the build of an unhealthy answer too", async () => {
    expect(
      await checkServer(
        fetchReturning(json({ status: "degraded", build: "new" }, 503)),
        "old",
      ),
    ).toBe("updated");
  });

  it("says unknown when an id is missing on either side", async () => {
    expect(await checkServer(fetchReturning(json({ build: null })), "a")).toBe(
      "unknown",
    );
    expect(await checkServer(fetchReturning(json({ build: "" })), "a")).toBe(
      "unknown",
    );
    expect(await checkServer(fetchReturning(json({})), "a")).toBe("unknown");
    expect(await checkServer(fetchReturning(json({ build: "a" })), null)).toBe(
      "unknown",
    );
    expect(await checkServer(fetchReturning(json({ build: "a" })), "")).toBe(
      "unknown",
    );
    expect(await checkServer(fetchReturning(json({ build: 7 })), "7")).toBe(
      "unknown",
    );
  });

  it("says unknown for an error, a body that is not JSON, and JSON that is not an object", async () => {
    const failing = vi.fn(async () => {
      throw new TypeError("Load failed");
    }) as unknown as typeof fetch;
    expect(await checkServer(failing, "a")).toBe("unknown");
    expect(
      await checkServer(
        fetchReturning(new Response("<html>Sign in</html>")),
        "a",
      ),
    ).toBe("unknown");
    expect(await checkServer(fetchReturning(json(null)), "a")).toBe("unknown");
    expect(await checkServer(fetchReturning(json("text")), "a")).toBe(
      "unknown",
    );
  });
});
