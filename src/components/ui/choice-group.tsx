"use client";

import type { Route } from "next";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { cx } from "./cx";
import { rowScrollLeft } from "./row-scroll";

export type ChoiceItem = {
  value: string;
  label: string;
  /**
   * The whole label for a screen reader when `label` is shown cut (a long
   * category): the name reads "<spokenLabel>, 12 items" instead of the cut one.
   */
  spokenLabel?: string;
  /** A number or word after the label, quieter ("M3" then "12"). Separate layout only. */
  detail?: string;
  /** Read after the label by screen readers instead of `detail` ("12 items"). */
  detailLabel?: string;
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
  const rowRef = useRef<HTMLFieldSetElement>(null);
  // A separate row scrolls sideways on a phone: bring the selected chip into
  // view inside the row (never scroll the page).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the selection changes
  useEffect(() => {
    const row = rowRef.current;
    if (joined || !row || row.scrollWidth <= row.clientWidth) return;
    const chip = row.querySelector<HTMLElement>(
      '[aria-current="true"],[aria-pressed="true"]',
    );
    if (!chip) return;
    // The row's own padding is the room kept beside the chip (16 px on a
    // phone, 24 px on a tablet): the gap between the chip and the screen edge.
    const gap = Number.parseFloat(getComputedStyle(row).paddingLeft) || 16;
    const next = rowScrollLeft({
      chipLeft: chip.offsetLeft - row.offsetLeft,
      chipWidth: chip.offsetWidth,
      scrollLeft: row.scrollLeft,
      clientWidth: row.clientWidth,
      scrollWidth: row.scrollWidth,
      gap,
    });
    if (next !== row.scrollLeft) row.scrollLeft = next;
  }, [value, joined]);
  return (
    <fieldset
      ref={rowRef}
      className={cx(
        "m-0 min-w-0 p-0",
        joined
          ? "box-border flex w-full divide-x divide-wall rounded-md border border-wall bg-surface"
          : // One row that scrolls sideways under 1024 px, bleeding into the
            // page gutter (16 px, 24 px from 768 px); from 1024 px it wraps.
            "-mx-4 flex gap-2 overflow-x-auto overscroll-x-contain border-0 px-4 py-1 [scrollbar-width:none] md:-mx-6 md:px-6 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0",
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
            : "h-11 flex-none gap-2 whitespace-nowrap rounded-md border border-wall px-3",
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
              <Label item={item} selected={selected} spoken />
            </span>
          );
        }
        return item.href ? (
          <Link
            key={item.value}
            href={item.href as Route}
            aria-current={selected ? "true" : undefined}
            aria-label={spokenName(item)}
            className={classes}
          >
            <Label item={item} selected={selected} />
          </Link>
        ) : (
          <button
            key={item.value}
            type="button"
            aria-pressed={selected}
            aria-label={spokenName(item)}
            onClick={() => onChange?.(item.value)}
            className={classes}
          >
            <Label item={item} selected={selected} />
          </button>
        );
      })}
    </fieldset>
  );
}

/** The name a link or button is read by when its count has a spoken form: "M3, 18 items". */
function spokenName(item: ChoiceItem): string | undefined {
  return item.detail && item.detailLabel
    ? `${item.spokenLabel ?? item.label}, ${item.detailLabel}`
    : undefined;
}

/**
 * The label, and a quieter detail after it. A link or button is named by
 * `spokenName`; a static span (no role to name) carries the spoken form as
 * hidden text instead (`spoken`).
 */
function Label({
  item,
  selected,
  spoken = false,
}: {
  item: ChoiceItem;
  selected: boolean;
  spoken?: boolean;
}) {
  if (!item.detail) return <>{item.label}</>;
  return (
    <>
      <span>{item.label}</span>
      <span
        aria-hidden={item.detailLabel ? "true" : undefined}
        className={cx(
          "type-small",
          selected ? "text-on-inverse" : "text-muted",
        )}
      >
        {item.detail}
      </span>
      {spoken && item.detailLabel && (
        <span className="sr-only">, {item.detailLabel}</span>
      )}
    </>
  );
}
