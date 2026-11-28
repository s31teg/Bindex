import "server-only";
import { UnavailableError } from "@/server/errors";

/**
 * Runs jobs one at a time and gives the event loop a turn between them.
 *
 * Drawing a picture is synchronous work (it takes from a few milliseconds to a
 * few hundred, see docs/architecture.md). A page that asks for thirty new
 * pictures at once would, without this, draw them back to back and freeze the
 * server for seconds: no other request, no timer, no printer answer would be
 * handled in between. With it the jobs wait in line and after each one the
 * queue yields through a zero-delay timer, so every due timer and every waiting
 * network event is handled before the next picture starts.
 *
 * The line has a length limit: beyond `maxPending` jobs a new one is refused
 * with a RenderQueueFullError (the route answers 503 with Retry-After), so one
 * client cannot queue thousands of distinct pictures and keep every other
 * client waiting behind them. A job whose caller has gone away (`skip`) is not
 * run when its turn comes.
 */

/** The most jobs waiting or running at once. Each picture takes from a few to a few hundred milliseconds. */
export const MAX_PENDING_RENDERS = 200;

/** The line is full: try again shortly. HTTP 503. */
export class RenderQueueFullError extends UnavailableError {
  constructor() {
    super("Too many pictures are being drawn. Try again shortly.", {
      details: { retryAfterSeconds: 2 },
    });
  }
}

/** A queued job was dropped because nobody was waiting for it any more. */
export class RenderSkippedError extends Error {
  constructor() {
    super("The picture was not drawn: the request was cancelled.");
    this.name = "RenderSkippedError";
  }
}

export class RenderQueue {
  private tail: Promise<void> = Promise.resolve();
  private waiting = 0;

  constructor(private readonly maxPending: number = MAX_PENDING_RENDERS) {}

  /** Jobs that are waiting or running. */
  get pending(): number {
    return this.waiting;
  }

  /**
   * Queues a job. Its result or its error goes to the caller; one failing job
   * does not stop the line. Rejects with RenderQueueFullError when the line is
   * full, and with RenderSkippedError when `skip` says so as the job's turn comes.
   */
  run<T>(
    job: () => T | Promise<T>,
    options: { skip?: () => boolean } = {},
  ): Promise<T> {
    if (this.waiting >= this.maxPending) {
      return Promise.reject(new RenderQueueFullError());
    }
    this.waiting += 1;
    const result = this.tail.then(() => {
      if (options.skip?.()) throw new RenderSkippedError();
      return job();
    });
    this.tail = result.then(
      () => this.turn(),
      () => this.turn(),
    );
    return result.finally(() => {
      this.waiting -= 1;
    });
  }

  /** A turn of the event loop: timers that are due run, then waiting I/O. */
  private turn(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }
}
