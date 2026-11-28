import { cx } from "./cx";

export type QtyProps = {
  value: number;
  /** Unit word shown after the number in the body face, for example "pcs". */
  unit?: string;
  /** sm 16 px (tables, chips of counts), md 24 px (rows, stepper), xl 48 px (detail, scan result). */
  size?: "sm" | "md" | "xl";
  /**
   * Reserve this many characters and right-align, so glyphs and numbers form
   * one column down a list (3 for quantities up to 999).
   */
  minChars?: number;
  className?: string;
};

const SIZE_CLASS = {
  sm: "type-qty-sm",
  md: "type-qty",
  xl: "type-qty-xl",
} as const;

/** A quantity in the Martian Mono quantity role. Never coloured: glyph and chip carry the state. */
export function Qty({
  value,
  unit,
  size = "md",
  minChars,
  className,
}: QtyProps) {
  return (
    <span
      className={cx("inline-flex items-baseline gap-1 text-ink", className)}
    >
      <span
        className={SIZE_CLASS[size]}
        style={
          minChars
            ? { minWidth: `${minChars}ch`, textAlign: "right" }
            : undefined
        }
      >
        {value}
      </span>
      {unit && <span className="type-small text-muted">{unit}</span>}
    </span>
  );
}
