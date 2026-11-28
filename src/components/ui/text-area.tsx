import type { ComponentPropsWithoutRef } from "react";
import { useId } from "react";
import { cx } from "./cx";
import {
  controlClasses,
  describedBy,
  type FieldChrome,
  FieldFrame,
} from "./field";

export type TextAreaProps = FieldChrome &
  Omit<ComponentPropsWithoutRef<"textarea">, "id"> & {
    mono?: boolean;
    wrapperClassName?: string;
  };

/** A multi-line text input, at least 96 px tall, wired like TextField. */
export function TextArea({
  label,
  help,
  error,
  mono = false,
  wrapperClassName,
  className,
  rows = 4,
  ...rest
}: TextAreaProps) {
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
      <textarea
        {...rest}
        id={id}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, { help, error })}
        className={cx(
          controlClasses(Boolean(error), mono),
          "min-h-24 resize-y py-3",
          className,
        )}
      />
    </FieldFrame>
  );
}
