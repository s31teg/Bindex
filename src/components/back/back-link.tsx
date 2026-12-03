"use client";

import { ChevronLeft, X } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { onBackNavigate } from "./back-press";

export type BackLinkProps = {
  /** Where it goes when there is no entry to go back to: the checked `from`, else the logical parent. */
  href: string;
  /** The target's name, its words: "Inventory", "Box 05", "Heat-set insert M3×5×4". */
  to: string;
  /**
   * "icon": the 44 × 44 chevron of the phone header. "text": the chevron and
   * the words, in the desktop header. "close": an X (Close details, a stock
   * check's close).
   */
  variant?: "icon" | "text" | "close";
  /** The accessible name. Default `Back to ${to}`. */
  label?: string;
  /** The fallback link replaces the entry instead of pushing one. */
  replace?: boolean;
  /** Passed to next/link. Close details passes false: its fallback keeps the list where it was. */
  scroll?: boolean;
  className?: string;
};

const BOX =
  "inline-flex size-11 flex-none items-center justify-center rounded-md border-0 bg-transparent text-ink active:bg-surface-2";
const TEXT =
  "type-body-strong inline-flex min-h-11 flex-none items-center gap-1 rounded-md px-2 -ml-2 text-accent no-underline hover:underline";

/**
 * The one Back of every page, phone and desktop. A real link with an address,
 * so it works before the script runs and without it. With script, a press
 * goes back instead (the entry is taken off and the page shows as it was left)
 * when the page before this one in the tab is the page the link names; see
 * back-press.ts. It names where it goes, so a screen reader hears "Back to
 * Inventory", not "Back".
 */
export function BackLink({
  href,
  to,
  variant = "icon",
  label,
  replace,
  scroll,
  className,
}: BackLinkProps) {
  return (
    <Link
      href={href as Route}
      aria-label={label ?? `Back to ${to}`}
      data-back=""
      onNavigate={onBackNavigate(href)}
      {...(replace ? { replace: true } : {})}
      {...(scroll === undefined ? {} : { scroll })}
      className={cx(variant === "text" ? TEXT : BOX, className)}
    >
      <Icon
        icon={variant === "close" ? X : ChevronLeft}
        size={variant === "text" ? 20 : 24}
      />
      {variant === "text" && <span>{to}</span>}
    </Link>
  );
}
