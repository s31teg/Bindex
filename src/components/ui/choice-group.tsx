"use client";

import type { Route } from "next";
import Link from "next/link";
import { cx } from "./cx";

export type ChoiceItem = {
  value: string;
  label: string;
  /** Renders a link instead of a button. */
  href?: string;
};

export type ChoiceGroupProps = {
  items: readonly ChoiceItem[];
  /** The selected item's value. */
  value: string;
  /** Accessible name of the group. */
  label: string;
  /**
   * Called with the value when a button item is chosen. A group with neither
   * this nor `href` on its items is static: spans with aria-current.
   */
  onChange?: (value: string) => void;
  className?: string;
};

/**
 * What an item renders as: a link when it has an href, a button when the group
 * has an onChange, and otherwise a static span.
 */
export function choiceKind(
  item: Pick<ChoiceItem, "href">,
  hasOnChange: boolean,
): "link" | "button" | "static" {
  if (item.href) return "link";
  return hasOnChange ? "button" : "static";
}

/**
 * Internal: single-select group shared by SegmentedControl and FilterChips.
 * An item with an href is a link (selected = aria-current). Without one it is
 * a button (selected = aria-pressed) when the group has an `onChange`, and
 * otherwise a static span (selected = aria-current): a button that does
 * nothing is never rendered. The selected item is ink-filled.
 */
export function ChoiceGroup({
  items,
  value,
  label,
  onChange,
  className,
  layout,
  dense = false,
}: ChoiceGroupProps & {
  layout: "joined" | "separate";
  /** Joined only: tighter padding, for a row of five on a 320 px phone. */
  dense?: boolean;
}) {
  const joined = layout === "joined";
  return (
    <fieldset
      className={cx(
        "m-0 min-w-0 p-0",
        joined
          ? "box-border flex w-full divide-x divide-wall rounded-md border border-wall bg-surface"
          : "flex flex-wrap gap-2 border-0",
        className,
      )}
    >
      <legend className="sr-only">{label}</legend>
      {items.map((item, index) => {
        const selected = item.value === value;
        const kind = choiceKind(item, onChange !== undefined);
        const classes = cx(
          "type-button inline-flex min-w-11 items-center justify-center",
          dense ? "px-1" : "px-2",
          joined
            ? cx(
                // Equal widths, but a label that does not fit its share wraps
                // (a 320 px phone) and no segment is narrower than its longest word.
                "min-h-11 min-w-min flex-1 whitespace-normal py-1 text-center leading-tight",
                index === 0 && "rounded-l-[3px]",
                index === items.length - 1 && "rounded-r-[3px]",
              )
            : "h-11 whitespace-nowrap rounded-md border border-wall px-4",
          selected
            ? "bg-inverse text-on-inverse"
            : cx(
                "bg-surface text-ink",
                kind !== "static" && "active:bg-surface-2",
              ),
          selected && !joined && "border-inverse",
        );
        if (kind === "static") {
          return (
            <span
              key={item.value}
              aria-current={selected ? "true" : undefined}
              className={classes}
            >
              {item.label}
            </span>
          );
        }
        return item.href ? (
          <Link
            key={item.value}
            href={item.href as Route}
            aria-current={selected ? "true" : undefined}
            className={classes}
          >
            {item.label}
          </Link>
        ) : (
          <button
            key={item.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange?.(item.value)}
            className={classes}
          >
            {item.label}
          </button>
        );
      })}
    </fieldset>
  );
}
