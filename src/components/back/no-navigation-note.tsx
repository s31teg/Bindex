"use client";

import { useSyncExternalStore } from "react";
import { NO_NAVIGATION_WORDS, navigationMissing } from "@/lib/navigation/back";

const subscribe = () => () => {};

/** The line itself: one muted `small` line, not an alert, with no button. */
export function NoNavigationLine() {
  return (
    <p data-no-navigation="" className="type-small m-0 text-muted">
      {NO_NAVIGATION_WORDS}
    </p>
  );
}

/**
 * Says, once the script has run, that this browser has no Navigation API, so
 * Back is only ever the link to the page above. The server and the first
 * paint draw nothing (the snapshot there is "present"), so nothing moves for
 * a browser that has it, and a page without script says nothing.
 */
export function NoNavigationNote() {
  const missing = useSyncExternalStore(
    subscribe,
    () =>
      navigationMissing(
        (window as unknown as { navigation?: unknown }).navigation,
      ),
    () => false,
  );
  return missing ? <NoNavigationLine /> : null;
}
