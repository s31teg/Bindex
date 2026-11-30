"use client";

import { type ReactNode, type RefObject, useEffect, useRef } from "react";
import { cx } from "@/components/ui/cx";

export type ActionBarProps = {
  /** At most three buttons at size "lg"; the primary last (it takes the remaining width). */
  children: ReactNode;
  /**
   * "above-tabs" (default): fixed above the tab bar, with no inset padding of
   * its own. "flow": fixed to the bottom and padded for the safe-area inset,
   * for screens that hide the tab bar. "inline": not fixed, for galleries and
   * for content that places the bar itself (and publishes its height with
   * `useFixedBarOffset`).
   */
  placement?: "above-tabs" | "flow" | "inline";
  /** Accessible name of the bar. */
  label?: string;
  className?: string;
};

/**
 * Publishes the height of a bar that is fixed to the bottom of the screen as
 * `--action-bar-offset` on the page, for as long as it is mounted and fixed.
 * The shell pads the page by it and puts toasts above it, so a bar never
 * covers content or a toast covers the bar. The height leaves out the bottom
 * safe-area inset when the bar's own padding includes it (`includesInset`),
 * because the tab bar offset and the page padding already count the inset.
 * Not fixed (from 1024 px) means no offset.
 */
export function useFixedBarOffset(
  ref: RefObject<HTMLElement | null>,
  includesInset: boolean,
  enabled = true,
): void {
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    const root = document.documentElement;
    const probe = document.createElement("div");
    probe.style.cssText =
      "position:fixed;visibility:hidden;pointer-events:none;padding-bottom:env(safe-area-inset-bottom)";
    document.body.append(probe);
    const measure = () => {
      if (getComputedStyle(element).position !== "fixed") {
        root.style.removeProperty("--action-bar-offset");
        return;
      }
      const inset = includesInset
        ? Number.parseFloat(getComputedStyle(probe).paddingBottom) || 0
        : 0;
      const height = Math.max(0, element.offsetHeight - inset);
      root.style.setProperty("--action-bar-offset", `${height}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      probe.remove();
      root.style.removeProperty("--action-bar-offset");
    };
  }, [ref, includesInset, enabled]);
}

/**
 * The carrier of a phone screen's single primary action: a surface bar with a
 * 1 px wall top border, 12 / 16 padding and 8 px between 52 px buttons. Fixed
 * on phone and static from 1024 px up, where there is no tab bar. It publishes
 * its height (`--action-bar-offset`) so the page and toasts clear it. In
 * landscape its sides keep clear of the sensor housing.
 */
export function ActionBar({
  children,
  placement = "above-tabs",
  label = "Actions",
  className,
}: ActionBarProps) {
  const ref = useRef<HTMLDivElement>(null);
  const fixed = placement !== "inline";
  useFixedBarOffset(ref, placement === "flow", fixed);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would add form semantics to a button bar
    <div
      ref={ref}
      role="group"
      aria-label={label}
      data-bar=""
      data-action-bar={fixed ? "" : undefined}
      className={cx(
        // A label too long for a 320 px phone wraps to two lines inside its 52 px button instead of being cut off.
        // A button never gets narrower than its content (min-w-min: the icon, the gap and the longest word,
        // with the padding), so the icon and the label never touch or cross the button's border.
        "box-border flex w-full items-center gap-2 border-wall border-t bg-surface pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] py-3 [&>*]:min-w-min max-[359px]:[&>*]:px-3 [&>*]:flex-initial [&>*]:whitespace-normal [&>*]:text-center [&>*]:leading-tight [&>:last-child]:flex-auto",
        placement === "above-tabs" &&
          "fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 lg:static",
        placement === "flow" &&
          "fixed inset-x-0 bottom-0 z-20 pb-[calc(12px+env(safe-area-inset-bottom))] lg:static lg:pb-3",
        className,
      )}
    >
      {children}
    </div>
  );
}
