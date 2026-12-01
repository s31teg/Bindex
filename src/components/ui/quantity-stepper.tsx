"use client";

import { Minus, Plus } from "lucide-react";
import { useId, useState } from "react";
import { cx } from "./cx";
import { Icon } from "./icon";
import {
  canMove,
  clampQuantity,
  keyDelta,
  MIN_QUANTITY,
  readDraft,
} from "./quantity-stepper-logic";
import { VisuallyHidden } from "./visually-hidden";

export type QuantityStepperProps = {
  /** Controlled value. Pair with onChange. */
  value?: number;
  /** Initial value when uncontrolled. */
  defaultValue?: number;
  onChange?: (value: number) => void;
  /** Accessible label of the numeric input. */
  label?: string;
  /** Form field name of the numeric input. */
  name?: string;
  /** What the minus and plus buttons add and remove. */
  step?: number;
  /**
   * What a screen reader hears on the minus and plus buttons. Defaults to
   * "Remove 1" and "Add 1"; give both when two steppers share a screen, so the
   * buttons say which number they change ("Fewer copies", "More copies").
   */
  stepLabels?: { down: string; up: string };
  /** Upper bound; unbounded when omitted. */
  max?: number;
  /**
   * Given, a typed number above `max` is kept as typed instead of clamped:
   * the input is `aria-invalid`, `onChange` is not called with a clamped value,
   * and this is called with true (false once the number is back in range or
   * the field is left). Without it the stepper clamps, as it always did.
   */
  onOverMax?: (over: boolean) => void;
  disabled?: boolean;
  className?: string;
};

const clean = clampQuantity;

/**
 * A 52 px stepper: minus, a numeric input in the quantity role (a spinbutton:
 * Arrow Up and Down change it by one step, Page Up and Page Down by ten), plus.
 * The value never goes below 0. At 0 the minus button turns aria-disabled
 * rather than disabled, so a keyboard user who removes the last item keeps
 * focus on it; the same holds for plus at `max`. Works controlled
 * (value + onChange) or uncontrolled (defaultValue, optional onChange).
 */
export function QuantityStepper({
  value,
  defaultValue = 0,
  onChange,
  label = "Quantity",
  name,
  step = 1,
  stepLabels,
  max = Number.MAX_SAFE_INTEGER,
  onOverMax,
  disabled = false,
  className,
}: QuantityStepperProps) {
  const id = useId();
  const [inner, setInner] = useState(() => clean(defaultValue, max));
  // While typing, the input shows what was typed (it may be empty).
  const [draft, setDraft] = useState<string | null>(null);
  // Only with `onOverMax`: the typed number is above `max` and is being kept as typed.
  const [over, setOver] = useState(false);
  const controlled = value !== undefined;
  const current = clean(controlled ? value : inner, max);

  function commit(next: number) {
    const n = clean(next, max);
    if (!controlled) setInner(n);
    onChange?.(n);
  }

  const atMin = !canMove(current, -1, max);
  const atMax = !canMove(current, 1, max);

  function clearOver() {
    if (!over) return;
    setOver(false);
    onOverMax?.(false);
  }

  function press(delta: number) {
    if (!canMove(current, delta, max)) return;
    setDraft(null);
    clearOver();
    commit(current + delta);
  }

  const button =
    "flex h-[50px] w-13 flex-none items-center justify-center bg-surface text-ink active:bg-surface-2 disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-muted aria-disabled:cursor-not-allowed aria-disabled:bg-surface-2 aria-disabled:text-muted focus-visible:outline-offset-[-2px]";

  return (
    <div
      data-stepper=""
      className={cx(
        "box-border flex h-13 w-full flex-none items-stretch overflow-hidden rounded-md border border-wall bg-surface has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-focus",
        className,
      )}
    >
      <button
        type="button"
        aria-label={stepLabels?.down ?? `Remove ${step}`}
        disabled={disabled}
        aria-disabled={atMin ? "true" : undefined}
        onClick={() => press(-step)}
        className={cx(button, "border-r border-wall")}
      >
        <Icon icon={Minus} />
      </button>
      <VisuallyHidden>
        <label htmlFor={id}>{label}</label>
      </VisuallyHidden>
      <input
        id={id}
        name={name}
        type="text"
        role="spinbutton"
        aria-valuemin={MIN_QUANTITY}
        aria-valuemax={max === Number.MAX_SAFE_INTEGER ? undefined : max}
        aria-valuenow={current}
        aria-invalid={over || undefined}
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        disabled={disabled}
        value={draft ?? String(current)}
        onChange={(event) => {
          const typed = readDraft(
            event.target.value,
            max,
            onOverMax !== undefined,
          );
          setDraft(typed.draft);
          const nowOver = typed.over === true;
          if (onOverMax && nowOver !== over) {
            setOver(nowOver);
            onOverMax(nowOver);
          }
          if (typed.value !== null) commit(typed.value);
        }}
        onKeyDown={(event) => {
          const delta = keyDelta(event.key, step);
          if (delta === null) return;
          event.preventDefault();
          press(delta);
        }}
        onBlur={() => {
          setDraft(null);
          clearOver();
        }}
        onFocus={(event) => event.target.select()}
        className="type-qty h-[50px] min-w-0 flex-1 bg-transparent p-0 text-center text-ink outline-none disabled:text-muted"
      />
      <button
        type="button"
        aria-label={stepLabels?.up ?? `Add ${step}`}
        disabled={disabled}
        aria-disabled={atMax ? "true" : undefined}
        onClick={() => press(step)}
        className={cx(button, "border-l border-wall")}
      >
        <Icon icon={Plus} />
      </button>
    </div>
  );
}
