import type { StockState } from "@/lib/stock-state";
import { cx } from "./cx";

export type StockGlyphProps = {
  /** "ok" solid module, "low" outlined module, "out" empty bin. */
  state: StockState;
  /** 20 or 24 px; both land on whole pixels (2 px and 3 px units). */
  size?: 20 | 24;
  /** Replaces the default text alternative ("In stock", "Low stock", "Out of stock"). */
  label?: string;
  /**
   * "state" (default) uses the state colours. "current" draws everything in
   * currentColor, for glyphs sitting on a coloured fill such as a selected cell.
   */
  tone?: "state" | "current";
  className?: string;
};

const LABELS: Record<StockState, string> = {
  ok: "In stock",
  low: "Low stock",
  out: "Out of stock",
};

const BIN = "M0 0H60V180H180V90H240V240H0Z";

/**
 * The mark as stock state: solid module = in stock, outlined = low, empty bin
 * = out. Always put it next to the quantity, with the chip for low and out.
 * The 20 px glyph is the mark at 16 px (2 px units) centred in a 20 px box;
 * the outline is 1 px at both sizes.
 */
export function StockGlyph({
  state,
  size = 20,
  label,
  tone = "state",
  className,
}: StockGlyphProps) {
  const current = tone === "current";
  const binFill = current
    ? "fill-current"
    : state === "out"
      ? "fill-danger-text"
      : "fill-ink";
  // 1 px outline: 15 units at 20 px (15 units per px), 10 units at 24 px (30 per 3 px).
  const inset = size === 20 ? 15 : 10;
  const outer = "M90 90H150V150H90Z";
  const inner = `M${90 + inset} ${90 + inset}V${150 - inset}H${150 - inset}V${90 + inset}Z`;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox={size === 20 ? "-30 -30 300 300" : "0 0 240 240"}
      role="img"
      aria-label={label ?? LABELS[state]}
      className={cx("block flex-none", className)}
    >
      <path className={binFill} d={BIN} />
      {state === "ok" && (
        <rect
          className={current ? "fill-current" : "fill-ok-glyph"}
          x="90"
          y="90"
          width="60"
          height="60"
        />
      )}
      {state === "low" && (
        <path
          className={current ? "fill-current" : "fill-ink"}
          fillRule="evenodd"
          d={`${outer} ${inner}`}
        />
      )}
    </svg>
  );
}
