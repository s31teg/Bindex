"use client";

import { cx } from "./cx";

export type QuickAmountsProps = {
  /** Signed amounts, for example [-5, -1, 1, 10, 50]. Parts: −5 −1 +1 +10 +50; tools: −1 +1. */
  amounts: readonly number[];
  /** Called with the chosen signed amount. */
  onSelect?: (amount: number) => void;
  /** Quantity on hand; an amount that would take it below 0 is disabled. */
  current?: number;
  /** Accessible name of the group. */
  label?: string;
  className?: string;
};

/** Formats an amount with a true minus sign: -5 becomes "−5", 20 becomes "+20". */
export function formatAmount(amount: number): string {
  return amount < 0 ? `−${Math.abs(amount)}` : `+${amount}`;
}

/**
 * Whether an amount would take the quantity on hand below 0. Blocked amounts
 * are aria-disabled (focusable, inert), never `disabled`, so pressing −5 and
 * leaving the quantity too low for another −5 does not drop keyboard focus.
 */
export function isBlocked(amount: number, current?: number): boolean {
  return current !== undefined && current + amount < 0;
}

/** A row of 44 px signed-amount buttons in the mono face. */
export function QuickAmounts({
  amounts,
  onSelect,
  current,
  label = "Quick amounts",
  className,
}: QuickAmountsProps) {
  return (
    <fieldset
      className={cx("m-0 grid w-full min-w-0 gap-2 border-0 p-0", className)}
      style={{
        gridTemplateColumns: `repeat(${amounts.length}, minmax(0, 1fr))`,
      }}
    >
      <legend className="sr-only">{label}</legend>
      {amounts.map((amount) => (
        <button
          key={amount}
          type="button"
          aria-disabled={isBlocked(amount, current) ? "true" : undefined}
          onClick={() => {
            if (!isBlocked(amount, current)) onSelect?.(amount);
          }}
          className="box-border h-11 min-w-11 rounded-md border border-wall bg-surface p-0 font-mono text-[16px] leading-5 font-bold text-ink [font-stretch:75%] [font-variant-numeric:tabular-nums] active:bg-surface-2 aria-disabled:cursor-not-allowed aria-disabled:border-surface-2 aria-disabled:bg-surface-2 aria-disabled:text-muted"
        >
          {formatAmount(amount)}
        </button>
      ))}
    </fieldset>
  );
}
