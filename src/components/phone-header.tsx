import type { ReactNode } from "react";
import { BackLink } from "@/components/back/back-link";
import { Mark } from "@/components/ui";
import { cx } from "@/components/ui/cx";

/** The Back of a pushed screen (recipe 7.43). */
export type HeaderBack = {
  /** Where it goes when there is no entry to go back to: the page's logical parent, or where the visitor came from. */
  href: string;
  /** The target's name ("Inventory", "Box 05"): the accessible name "Back to …" and, on the desktop, the visible words. */
  to: string;
  /** An accessible name of its own; without it, "Back to <to>". */
  label?: string;
  /** The fallback link replaces the entry instead of pushing one (a form's Cancel). */
  replace?: boolean;
  /** Drawn on the desktop too (default true). Off for the sidebar's own destinations (Labels, Reorder, Settings). */
  desktop?: boolean;
};

/** The accessible name of a header's Back. */
export function backLabel(back: HeaderBack): string {
  return back.label ?? `Back to ${back.to}`;
}

export type PhoneHeaderProps = {
  /** The screen title. */
  title: string;
  /** A muted line under a pushed title, for example "Inserts & nuts". */
  subtitle?: string;
  /**
   * A pushed screen: Back link at the left and an h3 title. Without it the
   * header is top level: the mark and an h1 title.
   */
  back?: HeaderBack;
  /** Up to two 44 px icon actions (IconButton). */
  actions?: ReactNode;
  /** Hide from 1024 px up, where the sidebar and top bar replace it (default true). */
  phoneOnly?: boolean;
  className?: string;
};

/**
 * The top of every phone screen: 56 px under the safe-area inset. Top-level
 * screens show the mark and an h1; pushed screens a Back link, an ellipsised
 * h3 title and up to two actions. All targets are 44 px.
 */
export function PhoneHeader({
  title,
  subtitle,
  back,
  actions,
  phoneOnly = true,
  className,
}: PhoneHeaderProps) {
  return (
    <header
      className={cx(
        "box-border flex min-h-14 w-full items-center bg-bg pt-[env(safe-area-inset-top)] text-ink",
        back ? "gap-1 px-1 md:px-3" : "gap-2 pr-1 pl-4 md:pl-6",
        phoneOnly && "lg:hidden",
        className,
      )}
    >
      {back ? (
        <BackLink
          href={back.href}
          to={back.to}
          label={backLabel(back)}
          replace={back.replace}
        />
      ) : (
        <Mark size={24} />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        {back ? (
          <h1 className="type-h3 m-0 truncate">{title}</h1>
        ) : (
          <h1 className="type-h1 m-0 truncate">{title}</h1>
        )}
        {subtitle && (
          <p className="type-caption m-0 truncate text-muted">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-none items-center">{actions}</div>}
    </header>
  );
}
