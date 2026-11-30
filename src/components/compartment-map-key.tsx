import { StockGlyph } from "@/components/ui";
import { cx } from "@/components/ui/cx";

const SWATCH =
  "box-border flex size-6 flex-none items-center justify-center border border-wall";

/**
 * The key under a compartment map: one 24 px swatch per cell state, with its
 * word. A used cell names what it holds (size, name, quantity), so in stock
 * needs no entry: Low and Out are the marks a cell adds to its words.
 */
export function CompartmentMapKey({
  className,
  run = false,
  free = false,
}: {
  className?: string;
  /**
   * The key of the run's map (adding a run): "In this run", an ink square, in
   * place of "Selected", because nothing is selected there.
   */
  run?: boolean;
  /**
   * The key of a bin grid: "Free unit", a dashed square, after the others. It
   * also covers a free half or quarter.
   */
  free?: boolean;
}) {
  return (
    <ul
      aria-label="Key"
      className={cx(
        "type-caption m-0 flex list-none flex-wrap gap-x-4 gap-y-2 p-0 text-ink",
        className,
      )}
    >
      <li className="flex items-center gap-2">
        <span className={cx(SWATCH, "bg-surface")} aria-hidden="true" />
        Empty
      </li>
      <li className="flex items-center gap-2">
        <span
          className={cx(SWATCH, "bg-warn-fill text-on-warn-fill")}
          aria-hidden="true"
        >
          <StockGlyph state="low" size={20} tone="current" />
        </span>
        Low
      </li>
      <li className="flex items-center gap-2">
        <span className={cx(SWATCH, "bg-surface")} aria-hidden="true">
          <StockGlyph state="out" size={20} />
        </span>
        Out
      </li>
      {run ? (
        <li className="flex items-center gap-2">
          <span
            className={cx(SWATCH, "border-2 border-on-inverse bg-inverse")}
            aria-hidden="true"
          />
          In this run
        </li>
      ) : (
        <li className="flex items-center gap-2">
          <span
            className={cx(SWATCH, "bg-accent text-on-accent")}
            aria-hidden="true"
          />
          Selected
        </li>
      )}
      {free && (
        <li className="flex items-center gap-2">
          <span className={cx(SWATCH, "bg-bg p-1")} aria-hidden="true">
            <span className="block size-full border border-muted border-dashed" />
          </span>
          Free unit
        </li>
      )}
    </ul>
  );
}
