import type { ReactNode } from "react";
import { cx } from "./cx";

export type CardProps = {
  children: ReactNode;
  /** A caps-label eyebrow heading above the content. */
  eyebrow?: string;
  /** Heading level of the eyebrow; 2 by default. */
  headingLevel?: 2 | 3 | 4;
  /** Removes the padding and gap, for a card that holds full-bleed rows. */
  flush?: boolean;
  as?: "section" | "div" | "article" | "li";
  className?: string;
};

/**
 * The white "label card": surface, 1 px wall border, radius 10, 16 px
 * padding, flat (no shadow). Stack content with 12 px gaps.
 */
export function Card({
  children,
  eyebrow,
  headingLevel = 2,
  flush = false,
  as: Tag = "section",
  className,
}: CardProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <Tag
      className={cx(
        "box-border flex w-full flex-col rounded-lg border border-wall bg-surface text-ink",
        flush ? "overflow-hidden" : "gap-3 p-4",
        className,
      )}
    >
      {eyebrow && (
        <Heading className="type-caps-label text-muted">{eyebrow}</Heading>
      )}
      {children}
    </Tag>
  );
}
