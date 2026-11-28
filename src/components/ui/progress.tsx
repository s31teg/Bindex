import { cx } from "./cx";

export type ProgressProps = {
  /** Steps counted so far. */
  value: number;
  /** Total steps. */
  max: number;
  /** Accessible name, and the visible title when `title` is not given. */
  label: string;
  /** Visible title at the left, for example "Box 03 · stock check". */
  title?: string;
  /** Replaces the default "18 of 24 counted" text. */
  countText?: string;
  /**
   * Which step is done, in the order the steps are worked through (squares
   * only). Without it the first `value` squares are counted, which is only
   * right when steps are done strictly in order.
   */
  done?: readonly boolean[];
  /** The step being worked on (squares only): drawn accent wherever it sits. */
  current?: number | null;
  className?: string;
};

export type StepState = "counted" | "current" | "todo";

/**
 * The state of each square. With `done` they follow the working order: a
 * skipped step stays "todo", and the accent square is the current step's own
 * position. Without it the first `value` are counted and the next is current.
 */
export function stepStates(
  total: number,
  value: number,
  done?: readonly boolean[],
  current?: number | null,
): StepState[] {
  return Array.from({ length: total }, (_, index) => {
    if (done) {
      if (current === index) return "current";
      return done[index] ? "counted" : "todo";
    }
    if (index < value) return "counted";
    return index === value ? "current" : "todo";
  });
}

/** Up to this many steps draw one square each; above it, one continuous bar. */
export const PROGRESS_SQUARES_MAX = 40;

/**
 * Stock-check progress. Up to 40 steps: one square per step (counted = ink,
 * current = accent, remaining = outlined). More: one continuous 12 px bar.
 * The count is always written out ("18 of 24 counted"), so it reads without
 * colour; role="progressbar" carries aria-valuenow / max.
 */
export function Progress({
  value,
  max,
  label,
  title,
  countText,
  done: steps,
  current,
  className,
}: ProgressProps) {
  const total = Math.max(0, Math.floor(max));
  const done = Math.min(total, Math.max(0, Math.floor(value)));
  const text = countText ?? `${done} of ${total} counted`;
  const states = stepStates(total, done, steps, current);
  return (
    <div className={cx("flex w-full flex-col gap-2 text-ink", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="type-body-strong">{title ?? label}</span>
        <span className="type-code whitespace-nowrap text-muted">{text}</span>
      </div>
      {total <= PROGRESS_SQUARES_MAX ? (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          aria-valuetext={text}
          className="grid gap-0.5"
          style={{
            gridTemplateColumns: `repeat(${Math.max(total, 1)}, minmax(0, 1fr))`,
          }}
        >
          {states.map((state, index) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed-length list of identical squares
              key={index}
              data-step={state}
              className={cx(
                "block h-3 box-border",
                state === "counted" && "bg-inverse",
                state === "current" && "border-y-2 border-ink bg-accent",
                state === "todo" && "border border-muted bg-surface",
              )}
            />
          ))}
        </div>
      ) : (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          aria-valuetext={text}
          className="box-border h-3 border border-muted bg-surface"
        >
          <span
            className="block h-full bg-inverse"
            style={{ width: `${(done / total) * 100}%` }}
          />
        </div>
      )}
    </div>
  );
}
