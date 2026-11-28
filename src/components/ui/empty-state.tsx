import type { ReactNode } from "react";
import { cx } from "./cx";

export type EmptyStateProps = {
  /** What is empty, for example "Nothing is low". */
  title: string;
  /** What to do next, one or two sentences. */
  children?: ReactNode;
  /** One secondary button, usually. */
  action?: ReactNode;
  /** Heading level of the title; 2 by default. */
  headingLevel?: 2 | 3 | 4;
  /** Drops the card border and radius, for use inside an existing list card. */
  bare?: boolean;
  className?: string;
};

/**
 * Centred empty state: the empty bin (the mark without its module) in ink,
 * a title, a muted explanation and one action. No other illustration.
 */
export function EmptyState({
  title,
  children,
  action,
  headingLevel = 2,
  bare = false,
  className,
}: EmptyStateProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <div
      className={cx(
        "box-border flex w-full flex-col items-center gap-3 bg-surface p-6 text-center text-ink",
        !bare && "rounded-lg border border-wall",
        className,
      )}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 240 240"
        width={48}
        height={48}
        aria-hidden="true"
        className="block flex-none"
      >
        <path className="fill-ink" d="M0 0H60V180H180V90H240V240H0Z" />
      </svg>
      <Heading className="type-h3">{title}</Heading>
      {children && (
        <p className="type-body max-w-prose text-muted">{children}</p>
      )}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
