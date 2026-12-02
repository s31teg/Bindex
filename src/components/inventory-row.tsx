import { Chip, Qty, StockGlyph } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import { type StockState, stockState } from "@/lib/stock-state";
import { PartPicture, PictureRoom } from "./part-picture";
import { PhotoFrame } from "./photo-frame";
import { RowMarker } from "./row-list";

export type InventoryRowProps = {
  /** The item's page. The whole row is this one link. Give this or `onSelect`. */
  href?: string;
  /**
   * A choice instead of a link (the scanner's "Which item is this?"): the whole
   * row is one `<button type="button">` with the same layout and name.
   */
  onSelect?: () => void;
  /** One more small line under the second one, for a reason ("The barcode is in its photo."). */
  note?: string;
  name: string;
  kind: "part" | "tool";
  /** Spec in the mono face, for example "M3×5×4". Parts only. */
  spec?: string | null;
  material?: string | null;
  /** The owner's chosen picture, or null: Bindex decides. Always given, so a screen cannot forget it. */
  pictureChoice: PictureChoice | null;
  /**
   * Where it lives. A part shows it as a location chip in its canonical form
   * ("Box 01 / B2"); a tool shows its path as a muted line.
   */
  location?: string | null;
  /** How many other places hold it too: "Box 01 / B2 +1". */
  morePlaces?: number;
  quantity: number;
  /** The minimum in force; with `quantity` it decides low and out. */
  min?: number | null;
  /** The minimum is the default minimum: the low chip says "default" in place of "min". */
  minByDefault?: boolean;
  /** Overrides the state worked out from quantity and minimum. */
  state?: StockState;
  /** The current or selected row: tint, 8 px marker and aria-current. */
  selected?: boolean;
  /** Shows the 48 px photo frame; give the image URL or null for the placeholder. */
  photo?: { src: string | null } | null;
  /**
   * A part Bindex can draw shows its picture, 40 px square, before the name.
   * Set this when other rows of the same list have a picture: a row with none
   * then keeps the 40 px as an empty space, so every name starts at the same
   * place. Alone, a row with no picture reserves nothing.
   */
  alignPictures?: boolean;
  className?: string;
};

/** The picture's slot in a phone row, in CSS pixels. */
export const ROW_PICTURE_PX = 40;
/** In a row that shows a photo frame (a scan's matches) the picture takes the frame's 48 px. */
const PHOTO_ROW_PICTURE_PX = 48;

/**
 * A tool's path on one line: the drawer or shelf it is in (the last step) stays
 * whole, and the steps before it are what gets cut. The text a screen reader
 * hears is the whole path.
 */
function ToolPlace({ path, morePlaces }: { path: string; morePlaces: number }) {
  const steps = path.split(" / ").filter(Boolean);
  const last = steps.pop() ?? "";
  const more = morePlaces > 0 ? ` +${morePlaces}` : "";
  return (
    <span className="type-small flex min-w-0 text-muted">
      {steps.length > 0 && (
        <span className="min-w-0 truncate">{steps.join(" / ")}</span>
      )}
      {steps.length > 0 && (
        <span className="flex-none whitespace-pre"> / </span>
      )}
      <span className="flex-none whitespace-nowrap">
        {last}
        {more}
      </span>
    </span>
  );
}

/**
 * One inventory row, at least 80 px tall: a single link with the stock-state
 * glyph and quantity at the right, the LOW or OUT chip under them (that column
 * never shrinks), the name and a second line in the middle. The name is one
 * line: the material after it ("Heat-set insert · Brass") is cut first. The
 * second line wraps instead of overlapping the column at the right: the spec is
 * never cut, and on a narrow row the place chip drops under it and, if it is
 * still too wide, truncates its text (its "+1" never). A tool's path keeps its
 * drawer whole. An item in several places shows "+1" after its main one. Chips
 * inside are static, never links. A part Bindex can draw has its picture
 * before the name (see `alignPictures`).
 * Render it inside RowList as an `li`.
 */
export function InventoryRow({
  href,
  onSelect,
  note,
  name,
  kind,
  spec,
  material,
  pictureChoice,
  location,
  morePlaces = 0,
  quantity,
  min,
  minByDefault = false,
  state,
  selected = false,
  photo,
  alignPictures = false,
  className,
}: InventoryRowProps) {
  const current = state ?? stockState(quantity, min);
  const picturePx = photo ? PHOTO_ROW_PICTURE_PX : ROW_PICTURE_PX;
  const slot = { width: picturePx, height: picturePx };
  return (
    <li className="m-0 flex">
      <Pressable
        {...(href !== undefined ? { href } : { onClick: onSelect })}
        aria-current={selected ? "true" : undefined}
        className={cx(
          "relative box-border flex min-h-20 min-w-0 flex-1 items-center gap-3 px-4 py-3 text-ink no-underline focus-visible:outline-offset-[-2px] active:bg-surface-2",
          selected ? "bg-accent-quiet" : "bg-surface",
          className,
        )}
      >
        {selected && <RowMarker />}
        <PartPicture
          name={name}
          spec={spec}
          material={material}
          kind={kind}
          pictureChoice={pictureChoice}
          slot={slot}
          shownAs={slot}
          fallback={
            photo ? (
              <PhotoFrame
                src={photo.src}
                alt=""
                size={48}
                className="flex-none"
              />
            ) : (
              alignPictures && <PictureRoom />
            )
          }
        />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="type-body-strong max-w-full min-w-0 flex-none truncate">
              {name}
            </span>
            {kind === "part" && material && (
              <span className="type-small min-w-0 truncate text-muted">
                · {material}
              </span>
            )}
          </span>
          {kind === "part" ? (
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              {spec && (
                <span className="type-spec max-w-full text-muted [overflow-wrap:anywhere]">
                  {spec}
                </span>
              )}
              {location && (
                <Chip kind="location" className="max-w-full">
                  <span className="min-w-0 truncate">{location}</span>
                  {morePlaces > 0 && (
                    <span className="flex-none whitespace-pre">{` +${morePlaces}`}</span>
                  )}
                </Chip>
              )}
            </span>
          ) : (
            <ToolPlace path={location ?? ""} morePlaces={morePlaces} />
          )}
          {note && <span className="type-small text-muted">{note}</span>}
        </span>
        <span className="flex flex-none flex-col items-end gap-1 self-stretch">
          <span className="flex items-center gap-2">
            <StockGlyph state={current} size={20} />
            <Qty value={quantity} minChars={3} />
          </span>
          {current === "low" && (
            <Chip kind="low" min={min ?? undefined} byDefault={minByDefault} />
          )}
          {current === "out" && <Chip kind="out" />}
        </span>
      </Pressable>
    </li>
  );
}
