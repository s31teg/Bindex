/** What a failed attempt says about trying again. */
export class RetryableError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    /** What the server said about the refusal, for example which draft holds the photo. */
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "RetryableError";
  }
}

/** Two retries after the first attempt, as the screen promises. */
export const UPLOAD_RETRIES = 2;

/**
 * Runs `attempt` and, when it fails with a retryable error, runs it again up
 * to `retries` more times, waiting `delayMs` times the attempt number between
 * tries. Any other error, or the last one, is thrown as it is.
 */
export async function withRetries<T>(
  attempt: (number: number) => Promise<T>,
  options: {
    retries?: number;
    delayMs?: number;
    wait?: (ms: number) => Promise<void>;
    onRetry?: (number: number, error: Error) => void;
  } = {},
): Promise<T> {
  const retries = options.retries ?? UPLOAD_RETRIES;
  const delay = options.delayMs ?? 800;
  const wait =
    options.wait ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  for (let number = 1; ; number++) {
    try {
      return await attempt(number);
    } catch (error) {
      const retryable = !(error instanceof RetryableError) || error.retryable;
      if (!retryable || number > retries) throw error;
      options.onRetry?.(number, error as Error);
      await wait(delay * number);
    }
  }
}
