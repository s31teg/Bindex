import { cx } from "./cx";

export type MarkProps = {
  /** Rendered height and width in px. */
  size?: number;
  /** Accessible name. The mark is decorative when omitted. */
  label?: string;
  className?: string;
};

/**
 * The Bindex mark: an open bin with one module. The bin takes the ink token
 * and the module Index Blue (the accent token), so it adapts to the theme.
 * The module is always blue: the one sanctioned non-functional use of the
 * accent. Geometry is frozen (design/brand/mark.svg).
 */
export function Mark({ size = 32, label, className }: MarkProps) {
  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: the name comes from aria-label, or the mark is aria-hidden
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 240 240"
      width={size}
      height={size}
      className={cx("block flex-none", className)}
      {...(label
        ? { role: "img", "aria-label": label }
        : { "aria-hidden": true })}
    >
      <path className="fill-ink" d="M0 0H60V180H180V90H240V240H0Z" />
      <rect className="fill-accent" x="90" y="90" width="60" height="60" />
    </svg>
  );
}
