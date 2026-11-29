/**
 * The toast queue without React: one toast at a time, a new one replaces the
 * current one, and each times out on its own clock. ToastProvider subscribes
 * to it; keeping it apart lets the timing be tested with fake timers.
 */

export type ToastKind = "success" | "error" | "info";

export type ToastInput = {
  /** One short sentence, for example "Removed 5. 41 left." */
  message: string;
  /** "success" (default), "info" or "error". Errors stay until dismissed or acted on. */
  kind?: ToastKind;
  /** One recovery action, for example Undo or Retry. */
  action?: { label: string; onAction: () => void };
  /** Overrides the default: 5 s, 10 s with an action, never for errors. */
  durationMs?: number;
  /**
   * `false` shows the toast outside the live regions, so a screen reader does
   * not announce it: for a sentence that was just announced somewhere else
   * (the sent notice of a label popup that has since closed).
   */
  announce?: boolean;
};

export type CurrentToast = ToastInput & { id: number };

/** How long a toast stays: 5 s, 10 s with an action, and until dismissed for errors. */
export function toastDuration(input: ToastInput): number | undefined {
  if (input.durationMs !== undefined) return input.durationMs;
  if ((input.kind ?? "success") === "error") return undefined;
  return input.action ? 10_000 : 5_000;
}

/**
 * Which live region a toast sits in: "status" (polite) for success and info,
 * "alert" for errors, and "none" for a toast that must not be announced again.
 */
export function toastRegion(
  toast: Pick<ToastInput, "kind" | "announce">,
): "status" | "alert" | "none" {
  if (toast.announce === false) return "none";
  return (toast.kind ?? "success") === "error" ? "alert" : "status";
}

export type ToastTimers = {
  set: (callback: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};

const BROWSER_TIMERS: ToastTimers = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export type ToastController = {
  /** Shows a toast, replacing any current one and restarting the clock. Returns its id. */
  show: (input: ToastInput) => number;
  /** Removes the current toast and stops its clock. */
  dismiss: () => void;
  /** The current toast, or null. Stable between changes (for useSyncExternalStore). */
  getSnapshot: () => CurrentToast | null;
  /** Calls `listener` after every change; returns the unsubscribe function. */
  subscribe: (listener: () => void) => () => void;
};

export function createToastController(
  timers: ToastTimers = BROWSER_TIMERS,
): ToastController {
  let current: CurrentToast | null = null;
  let counter = 0;
  let handle: unknown;
  let scheduled = false;
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };
  const stopClock = () => {
    if (scheduled) timers.clear(handle);
    scheduled = false;
  };

  function dismiss() {
    stopClock();
    if (current === null) return;
    current = null;
    emit();
  }

  function show(input: ToastInput) {
    stopClock();
    counter += 1;
    const id = counter;
    current = { ...input, id };
    const duration = toastDuration(input);
    if (duration !== undefined) {
      scheduled = true;
      handle = timers.set(() => {
        scheduled = false;
        if (current?.id === id) {
          current = null;
          emit();
        }
      }, duration);
    }
    emit();
    return id;
  }

  return {
    show,
    dismiss,
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Height of the ActionBar: 12 + 52 + 12 px padding and its 1 px top border.
 * The ActionBar measures itself and publishes the height as
 * `--action-bar-offset` on the page; a toast sits above it. The shell's
 * stylesheet falls back to this value before scripts have run.
 */
export const ACTION_BAR_HEIGHT = "77px";
