import type { ServerCheck } from "./check-server";

export type Notice = "updated" | "signed-out";

/** Why a check might run. */
export type CheckTrigger = "visible" | "pageshow" | "online" | "failed";

/** No two checks closer than this, after a check that got an answer. */
export const CHECK_INTERVAL_MS = 15_000;
/** No two checks closer than this, after a check that could not tell ("unknown"). */
export const UNKNOWN_CHECK_INTERVAL_MS = 3_000;
/** After "Not now", the "updated" notice comes back at most this often. */
export const UPDATED_REPEAT_MS = 30_000;
/** After "Not now", the "signed-out" notice comes back at most this often. */
export const SIGNED_OUT_REPEAT_MS = 60_000;

type Kind = {
  dismissed: boolean;
  shownAt: number | null;
};

export type NoticeMachine = {
  /** What the notice shows now, or null for nothing. */
  readonly notice: Notice | null;
  /** An action was refused as not found. */
  actionNotFound(): void;
  /**
   * Something wants a check. True when one should run now, which counts as
   * started: no other is allowed until `checked` is called for it.
   */
  want(trigger: CheckTrigger): boolean;
  /** The answer of the check that was started. Every started check must end here. */
  checked(result: ServerCheck): void;
  /** "Not now". */
  dismiss(): void;
};

/**
 * Decides what the notice shows. Time comes in as `now` (milliseconds), so
 * the rules are testable without waiting.
 *
 * - An action refused as not found shows "updated" at once. After "Not now",
 *   it comes back only when another action is refused, at most every 30 s.
 * - A check runs on visible, pageshow, online and after a failed request,
 *   one at a time, and never sooner than 15 s after the start of the last
 *   one. When the last one could not tell ("unknown": the server was down for
 *   a moment, or slow to answer) the wait is 3 s instead, so a page brought to
 *   the front just after an update is not left waiting, and a burst of failed
 *   requests still starts at most one check every 3 s.
 * - A check that says "updated" shows the notice unless "Not now" was pressed
 *   for it. A check that says "signed-out" shows its notice; after "Not now" a
 *   later check that still says so brings it back, at most every 60 s.
 * - A check that says "current" clears a "signed-out" notice (the person
 *   signed in again somewhere else) and forgets that it was dismissed.
 */
export function createNoticeMachine(now: () => number): NoticeMachine {
  const kinds: Record<Notice, Kind> = {
    updated: { dismissed: false, shownAt: null },
    "signed-out": { dismissed: false, shownAt: null },
  };
  let notice: Notice | null = null;
  let lastCheckAt: number | null = null;
  let waitAfterLast = CHECK_INTERVAL_MS;
  let running = false;

  function show(kind: Notice) {
    notice = kind;
    kinds[kind].shownAt = now();
  }

  function dueAgain(kind: Notice, every: number): boolean {
    const shownAt = kinds[kind].shownAt;
    return shownAt === null || now() - shownAt >= every;
  }

  return {
    get notice() {
      return notice;
    },
    actionNotFound() {
      if (notice === "updated") return;
      const state = kinds.updated;
      if (!state.dismissed || dueAgain("updated", UPDATED_REPEAT_MS)) {
        show("updated");
      }
    },
    want() {
      if (running) return false;
      const at = now();
      if (lastCheckAt !== null && at - lastCheckAt < waitAfterLast) {
        return false;
      }
      lastCheckAt = at;
      running = true;
      return true;
    },
    checked(result) {
      running = false;
      waitAfterLast =
        result === "unknown" ? UNKNOWN_CHECK_INTERVAL_MS : CHECK_INTERVAL_MS;
      if (result === "updated") {
        if (notice !== "updated" && !kinds.updated.dismissed) show("updated");
        return;
      }
      if (result === "signed-out") {
        if (notice === "signed-out") return;
        const state = kinds["signed-out"];
        if (!state.dismissed || dueAgain("signed-out", SIGNED_OUT_REPEAT_MS)) {
          show("signed-out");
        }
        return;
      }
      if (result === "current") {
        kinds["signed-out"] = { dismissed: false, shownAt: null };
        if (notice === "signed-out") notice = null;
      }
    },
    dismiss() {
      if (notice === null) return;
      kinds[notice].dismissed = true;
      notice = null;
    },
  };
}

/**
 * What the dialog shows, given what the machine says and whether an update
 * screen is on the page. The "updated" dialog is left out when the update
 * screen already says it; "signed-out" is never left out.
 */
export function shownNotice(
  notice: Notice | null,
  updateScreenOnPage: boolean,
): Notice | null {
  return notice === "updated" && updateScreenOnPage ? null : notice;
}
