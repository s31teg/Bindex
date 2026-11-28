/**
 * Search as you type: a value is handed on once, `delayMs` after the last
 * keystroke. Keeping it apart from React lets the timing be tested with fake
 * timers (the toast controller does the same).
 *
 * "Latest wins": each keystroke replaces the one waiting, and every value that
 * is handed on carries a sequence number, so whatever shows the answer can tell
 * a late reply to an earlier question from the reply to the latest one.
 */
export type SearchDebounce = {
  /** The text changed: restart the wait. */
  change: (value: string) => void;
  /** Stop waiting (Enter was pressed, or the field is gone). */
  cancel: () => void;
  /** Whether a value is still waiting. */
  readonly waiting: boolean;
};

export function createSearchDebounce(
  submit: (value: string, sequence: number) => void,
  delayMs = 250,
): SearchDebounce {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting = false;
  let sequence = 0;
  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    waiting = false;
  };
  return {
    change(value) {
      cancel();
      waiting = true;
      timer = setTimeout(() => {
        timer = undefined;
        waiting = false;
        sequence += 1;
        submit(value, sequence);
      }, delayMs);
    },
    cancel,
    get waiting() {
      return waiting;
    },
  };
}

/**
 * Whether an answer is still the one to show: only the reply to the latest
 * question counts, a slower earlier one is dropped.
 */
export function isLatest(sequence: number, latest: number): boolean {
  return sequence === latest;
}

/** The query a typed text stands for: trimmed, and no longer than the list accepts. */
export function searchText(raw: string): string {
  return raw.trim().slice(0, 200);
}
