import { ChevronDown } from "lucide-react";
import type { ComponentPropsWithoutRef } from "react";
import { useId } from "react";
import { cx } from "./cx";
import {
  controlClasses,
  describedBy,
  type FieldChrome,
  FieldFrame,
} from "./field";
import { Icon } from "./icon";

export type SelectProps = FieldChrome &
  Omit<ComponentPropsWithoutRef<"select">, "id"> & {
    wrapperClassName?: string;
  };

/**
 * A native select (so iOS shows its picker) with a 20 px chevron over the
 * right edge. Pass <option> elements as children. When disabled, say why in
 * `help`.
 */
export function Select({
  label,
  help,
  error,
  wrapperClassName,
  className,
  children,
  ...rest
}: SelectProps) {
  const id = useId();
  return (
    <FieldFrame
      id={id}
      label={label}
      help={help}
      error={error}
      disabled={rest.disabled}
      className={wrapperClassName}
    >
      <div
        className={cx("relative", rest.disabled ? "text-muted" : "text-ink")}
      >
        <select
          {...rest}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, { help, error })}
          className={cx(
            controlClasses(Boolean(error), false),
            "h-12 appearance-none",
            error ? "pr-[43px]" : "pr-11",
            className,
          )}
        >
          {children}
        </select>
        <span className="pointer-events-none absolute top-3.5 right-3">
          <Icon icon={ChevronDown} size={20} />
        </span>
      </div>
    </FieldFrame>
  );
}
