"use client";

import { useId, useState } from "react";
import { cx } from "./cx";

export type ToggleProps = {
  /** The visible label, also the switch's accessible name. */
  label: string;
  /** Controlled state. Pair with onCheckedChange. */
  checked?: boolean;
  /** Initial state when uncontrolled. */
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** Submits "on" under this name when checked, so it works inside a form. */
  name?: string;
  disabled?: boolean;
  /**
   * Looks disabled and ignores the press, but is not natively disabled, so a
   * keyboard user who pressed it keeps focus while a save runs.
   */
  busy?: boolean;
  className?: string;
};

/**
 * The track and knob classes for each of the four states, chosen outright
 * (not layered) so a disabled switch never inherits the enabled colours:
 *
 * - on: ink track, on-inverse knob, right
 * - off: surface track with a muted border, muted knob, left
 * - disabled and on: a filled muted track with a surface knob, right (the
 *   filled track and the knob's side say "on" without colour)
 * - disabled and off: surface-2 track with a muted border, muted knob, left
 */
export function toggleClasses(on: boolean, disabled: boolean) {
  if (on) {
    return {
      track: disabled
        ? "justify-end border-muted bg-muted"
        : "justify-end border-inverse bg-inverse",
      knob: disabled ? "bg-surface" : "bg-on-inverse",
    };
  }
  return {
    track: disabled
      ? "justify-start border-muted bg-surface-2"
      : "justify-start border-muted bg-surface",
    knob: "bg-muted",
  };
}

/**
 * What pressing the switch does: report the opposite of the current state, and
 * remember it only when the switch is uncontrolled (a controlled one waits for
 * its owner to pass the new value back).
 */
export function flipToggle(
  on: boolean,
  controlled: boolean,
  remember: (next: boolean) => void,
  onCheckedChange?: (next: boolean) => void,
): boolean {
  const next = !on;
  if (!controlled) remember(next);
  onCheckedChange?.(next);
  return next;
}

/**
 * A switch (role="switch"): a 44 x 24 track with a square knob. Toggles
 * apply immediately; use a Checkbox in a form that has a Save.
 */
export function Toggle({
  label,
  checked,
  defaultChecked = false,
  onCheckedChange,
  name,
  disabled = false,
  busy = false,
  className,
}: ToggleProps) {
  const labelId = useId();
  const [inner, setInner] = useState(defaultChecked);
  const on = checked ?? inner;

  function flip() {
    if (busy) return;
    flipToggle(on, checked !== undefined, setInner, onCheckedChange);
  }

  const tone = toggleClasses(on, disabled || busy);
  return (
    <div
      className={cx(
        "flex min-h-13 w-full items-center justify-between gap-4",
        className,
      )}
    >
      <span
        id={labelId}
        className={cx(
          "type-body",
          disabled || busy ? "text-muted" : "text-ink",
        )}
      >
        {label}
      </span>
      {name && on && <input type="hidden" name={name} value="on" />}
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={labelId}
        disabled={disabled}
        aria-disabled={busy || undefined}
        onClick={flip}
        className="flex h-11 w-13 flex-none items-center justify-center border-0 bg-transparent p-0 disabled:cursor-not-allowed aria-disabled:cursor-not-allowed"
      >
        <span
          className={cx(
            "box-border flex h-6 w-11 rounded-md border p-0.5",
            tone.track,
          )}
        >
          <span className={cx("block size-[18px] rounded-sm", tone.knob)} />
        </span>
      </button>
    </div>
  );
}
