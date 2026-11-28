import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "./cx";
import { Icon } from "./icon";

/** Internal: the label, help and error wiring shared by TextField, TextArea and Select. */
export type FieldChrome = {
  label: string;
  /** Short help below the control, linked with aria-describedby. */
  help?: ReactNode;
  /** Error message; sets aria-invalid and replaces the help text. */
  error?: ReactNode;
};

export function describedBy(
  id: string,
  { help, error }: Pick<FieldChrome, "help" | "error">,
): string | undefined {
  if (error) return `${id}-error`;
  if (help) return `${id}-help`;
  return undefined;
}

export function FieldFrame({
  id,
  label,
  help,
  error,
  disabled,
  className,
  children,
}: FieldChrome & {
  id: string;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cx("flex w-full flex-col gap-2", className)}>
      <label
        htmlFor={id}
        className={cx(
          "type-small-strong",
          disabled ? "text-muted" : "text-ink",
        )}
      >
        {label}
      </label>
      {children}
      {error ? (
        <p
          id={`${id}-error`}
          className="type-caption flex items-center gap-1 font-semibold text-danger-text"
        >
          <Icon icon={TriangleAlert} size={16} />
          {error}
        </p>
      ) : help ? (
        <p id={`${id}-help`} className="type-caption text-muted">
          {help}
        </p>
      ) : null}
    </div>
  );
}

/** Shared control classes. The error state swaps the 1 px wall border for 2 px danger. */
export function controlClasses(invalid: boolean, mono: boolean): string {
  return cx(
    "box-border w-full rounded-md bg-surface text-ink disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-muted",
    mono
      ? "text-[16px] leading-6 font-normal [font-stretch:75%] [font-variant-numeric:tabular-nums] font-mono"
      : "type-body",
    invalid
      ? "border-2 border-danger-text px-[11px]"
      : "border border-wall px-3",
  );
}
