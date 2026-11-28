import type { Route } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { cx } from "./cx";

export type BreadcrumbItem = {
  label: string;
  /** Leave out for the current (last) item. */
  href?: string;
};

export type BreadcrumbProps = {
  /** The place path from the outermost place to the current one. */
  items: readonly BreadcrumbItem[];
  /** Accessible name of the nav landmark. */
  label?: string;
  className?: string;
};

/**
 * The space either side of every "/": the same on both sides, so a short name
 * ("Office") is not followed by a gap the other crumbs do not have. It is 16 px
 * because that is what lets two one-letter links side by side each keep a
 * 44 px target without the two lying over one another: a letter is about 9 px,
 * each link's target reaches 17.5 px past it, and the 16 px, the slash and the
 * 16 px leave 37 px between two letters.
 */
const GAP = "gap-x-4";

/**
 * A location path ("Office / Shelf A / Box 01 / B2"). Earlier items are
 * links (accent, underlined); the last item is the current page: ink, not a
 * link, aria-current="location". The last two steps never wrap apart.
 *
 * A link is exactly as wide as its text, so the first crumb starts flush with
 * the text around it and the space either side of a "/" is the same (GAP). Its
 * 44 × 44 px target is made by an `after:` pseudo-element, centred on the text,
 * at least 44 px wide and as tall as the 44 px row: the layout does not grow
 * with it. A link never shrinks below its text.
 */
export function Breadcrumb({
  items,
  label = "Location",
  className,
}: BreadcrumbProps) {
  // The path breaks between steps, never inside "/ B2": each step carries its
  // leading slash, and the last two steps (the box and its compartment) stay
  // together on one line, so a narrow card never splits the canonical place.
  const indices = items.map((_, index) => index);
  const units: number[][] =
    indices.length >= 2
      ? [...indices.slice(0, -2).map((i) => [i]), indices.slice(-2)]
      : indices.map((i) => [i]);
  return (
    <nav aria-label={label} className={className}>
      <ol className={cx("m-0 flex list-none flex-wrap items-center p-0", GAP)}>
        {units.map((unit) => (
          <li
            key={unit[0]}
            className={cx("m-0 flex items-center whitespace-nowrap", GAP)}
          >
            {unit.map((index) => {
              const item = items[index] as BreadcrumbItem;
              const last = index === items.length - 1;
              return (
                <Fragment key={`${index}-${item.label}`}>
                  {index > 0 && (
                    <span aria-hidden="true" className="type-small text-muted">
                      /
                    </span>
                  )}
                  {last || !item.href ? (
                    <span
                      aria-current={last ? "location" : undefined}
                      className={cx(
                        "type-small inline-flex min-h-11 items-center text-ink",
                        last && "font-semibold",
                      )}
                    >
                      {item.label}
                    </span>
                  ) : (
                    <Link
                      href={item.href as Route}
                      className="type-small relative inline-flex min-h-11 flex-none items-center text-accent underline underline-offset-2 after:absolute after:inset-y-0 after:left-1/2 after:w-full after:min-w-11 after:-translate-x-1/2 after:content-['']"
                    >
                      {item.label}
                    </Link>
                  )}
                </Fragment>
              );
            })}
          </li>
        ))}
      </ol>
    </nav>
  );
}
