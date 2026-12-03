import type { LucideIcon } from "lucide-react";
import type { ComponentPropsWithoutRef } from "react";
import { cx } from "./cx";
import { Icon } from "./icon";
import { type LinkNavigation, Pressable } from "./pressable";

type IconButtonOwnProps = {
  icon: LucideIcon;
  /** The accessible name. Required: there is no visible text. */
  label: string;
  /** Icon size; 24 by default. */
  iconSize?: 24 | 20;
};

export type IconButtonProps = IconButtonOwnProps &
  (
    | ({ href: string; disabled?: boolean } & LinkNavigation &
        Omit<ComponentPropsWithoutRef<"a">, "href" | "aria-label">)
    | ({ href?: undefined } & Omit<
        ComponentPropsWithoutRef<"button">,
        "aria-label"
      >)
  );

/** A 44 x 44 icon-only button or link. Its name comes from `label`. */
export function IconButton(props: IconButtonProps) {
  const { icon, label, iconSize = 24, className, ...rest } = props;
  return (
    <Pressable
      {...(rest as object)}
      aria-label={label}
      className={cx(
        "inline-flex size-11 flex-none items-center justify-center rounded-md border-0 bg-transparent text-ink active:bg-surface-2 disabled:cursor-not-allowed disabled:text-muted aria-disabled:cursor-not-allowed aria-disabled:text-muted",
        className,
      )}
    >
      <Icon icon={icon} size={iconSize} />
    </Pressable>
  );
}
