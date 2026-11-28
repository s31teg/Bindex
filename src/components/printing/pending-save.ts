/**
 * Saves the newest value of something typed, one save at a time, and never
 * drops a value. The bag quantity is typed, saved a moment after the last
 * keystroke, and read back by the print job. Three rules keep it right:
 *
 * - A value waits for a quiet moment (`type`) or goes at once (`submit`).
 * - While a save runs, the newest value waits, and is saved when the running
 *   save ends. A value typed meanwhile replaces an older one that is still
 *   waiting; a save that has started is never cut short.
 * - `flush()` saves what is waiting now and answers once nothing is waiting
 *   or running, so printing can read what was typed. `dispose()` is for the
 *   screen going away: it saves what is waiting and does not cancel anything.
 *
 * `save` must not reject: turn a failure into a result first. The saver only
 * keeps its own state from sticking if it does.
 */
export class LatestSave<T, R> {
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The newest value that is not saved yet. While `#timer` is set it is still in its quiet moment. */
  #waiting: { v: T } | null = null;
  #active = false;
  #drained: Promise<void> = Promise.resolve();
  #last: R | null = null;

  constructor(
    private readonly save: (value: T) => Promise<R>,
    private readonly hooks: {
      /** A run of saves begins. */
      onStart?: () => void;
      /** One save has answered. */
      onResult?: (result: R) => void;
      /** No save is running and none is due: the run is over. */
      onIdle?: () => void;
    } = {},
  ) {}

  /** Whether a value is in its quiet moment, waiting behind a running save, or being saved. */
  get busy(): boolean {
    return this.#active || this.#waiting !== null;
  }

  /** Waits for a quiet moment, then saves. Replaces a value that is still waiting. */
  type(value: T, delayMs: number): void {
    clearTimeout(this.#timer);
    this.#waiting = { v: value };
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      this.#start();
    }, delayMs);
  }

  /** Saves now, or right after the running save. Replaces a value that is still waiting. */
  submit(value: T): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#waiting = { v: value };
    this.#start();
  }

  /** Drops a value that has not started saving. A save that is running goes on. */
  cancel(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#waiting = null;
  }

  /**
   * Saves a waiting value now and answers when nothing is waiting or running,
   * with the result of the last save, or null when there was nothing to save.
   */
  async flush(): Promise<R | null> {
    if (this.#timer !== undefined) {
      clearTimeout(this.#timer);
      this.#timer = undefined;
    }
    this.#start();
    if (!this.#active) return null;
    await this.#drained;
    return this.#last;
  }

  /** The screen is going away: saves a waiting value instead of dropping it. */
  dispose(): void {
    if (this.#timer !== undefined) {
      clearTimeout(this.#timer);
      this.#timer = undefined;
    }
    this.#start();
  }

  /** Starts saving the waiting value unless it is still in its quiet moment or a run is going. */
  #start(): void {
    if (this.#active || this.#waiting === null || this.#timer !== undefined) {
      return;
    }
    this.#active = true;
    this.#last = null;
    this.hooks.onStart?.();
    this.#drained = this.#drain().catch(() => undefined);
  }

  async #drain(): Promise<void> {
    // The first save starts in this tick, so `flush` finds `#active` set.
    try {
      while (this.#waiting !== null && this.#timer === undefined) {
        const { v } = this.#waiting;
        this.#waiting = null;
        const result = await this.save(v);
        this.#last = result;
        this.hooks.onResult?.(result);
      }
    } finally {
      this.#active = false;
      this.hooks.onIdle?.();
    }
  }
}
