import { cx } from "@/components/ui/cx";
import type { LocationKind } from "@/lib/domain";
import { spokenKind } from "./model";

/**
 * A place's name with its description after it: "Box 01 – Screws & Nuts".
 * The name is the anchor: it is never cut while it fits the line by itself
 * (the dash is its own box, the one that gives way first: it shrinks to
 * nothing before the name loses a letter, and the description then drops to
 * its own line).
 * The description (regular weight, muted) follows on the same line when at
 * least 6rem is left for it, and is cut there with an ellipsis; with less
 * room it drops to a line of its own under the name (the dash stays at the
 * end of the name's line), where it is cut only if it is longer than the row.
 * The kind is said to screen readers before the name, except for a storage box
 * or a bag whose name already begins with it ("Bag 1" is not heard as "Bag Bag 1").
 */
export function PlaceName({
  kind,
  name,
  description,
  className,
  bin,
}: {
  kind: LocationKind;
  /** A bin is said to be one, not an organiser box. */
  bin?: boolean;
  name: string;
  description?: string | null;
  className?: string;
}) {
  const kindWord = spokenKind({ kind, name, ...(bin ? { bin } : {}) });
  return (
    <span
      className={cx("flex min-w-0 flex-wrap items-baseline gap-x-1", className)}
    >
      <span className="type-body-strong flex max-w-full min-w-0 flex-none items-baseline">
        <span className="max-w-full min-w-0 flex-none truncate">
          {kindWord && <span className="sr-only">{kindWord} </span>}
          {name}
        </span>
        {description && (
          <span className="type-body min-w-0 overflow-hidden text-muted">
            <span className="sr-only">,</span>
            <span aria-hidden="true">{"\u00a0\u2013"}</span>
          </span>
        )}
      </span>
      {description && (
        <span className="type-body min-w-24 flex-1 basis-0 truncate text-muted">
          {description}
        </span>
      )}
    </span>
  );
}
