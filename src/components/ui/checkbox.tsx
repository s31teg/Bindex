import { Check } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cx } from "./cx";
import { Icon } from "./icon";

export type CheckboxProps = Omit<
  ComponentPropsWithoutRef<"input">,
  "type" | "children"
> & {
  /** The label text; the whole label row (at least 44 px tall) is the hit area. */
  children: ReactNode;
};

/**
 * A custom checkbox: 20 px box with a 1 px wall border; checked it fills with
 * ink and shows an on-inverse tick. It is a real input inside a label, so
 * clicking the text toggles it. Use in forms that have a Save.
 */
export function Checkbox({ children, className, ...rest }: CheckboxProps) {
  return (
    <label
      className={cx(
        "type-body flex min-h-11 cursor-pointer items-center gap-3 has-[:disabled]:cursor-not-allowed has-[:disabled]:text-muted",
        className,
      )}
    >
      <span className="relative block size-5 flex-none">
        <input
          {...rest}
          type="checkbox"
          className="peer m-0 block size-5 cursor-[inherit] appearance-none rounded-sm border border-wall bg-surface checked:border-inverse checked:bg-inverse disabled:border-line disabled:bg-surface-2 disabled:checked:bg-muted"
        />
        <Icon
          icon={Check}
          size={16}
          className="pointer-events-none absolute top-0.5 left-0.5 hidden text-on-inverse peer-checked:block"
        />
      </span>
      {children}
    </label>
  );
}
