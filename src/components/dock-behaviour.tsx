"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { controlLabel, type FocusMark, restoreIndex } from "./dock-focus";

/** The widths where the panel overlays the table on a scrim (see DetailDock). */
export const OVERLAY_QUERY = "(min-width: 1024px) and (max-width: 1439.98px)";

function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(OVERLAY_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const snapshot = () => window.matchMedia(OVERLAY_QUERY).matches;

/** The panel's Close control (DetailPanel): a link back to the list. */
const CLOSE = '[aria-label="Close details"]';

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Makes the overlaid detail panel a modal, and leaves the docked one alone.
 * Rendered inside the DetailDock, which it finds as its parent. While the
 * panel overlays the table (1024 to 1439 px): the dock is a dialog, the table
 * behind the scrim is inert, focus moves into the dock, Tab stays inside it,
 * Escape closes it, and closing returns focus to the row that opened it. In
 * the docked layout (1440 px and up) the panel is beside the table, which keeps
 * working; only Escape inside the panel still closes it.
 *
 * The panel fills in pieces (a placeholder, then the details, then the label
 * block). When a piece that holds the focus is replaced, the browser drops the
 * focus on the page behind the scrim; the panel then puts it back on the
 * control that now stands in its place (see dock-focus.ts), so focus is inside
 * the panel at every moment and not only after the next key.
 */
export function DockBehaviour() {
  const marker = useRef<HTMLSpanElement>(null);
  const overlay = useSyncExternalStore(subscribe, snapshot, () => false);

  useEffect(() => {
    const dock = marker.current?.parentElement;
    if (!dock) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // Escape does what the panel's own Close link does, so the address
        // loses the selection the same way (a client navigation).
        const close = dock.querySelector<HTMLElement>(CLOSE);
        if (close && (overlay || dock.contains(document.activeElement))) {
          event.preventDefault();
          close.click();
        }
        return;
      }
      if (!overlay || event.key !== "Tab") return;
      const items = [...dock.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items.at(-1);
      if (!first || !last) return;
      const active = document.activeElement;
      if (!dock.contains(active) || active === dock) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [overlay]);

  useEffect(() => {
    const dock = marker.current?.parentElement;
    if (!dock || !overlay) return;
    const opener = document.activeElement;
    const behind = dock
      .closest("[data-detail-shell]")
      ?.querySelector<HTMLElement>("[data-detail-main]");
    dock.setAttribute("role", "dialog");
    dock.setAttribute("aria-modal", "true");
    dock.setAttribute("aria-label", "Details");
    if (behind) behind.inert = true;
    dock.focus();

    const controls = () => [...dock.querySelectorAll<HTMLElement>(FOCUSABLE)];
    let mark: FocusMark | null = null;
    const remember = () => {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement) || !dock.contains(active)) return;
      const items = controls();
      const index = items.indexOf(active);
      mark =
        index < 0
          ? null
          : {
              label: controlLabel(
                active.getAttribute("aria-label"),
                active.textContent,
              ),
              index,
            };
    };
    // Runs right after the page changed (before anything else can run): when
    // the focused control is gone, focus is on the page, and goes back in.
    const keepFocusIn = () => {
      const active = document.activeElement;
      if (active && active !== document.body && dock.contains(active)) {
        remember();
        return;
      }
      if (active && active !== document.body) return;
      const items = controls();
      const at = restoreIndex(
        mark,
        items.map((item) =>
          controlLabel(item.getAttribute("aria-label"), item.textContent),
        ),
      );
      (at === null ? dock : items[at])?.focus();
      remember();
    };
    remember();
    dock.addEventListener("focusin", remember);
    const watcher = new MutationObserver(keepFocusIn);
    watcher.observe(dock, { childList: true, subtree: true });
    return () => {
      watcher.disconnect();
      dock.removeEventListener("focusin", remember);
      dock.removeAttribute("role");
      dock.removeAttribute("aria-modal");
      dock.removeAttribute("aria-label");
      if (behind) behind.inert = false;
      // The panel closing takes the focus with it; give it back to the row.
      if (
        opener instanceof HTMLElement &&
        opener.isConnected &&
        opener !== document.body
      ) {
        opener.focus();
      }
    };
  }, [overlay]);

  return <span ref={marker} hidden />;
}
