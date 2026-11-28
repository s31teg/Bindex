import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import { RowMarker } from "./row-list";

export type DrawerRowProps = {
  /** The drawer code in the tile, for example "D2". */
  code: string;
  /** For example "Hex & Torx". */
  name: string;
  /** What kind of place it is, read out before the code: "Shelf", "Organiser box". Defaults to "Drawer". */
  kind?: string;
  /** Counts and kinds, never a list: "3 tools · hex and Torx drivers", or "Empty". */
  summary: string;
  /** Link mode: the whole row opens the drawer. Leave out when `children` is given. */
  href?: string;
  /** The current drawer: tint, 8 px marker and aria-current. */
  current?: boolean;
  /**
   * Expandable variant: the row becomes a disclosure (a native <details>) and
   * its children, usually InventoryRows in a RowList, show beneath it.
   */
  children?: ReactNode;
  /** Starts expanded. Only for the expandable variant. */
  defaultOpen?: boolean;
  className?: string;
};

const ROW =
  "relative box-border flex min-h-18 w-full items-center gap-3 px-4 py-3 text-ink no-underline focus-visible:outline-offset-[-2px] active:bg-surface-2";

function Body({ code, name, summary, kind = "Drawer" }: DrawerRowProps) {
  return (
    <>
      <span
        className="type-caps-title box-border flex size-11 flex-none items-center justify-center rounded-md border border-wall text-ink"
        aria-hidden="true"
      >
        {code}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="type-body-strong truncate">
          <span className="sr-only">
            {kind} {code},{" "}
          </span>
          {name}
        </span>
        <span className="type-small truncate text-muted">{summary}</span>
      </span>
      <Icon
        icon={ChevronRight}
        size={24}
        className="text-muted group-open:rotate-90"
      />
    </>
  );
}

/**
 * A 72 px drawer row for a tool cabinet: an outlined code tile, the name, a
 * small muted summary and a chevron. A link by default; with children it
 * expands in place. Render it inside RowList as an `li`.
 */
export function DrawerRow(props: DrawerRowProps) {
  const { href, current = false, children, defaultOpen, className } = props;
  const tint = current ? "bg-accent-quiet" : "bg-surface";
  if (children !== undefined) {
    return (
      <li className="m-0">
        <details open={defaultOpen} className="group">
          <summary
            className={cx(
              ROW,
              tint,
              "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
              className,
            )}
            aria-current={current ? "true" : undefined}
          >
            {current && <RowMarker />}
            <Body {...props} />
          </summary>
          <div className="border-line border-t">{children}</div>
        </details>
      </li>
    );
  }
  return (
    <li className="m-0 flex">
      <Pressable
        href={href ?? "#"}
        aria-current={current ? "true" : undefined}
        className={cx(ROW, tint, className)}
      >
        {current && <RowMarker />}
        <Body {...props} />
      </Pressable>
    </li>
  );
}

/**
 * "Open Drawer 2" at the foot of an expanded drawer: the link row pattern of
 * the More list (label, a chevron at the right, 72 px tall, the whole row is
 * the link). Render it as the last `li` of the drawer's list.
 */
export function DrawerOpenRow({
  href,
  name,
  className,
}: {
  href: string;
  /** The place it opens: "Drawer 2". */
  name: string;
  className?: string;
}) {
  return (
    <li className="m-0 flex">
      <Pressable
        href={href}
        className={cx(
          "box-border flex min-h-18 flex-1 items-center gap-3 bg-surface px-4 text-ink no-underline focus-visible:outline-offset-[-2px] active:bg-surface-2",
          className,
        )}
      >
        <span className="type-body-strong min-w-0 flex-1 truncate">
          Open {name}
        </span>
        <Icon icon={ChevronRight} size={20} className="text-muted" />
      </Pressable>
    </li>
  );
}
