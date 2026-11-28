import "server-only";
import {
  type Clock,
  FailureCounter,
  RateLimitedError,
} from "@/server/auth/rate-limit";

/**
 * Per-token call limit for the MCP endpoint: 60 requests a minute, counted in
 * memory (the app runs as one replica). Every HTTP request counts, including
 * initialize and tools/list, so a runaway client is stopped whatever it sends.
 */

export const MCP_RATE_LIMIT = 60;
export const MCP_RATE_WINDOW_MS = 60_000;

export type McpRateLimiter = {
  /** Counts one call for `key`; throws RateLimitedError when over the limit. */
  hit(key: string): void;
  reset(): void;
};

export function createRateLimiter(
  options: { limit?: number; windowMs?: number; now?: Clock } = {},
): McpRateLimiter {
  const now = options.now ?? (() => new Date());
  let counter = new FailureCounter(
    options.limit ?? MCP_RATE_LIMIT,
    options.windowMs ?? MCP_RATE_WINDOW_MS,
    now,
  );
  const make = () =>
    new FailureCounter(
      options.limit ?? MCP_RATE_LIMIT,
      options.windowMs ?? MCP_RATE_WINDOW_MS,
      now,
    );
  return {
    hit(key) {
      const waitMs = counter.retryAfterMs(key);
      if (waitMs > 0) throw new RateLimitedError(Math.ceil(waitMs / 1000));
      counter.record(key);
    },
    reset() {
      counter = make();
    },
  };
}

/** The limiter the route uses. */
export const mcpRateLimiter = createRateLimiter();
