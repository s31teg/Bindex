import type { LucideIcon } from "lucide-react";
import type { ComponentPropsWithoutRef, MouseEvent } from "react";
import { cx } from "./cx";
import { Icon } from "./icon";
import { type LinkNavigation, Pressable } from "./pressable";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "danger"
  | "danger-ghost";

type ButtonOwnProps = {
  /** One primary per screen. Danger only confirms a destructive action. */
  variant?: ButtonVariant;
  /** "md" is 44 px; "lg" is 52 px for action bars and sheets; "xl" is 80 px, only for "Take photo" (size.takePhoto). */
  size?: "md" | "lg" | "xl";
  /** A 20 px leading icon. */
  icon?: LucideIcon;
  /**
   * Shows the progress word instead of the children and stops presses. A busy
   * button is aria-disabled with its clicks ignored, not natively disabled, so
   * a keyboard user who pressed it keeps focus while it works. (A link has no
   * such state: it is disabled as before.)
   */
  busy?: boolean;
  /**
   * Ignores the press and looks disabled, like `busy`, but keeps the label and
   * shows no progress: for a button that waits while another action runs. Not
   * natively disabled, so focus stays. (A link is disabled as before.)
   */
  held?: boolean;
  /** The progress word, for example "Printing…". Defaults to the children. */
  busyLabel?: string;
  /** Stretch to the container width. */
  block?: boolean;
  /**
   * Lets the words take more than one line, for a label that holds a name the
   * owner chose (a long place): the height is at least the size's, never less,
   * and a word longer than the button breaks instead of leaving it. A ghost
   * (link-style) button's words start at the left, as the text around it does;
   * any other variant's wrapped words stay centred.
   */
  wrap?: boolean;
};

export type ButtonProps = ButtonOwnProps &
  (
    | ({ href: string; disabled?: boolean } & LinkNavigation &
        Omit<ComponentPropsWithoutRef<"a">, "href">)
    | ({ href?: undefined } & ComponentPropsWithoutRef<"button">)
  );

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    "border-accent bg-accent text-on-accent active:border-inverse active:bg-inverse active:text-on-inverse",
  secondary: "border-wall bg-surface text-ink active:bg-surface-2",
  ghost: "border-transparent bg-transparent text-ink active:bg-surface-2",
  danger:
    "border-danger-fill bg-danger-fill text-on-danger-fill active:border-inverse active:bg-inverse active:text-on-inverse",
  "danger-ghost":
    "border-transparent bg-transparent text-danger-text active:bg-surface-2",
};

const DISABLED =
  "disabled:cursor-not-allowed disabled:border-surface-2 disabled:bg-surface-2 disabled:text-muted aria-disabled:cursor-not-allowed aria-disabled:border-surface-2 aria-disabled:bg-surface-2 aria-disabled:text-muted";

/**
 * Button in five variants and three heights. Renders a real <button>, or an
 * <a> when given an href. `disabled` sets the native disabled state. `busy`
 * on a button sets aria-disabled and ignores the press (so focus stays on
 * it); on a link it disables it.
 */
export function Button(props: ButtonProps) {
  const {
    variant = "secondary",
    size = "md",
    icon,
    busy = false,
    held = false,
    busyLabel,
    block = false,
    wrap = false,
    className,
    children,
    ...rest
  } = props;
  const isLink = rest.href !== undefined;
  // Busy: stay focusable and refuse the press (a click also covers Enter, Space
  // and a form's implicit submit).
  const waits = busy || held;
  const holdsFocus = waits && !rest.disabled && !isLink;
  const disabled = Boolean(rest.disabled) || (waits && isLink);
  const startAligned =
    wrap && (variant === "ghost" || variant === "danger-ghost");
  const classes = cx(
    // A wrapped link-style button's words and icon sit at the left (justify-start); every other button is centred, in the order it always was.
    startAligned
      ? "type-button inline-flex min-w-11 flex-none items-center justify-start gap-2"
      : "type-button inline-flex min-w-11 flex-none items-center justify-center gap-2",
    wrap
      ? startAligned
        ? "max-w-full break-words py-2 text-left whitespace-normal"
        : "max-w-full break-words py-2 text-center whitespace-normal"
      : "whitespace-nowrap",
    "rounded-md border",
    wrap
      ? size === "xl"
        ? "min-h-20 px-5"
        : size === "lg"
          ? "min-h-13 px-5"
          : "min-h-11 px-4"
      : size === "xl"
        ? "h-20 px-5"
        : size === "lg"
          ? "h-13 px-5"
          : "h-11 px-4",
    VARIANT[variant],
    DISABLED,
    block && "w-full",
    className,
  );
  const content = (
    <>
      {icon && <Icon icon={icon} size={20} />}
      {busy && busyLabel ? busyLabel : children}
    </>
  );
  return (
    <Pressable
      {...(rest as object)}
      disabled={disabled}
      {...(holdsFocus
        ? {
            "aria-disabled": true,
            onClick: (event: MouseEvent<HTMLElement>) => event.preventDefault(),
          }
        : {})}
      aria-busy={busy || undefined}
      data-size={size}
      className={classes}
    >
      {content}
    </Pressable>
  );
}
