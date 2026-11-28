import { describe, expect, it } from "vitest";
import { toErrorBody, UnavailableError } from "../errors";
import {
  FailureCounter,
  RateLimitedError,
  retryAfterHeaders,
} from "./rate-limit";

describe("FailureCounter", () => {
  const WINDOW = 15 * 60 * 1000;
  function setup(limit = 3) {
    let now = new Date("2030-01-01T00:00:00Z").getTime();
    const counter = new FailureCounter(limit, WINDOW, () => new Date(now));
    return {
      counter,
      advance: (ms: number) => {
        now += ms;
      },
    };
  }

  it("blocks at the limit and reports when to retry", () => {
    const { counter, advance } = setup(3);
    counter.record("k");
    advance(1000);
    counter.record("k");
    expect(counter.retryAfterMs("k")).toBe(0);
    advance(1000);
    counter.record("k");
    // Blocked until the oldest failure (3000 ms ago... 2000 ms) ages out.
    expect(counter.retryAfterMs("k")).toBe(WINDOW - 2000);
  });

  it("releases as failures age out of the window", () => {
    const { counter, advance } = setup(2);
    counter.record("k");
    counter.record("k");
    expect(counter.retryAfterMs("k")).toBeGreaterThan(0);
    advance(WINDOW - 1);
    expect(counter.retryAfterMs("k")).toBeGreaterThan(0);
    advance(1);
    expect(counter.retryAfterMs("k")).toBe(0);
    expect(counter.size).toBe(0);
  });

  it("keeps keys apart and resets one key", () => {
    const { counter } = setup(1);
    counter.record("a");
    expect(counter.retryAfterMs("a")).toBeGreaterThan(0);
    expect(counter.retryAfterMs("b")).toBe(0);
    counter.reset("a");
    expect(counter.retryAfterMs("a")).toBe(0);
  });

  it("RateLimitedError is a 429 carrying the wait", () => {
    const error = new RateLimitedError(42);
    expect(error.status).toBe(429);
    expect(error.details).toEqual({ retryAfterSeconds: 42 });
  });

  it("RateLimitedError has its own code, not the one an outage uses", () => {
    const limited = toErrorBody(new RateLimitedError(42)).error;
    expect(limited.code).toBe("rate_limited");
    expect(limited.details).toEqual({ retryAfterSeconds: 42 });
    expect(toErrorBody(new UnavailableError("printer down")).error.code).toBe(
      "unavailable",
    );
  });
});

describe("retryAfterHeaders", () => {
  it("gives Retry-After in whole seconds for a rate-limited error", () => {
    expect(retryAfterHeaders(new RateLimitedError(900))).toEqual({
      "Retry-After": "900",
    });
    expect(retryAfterHeaders(new RateLimitedError(0))).toEqual({
      "Retry-After": "1",
    });
  });

  it("gives nothing for any other error", () => {
    expect(retryAfterHeaders(new UnavailableError("x"))).toEqual({});
    expect(retryAfterHeaders(new Error("x"))).toEqual({});
    expect(retryAfterHeaders(undefined)).toEqual({});
  });
});
