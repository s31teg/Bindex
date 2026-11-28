/**
 * A value that is saved after a quiet moment, with a way to save it at once.
 * The bag quantity is typed, saved 700 ms after the last keystroke, and read
 * back by the print job, so printing inside that wait must flush it first:
 * `take()` hands over the waiting value and cancels the timer.
 */
export class PendingSave<T> {
  #timer: ReturnType<typeof setTimeout> | undefined;
  #value: { v: T } | null = null;

  /** Whether a value is waiting. */
  get waiting(): boolean {
    return this.#value !== null;
  }

  /** Replaces the waiting value and restarts the wait. */
  schedule(value: T, delayMs: number, save: (value: T) => void): void {
    clearTimeout(this.#timer);
    this.#value = { v: value };
    this.#timer = setTimeout(() => {
      this.#value = null;
      save(value);
    }, delayMs);
  }

  /** Drops the waiting value without saving it. */
  cancel(): void {
    clearTimeout(this.#timer);
    this.#value = null;
  }

  /** Returns the waiting value, or null, and stops the timer: the caller saves it. */
  take(): T | null {
    const waiting = this.#value;
    this.cancel();
    return waiting ? waiting.v : null;
  }
}
