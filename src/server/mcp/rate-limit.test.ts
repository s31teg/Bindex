import { describe, expect, it } from "vitest";
import { RateLimitedError } from "@/server/auth/rate-limit";
import {
  createRateLimiter,
  MCP_RATE_LIMIT,
  MCP_RATE_WINDOW_MS,
} from "./rate-limit";

describe("MCP rate limiter", () => {
  it("is 60 calls a minute by default", () => {
    expect(MCP_RATE_LIMIT).toBe(60);
    expect(MCP_RATE_WINDOW_MS).toBe(60_000);
  });

  it("allows the limit, refuses the next call, and says how long to wait", () => {
    let now = new Date("2026-01-01T00:00:00Z");
    const limiter = createRateLimiter({ limit: 3, now: () => now });
    for (let i = 0; i < 3; i++) limiter.hit("token-a");
    let thrown: unknown;
    try {
      limiter.hit("token-a");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(RateLimitedError);
    expect((thrown as RateLimitedError).retryAfterSeconds).toBe(60);
    // Another token has its own allowance.
    expect(() => limiter.hit("token-b")).not.toThrow();
    // A refused call does not extend the block.
    now = new Date(now.getTime() + 30_000);
    expect(() => limiter.hit("token-a")).toThrow(RateLimitedError);
    now = new Date(now.getTime() + 30_001);
    expect(() => limiter.hit("token-a")).not.toThrow();
  });

  it("the window slides: old calls age out one at a time", () => {
    let now = new Date("2026-01-01T00:00:00Z");
    const limiter = createRateLimiter({ limit: 2, now: () => now });
    limiter.hit("k");
    now = new Date(now.getTime() + 40_000);
    limiter.hit("k");
    expect(() => limiter.hit("k")).toThrow(RateLimitedError);
    now = new Date(now.getTime() + 20_001);
    limiter.hit("k");
    expect(() => limiter.hit("k")).toThrow(RateLimitedError);
  });

  it("reset forgets every count", () => {
    const limiter = createRateLimiter({ limit: 1 });
    limiter.hit("k");
    expect(() => limiter.hit("k")).toThrow(RateLimitedError);
    limiter.reset();
    expect(() => limiter.hit("k")).not.toThrow();
  });
});
