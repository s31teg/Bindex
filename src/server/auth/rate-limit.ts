import "server-only";
import { AppError, type ErrorCode } from "@/server/errors";

/**
 * Too many failed attempts. HTTP 429 with code "rate_limited", which clients
 * can tell apart from a 503 "unavailable" outage. `details.retryAfterSeconds`
 * says how long to wait; adapters also send it as a `Retry-After` header
 * (see `retryAfterHeaders`).
 */
export class RateLimitedError extends AppError {
  readonly status = 429;
  readonly code: ErrorCode = "rate_limited";
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super("Too many attempts. Try again later.", {
      details: { retryAfterSeconds },
    });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * Response headers for an error: `Retry-After` (whole seconds) for a
 * RateLimitedError, nothing for anything else. Route handlers spread it into
 * their error response: `new Response(body, { status, headers: { ...,
 * ...retryAfterHeaders(error) } })`.
 */
export function retryAfterHeaders(error: unknown): Record<string, string> {
  return error instanceof RateLimitedError
    ? { "Retry-After": String(Math.max(1, error.retryAfterSeconds)) }
    : {};
}

export type Clock = () => Date;

/**
 * Sliding-window failure counters, kept in memory (the app runs as a single
 * replica, see docs/architecture.md). A key is blocked once it has `limit`
 * failures inside the last `windowMs`.
 */
export class FailureCounter {
  private readonly hits = new Map<string, number[]>();
  private sweepAt = 0;

  constructor(
    readonly limit: number,
    readonly windowMs: number,
    private readonly now: Clock,
  ) {}

  private recent(key: string, at: number): number[] {
    const list = this.hits.get(key);
    if (!list) return [];
    const cutoff = at - this.windowMs;
    const fresh = list.filter((time) => time > cutoff);
    if (fresh.length === 0) this.hits.delete(key);
    else if (fresh.length !== list.length) this.hits.set(key, fresh);
    return fresh;
  }

  /** Milliseconds until `key` may try again; 0 when it is not blocked. */
  retryAfterMs(key: string): number {
    const at = this.now().getTime();
    const fresh = this.recent(key, at);
    if (fresh.length < this.limit) return 0;
    // Blocked until enough old failures age out to drop below the limit.
    const releasing = fresh[fresh.length - this.limit] as number;
    return Math.max(1, releasing + this.windowMs - at);
  }

  record(key: string): void {
    const at = this.now().getTime();
    const fresh = this.recent(key, at);
    fresh.push(at);
    this.hits.set(key, fresh);
    // Bound memory: occasionally drop keys whose failures have all aged out.
    if (this.hits.size > 5000 && at >= this.sweepAt) {
      this.sweepAt = at + 60_000;
      for (const other of [...this.hits.keys()]) this.recent(other, at);
    }
  }

  reset(key: string): void {
    this.hits.delete(key);
  }

  get size(): number {
    return this.hits.size;
  }
}
