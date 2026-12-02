"use client";

import { ShoppingCart } from "lucide-react";
import { quickAmounts } from "@/components/inventory/stock-model";
import {
  BottomSheet,
  Button,
  Chip,
  Qty,
  QuickAmounts,
  StockGlyph,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import { type StockState, stockState } from "@/lib/stock-state";
import { PartPicture } from "./part-picture";
import { PhotoFrame } from "./photo-frame";

export type ScanResultProps = {
  /** The item's name, for example "Heat-set insert". */
  name: string;
  /** The spec in the mono face, for example "M3×5×4". */
  spec?: string | null;
  /** With the name, spec and kind, decides whether a picture of the part shows. */
  material?: string | null;
  kind?: "part" | "tool";
  /** The owner's chosen picture, or null: Bindex decides. Always given. */
  pictureChoice: PictureChoice | null;
  /** Shows the 48 px photo frame; give the image URL or null for the placeholder. */
  photo?: { src: string | null } | null;
  /** Quantity on hand. */
  quantity: number;
  /** The minimum in force; with `quantity` it decides low and out. */
  min?: number | null;
  /** The minimum is the default minimum: the low chip says "default" in place of "min". */
  minByDefault?: boolean;
  /** Overrides the state worked out from quantity and minimum. */
  state?: StockState;
  /** The canonical location, for example "Box 01 / B2" (a merged compartment by its range). */
  location: string;
  /** Signed quick amounts, in the item page's order (default −1 −5 −10 +1). */
  amounts?: readonly number[];
  onAmount?: (amount: number) => void;
  /** The item's page: the one primary action, "Open item". */
  openHref: string;
  /** Low and out only: where "Reorder" goes (a link) ... */
  reorderHref?: string;
  /** ... or what it does (a button). With neither, Reorder is left out. */
  onReorder?: () => void;
  className?: string;
};

const DEFAULT_AMOUNTS = quickAmounts("part", null);

/**
 * What a scan found, in the sheet's own layout (not a dialog): the photo,
 * name and spec, then the quantity line (glyph, qty-xl, "left in", the
 * location chip and, for low and out, the LOW · MIN n or OUT chip after it),
 * quick amounts, and the actions. "Open item" is always the primary, last,
 * and fills the row; low and out add a secondary "Reorder" beside it. Low and
 * out are never glyph alone: the chip carries the word.
 */
export function ScanResultPanel({
  name,
  spec,
  material,
  kind,
  pictureChoice,
  photo,
  quantity,
  min,
  minByDefault = false,
  state,
  location,
  amounts = DEFAULT_AMOUNTS,
  onAmount,
  openHref,
  reorderHref,
  onReorder,
  className,
}: ScanResultProps) {
  const current = state ?? stockState(quantity, min);
  const needsReorder = current === "low" || current === "out";
  const reorder = needsReorder && (reorderHref || onReorder);
  return (
    <div className={cx("flex flex-col gap-3", className)}>
      <div className="flex items-start gap-3">
        <PartPicture
          name={name}
          spec={spec}
          material={material}
          kind={kind}
          pictureChoice={pictureChoice}
          slot={{ width: 48, height: 48 }}
          shownAs={{ width: 48, height: 48 }}
          loading="eager"
          fallback={
            photo && (
              <PhotoFrame
                src={photo.src}
                alt=""
                size={48}
                className="flex-none"
              />
            )
          }
        />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="type-small m-0 truncate text-ink">{name}</p>
          {spec && <p className="type-spec m-0 truncate text-muted">{spec}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StockGlyph state={current} size={24} />
        <Qty value={quantity} size="xl" unit="left in" />
        <Chip kind="location">{location}</Chip>
        {current === "low" && (
          <Chip kind="low" min={min ?? undefined} byDefault={minByDefault} />
        )}
        {current === "out" && <Chip kind="out" />}
      </div>
      <QuickAmounts amounts={amounts} current={quantity} onSelect={onAmount} />
      <div className="flex items-center gap-2 *:min-w-0 [&>:last-child]:flex-1">
        {reorder &&
          (reorderHref ? (
            <Button href={reorderHref} size="lg" icon={ShoppingCart}>
              Reorder
            </Button>
          ) : (
            <Button size="lg" icon={ShoppingCart} onClick={onReorder}>
              Reorder
            </Button>
          ))}
        <Button href={openHref} size="lg" variant="primary">
          Open item
        </Button>
      </div>
    </div>
  );
}

export type ScanResultSheetProps = ScanResultProps & {
  open: boolean;
  /** Called on Escape, the scrim and Close; set `open` to false in response. */
  onClose: () => void;
};

/**
 * The scan-result bottom sheet: a BottomSheet titled "Found it" (an h2, as
 * every sheet title) around a ScanResultPanel. Variants: in stock, low (LOW ·
 * MIN n chip and a secondary Reorder) and out (OUT chip and Reorder).
 */
export function ScanResultSheet({
  open,
  onClose,
  ...result
}: ScanResultSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title="Found it">
      <ScanResultPanel {...result} />
    </BottomSheet>
  );
}

/**
 * The sheet drawn in place, for galleries and boards: the sheet's surface
 * (wall border, radius 10 on the top corners, grabber and title) around the
 * same panel, without a dialog.
 */
export function ScanResultStatic(props: ScanResultProps) {
  return (
    <section
      aria-label="Scan result"
      className="box-border flex w-full flex-col gap-3 rounded-t-lg border border-wall border-b-0 bg-surface px-4 pt-2 pb-4 text-ink"
    >
      <span
        aria-hidden="true"
        className="block h-1 w-9 self-center rounded-sm bg-muted"
      />
      <h2 className="type-h2 m-0">Found it</h2>
      <ScanResultPanel {...props} />
    </section>
  );
}
