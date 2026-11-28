import { NEXT_ACTION_NOT_FOUND_HEADER } from "next/dist/client/components/app-router-headers";
import { describe, expect, it, vi } from "vitest";
import {
  ACTION_NOT_FOUND_HEADER,
  type FetchTarget,
  observeFetch,
} from "./observe-fetch";

const PAGE = "https://bindex.example.com/inventory";

// The header is pinned in this repository so the browser bundle need not load
// Next's internals; this is what keeps the two together (src/proxy.ts pins
// "next-action" the same way). An upgrade of Next that renames the header
// fails here, not silently in a person's browser.
describe("the pinned header", () => {
  it("is the one Next sends for an action the server does not know", () => {
    expect(ACTION_NOT_FOUND_HEADER).toBe(NEXT_ACTION_NOT_FOUND_HEADER);
  });
});

function setup(reply: () => Promise<Response>) {
  const original = vi.fn(reply) as unknown as typeof fetch;
  const target: FetchTarget = { fetch: original, location: { href: PAGE } };
  const handlers = { onActionNotFound: vi.fn(), onFailed: vi.fn() };
  const stop = observeFetch(target, handlers);
  return { original, target, handlers, stop };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("observeFetch", () => {
  it("returns exactly what the original returns, and the original gets the same arguments", async () => {
    const response = new Response("{}", { status: 200 });
    const { original, target } = setup(async () => response);
    const init = { method: "POST" };
    const promise = target.fetch("/x", init);
    expect(promise).toBe(
      (original as unknown as { mock: { results: { value: unknown }[] } }).mock
        .results[0]?.value,
    );
    expect(await promise).toBe(response);
    expect(original).toHaveBeenCalledWith("/x", init);
  });

  it("never reads a body", async () => {
    const response = new Response("body", {
      headers: { [ACTION_NOT_FOUND_HEADER]: "1" },
    });
    const { target } = setup(async () => response);
    await target.fetch("/x");
    await flush();
    expect(response.bodyUsed).toBe(false);
  });

  it("calls onActionNotFound for the header with the value 1, and for nothing else", async () => {
    const found = setup(
      async () =>
        new Response("", { headers: { [ACTION_NOT_FOUND_HEADER]: "1" } }),
    );
    await found.target.fetch("/inventory", { method: "POST" });
    await flush();
    expect(found.handlers.onActionNotFound).toHaveBeenCalledTimes(1);
    expect(found.handlers.onFailed).not.toHaveBeenCalled();

    for (const headers of [
      {} as Record<string, string>,
      { [ACTION_NOT_FOUND_HEADER]: "0" },
    ]) {
      const other = setup(async () => new Response("", { headers }));
      await other.target.fetch("/inventory");
      await flush();
      expect(other.handlers.onActionNotFound).not.toHaveBeenCalled();
    }
  });

  it("calls onFailed when a request to this origin rejects, and still rejects for the caller", async () => {
    const { target, handlers } = setup(() =>
      Promise.reject(new TypeError("Load failed")),
    );
    await expect(target.fetch("/inventory")).rejects.toThrow("Load failed");
    await expect(
      target.fetch(`${new URL(PAGE).origin}/api/x`),
    ).rejects.toThrow();
    await expect(
      target.fetch(new Request(`${new URL(PAGE).origin}/y`)),
    ).rejects.toThrow();
    await flush();
    expect(handlers.onFailed).toHaveBeenCalledTimes(3);
  });

  it("does not count a request to another origin, or one the caller aborted", async () => {
    const other = setup(() => Promise.reject(new TypeError("Failed to fetch")));
    await expect(
      other.target.fetch("https://other.example.com/x"),
    ).rejects.toThrow();
    await flush();
    expect(other.handlers.onFailed).not.toHaveBeenCalled();

    const aborted = setup(() =>
      Promise.reject(
        new DOMException("The operation was aborted.", "AbortError"),
      ),
    );
    await expect(aborted.target.fetch("/x")).rejects.toThrow();
    await flush();
    expect(aborted.handlers.onFailed).not.toHaveBeenCalled();
  });

  it("does not let a handler that throws break the request", async () => {
    const response = new Response("", {
      headers: { [ACTION_NOT_FOUND_HEADER]: "1" },
    });
    const original = vi.fn(async () => response) as unknown as typeof fetch;
    const target: FetchTarget = { fetch: original, location: { href: PAGE } };
    observeFetch(target, {
      onActionNotFound: () => {
        throw new Error("boom");
      },
      onFailed: () => {},
    });
    expect(await target.fetch("/x")).toBe(response);
    await flush();
  });

  it("undoes the wrap", async () => {
    const { original, target, handlers, stop } = setup(
      async () =>
        new Response("", { headers: { [ACTION_NOT_FOUND_HEADER]: "1" } }),
    );
    expect(target.fetch).not.toBe(original);
    stop();
    expect(target.fetch).toBe(original);
    await target.fetch("/x");
    await flush();
    expect(handlers.onActionNotFound).not.toHaveBeenCalled();
  });

  it("leaves a later wrap alone and passes straight through", async () => {
    const { original, target, handlers, stop } = setup(
      async () =>
        new Response("", { headers: { [ACTION_NOT_FOUND_HEADER]: "1" } }),
    );
    const mine = target.fetch;
    // Something else wraps fetch after us.
    const later = vi.fn(
      (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
        mine(input, init),
    ) as unknown as typeof fetch;
    target.fetch = later;
    stop();
    expect(target.fetch).toBe(later);
    // The later wrapper still reaches the original through ours.
    await target.fetch("/x");
    await flush();
    expect(original).toHaveBeenCalledTimes(1);
    expect(handlers.onActionNotFound).not.toHaveBeenCalled();
  });
});
