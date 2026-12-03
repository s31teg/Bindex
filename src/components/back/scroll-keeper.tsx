"use client";

import { useEffect } from "react";
import {
  parse,
  RESTORE_TIMEOUT_MS,
  remember,
  restoreStep,
  SCROLL_STORAGE_KEY,
  serialise,
} from "./scroll-memory";

type NavigationLike = EventTarget & {
  currentEntry: { key: string } | null;
  activation?: { navigationType?: string } | null;
};

const USER_INPUT = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

function readStored(): string | null {
  try {
    return window.sessionStorage.getItem(SCROLL_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStored(text: string): void {
  try {
    window.sessionStorage.setItem(SCROLL_STORAGE_KEY, text);
  } catch {
    // Private window or full storage: the memory still serves this document.
  }
}

/**
 * Puts a list back where it was left. After a stock action Next re-renders the
 * list when the visitor comes back, and the browser's own restoration has
 * already happened against the short page, so the list opens at the top. This
 * remembers each history entry's window scroll by its Navigation API key (in
 * memory and in session storage) and, on a traversal (or a document a
 * traversal loaded), scrolls there once the page is tall enough, for up to
 * three seconds, stopping at the first touch, wheel, key or press. Without the
 * Navigation API it does nothing and the browser's own restoration applies.
 * Mounted once in the root layout; it draws nothing and reads no request data.
 */
export function ScrollKeeper() {
  useEffect(() => {
    const navigation = (window as unknown as { navigation?: NavigationLike })
      .navigation;
    if (!navigation) return;
    const memory = parse(readStored());
    let frame = 0;
    let restoring = false;
    let stopRestore: (() => void) | null = null;

    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const key = navigation.currentEntry?.key;
        // While a restore runs the page is on its way: do not write the half-way position over the one being restored.
        if (!key || restoring) return;
        remember(memory, key, window.scrollY);
        writeStored(serialise(memory));
      });
    };

    const restore = () => {
      stopRestore?.();
      const key = navigation.currentEntry?.key;
      const target = key ? memory.get(key) : undefined;
      if (!target) return;
      const started = performance.now();
      let raf = 0;
      restoring = true;
      const end = () => {
        window.cancelAnimationFrame(raf);
        restoring = false;
        stopRestore = null;
        for (const type of USER_INPUT) {
          window.removeEventListener(type, end, true);
        }
      };
      for (const type of USER_INPUT) {
        window.addEventListener(type, end, { capture: true, passive: true });
      }
      const tick = () => {
        if (performance.now() - started > RESTORE_TIMEOUT_MS) return end();
        const step = restoreStep({
          target,
          scrollY: window.scrollY,
          room: document.documentElement.scrollHeight - window.innerHeight,
        });
        if (step === "done") return end();
        if (step === "scroll") window.scrollTo(0, target);
        raf = window.requestAnimationFrame(tick);
      };
      raf = window.requestAnimationFrame(tick);
      stopRestore = end;
    };

    const onEntryChange = (event: Event) => {
      const type = (event as Event & { navigationType?: string })
        .navigationType;
      // Next writes the entry again (replaceState) after it renders a traversal: the same entry, carry on.
      if (type === "replace" || type === "reload") return;
      if (type === "traverse") restore();
      else stopRestore?.();
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    navigation.addEventListener("currententrychange", onEntryChange);
    // A document a traversal loaded (the page before was another document): the same entry key.
    if (navigation.activation?.navigationType === "traverse") restore();
    return () => {
      window.removeEventListener("scroll", onScroll);
      navigation.removeEventListener("currententrychange", onEntryChange);
      if (frame) window.cancelAnimationFrame(frame);
      stopRestore?.();
    };
  }, []);
  return null;
}
