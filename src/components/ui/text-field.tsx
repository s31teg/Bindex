import type { ComponentPropsWithoutRef } from "react";
import { useId } from "react";
import { cx } from "./cx";
import {
  controlClasses,
  describedBy,
  type FieldChrome,
  FieldFrame,
} from "./field";

export type TextFieldProps = FieldChrome &
  Omit<ComponentPropsWithoutRef<"input">, "id"> & {
    /** Martian Mono at width 75, 16 px: for specs and codes. */
    mono?: boolean;
    /** Class for the outer wrapper (the input takes no extra class). */
    wrapperClassName?: string;
  };

/** A 48 px text input with a label above and help or an error below. */
export function TextField({
  label,
  help,
  error,
  mono = false,
  wrapperClassName,
  className,
  type = "text",
  ...rest
}: TextFieldProps) {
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
      <input
        {...rest}
        // Return goes to the next field; the last field of a form says "done" or "go".
        enterKeyHint={rest.enterKeyHint ?? "next"}
        id={id}
        type={type}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, { help, error })}
        className={cx(controlClasses(Boolean(error), mono), "h-12", className)}
      />
    </FieldFrame>
  );
}
