import { StockGlyph } from "@/components/ui";
import { cx } from "@/components/ui/cx";

const SWATCH =
  "box-border flex size-6 flex-none items-center justify-center border border-wall";

/** The key under a compartment map: one 24 px swatch per cell state, with its word. */
export function CompartmentMapKey({ className }: { className?: string }) {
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
        <span className={cx(SWATCH, "bg-surface")} aria-hidden="true">
          <StockGlyph state="ok" size={20} />
        </span>
        Occupied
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
      <li className="flex items-center gap-2">
        <span
          className={cx(SWATCH, "bg-accent text-on-accent")}
          aria-hidden="true"
        />
        Selected
      </li>
    </ul>
  );
}
