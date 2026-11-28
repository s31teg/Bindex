import type { LucideIcon } from "lucide-react";
import { cx } from "./cx";

export type IconSize = 24 | 20 | 16;

export type IconProps = {
  /** A lucide-react icon component, for example `Check`. */
  icon: LucideIcon;
  /** 24 by default; 20 in dense rows and buttons; 16 inside messages. */
  size?: IconSize;
  /** Makes the icon meaningful to screen readers. Decorative when omitted. */
  label?: string;
  className?: string;
};

/**
 * A lucide icon with the Bindex treatment: 2 px stroke in a 24 unit box,
 * square caps and miter joins, so strokes end like the square module of the
 * mark. Colour is `currentColor`.
 */
export function Icon({ icon: Glyph, size = 24, label, className }: IconProps) {
  return (
    <Glyph
      size={size}
      strokeWidth={2}
      strokeLinecap="square"
      strokeLinejoin="miter"
      className={cx("block flex-none", className)}
      {...(label
        ? { role: "img", "aria-label": label }
        : { "aria-hidden": true })}
    />
  );
}
