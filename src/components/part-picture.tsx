import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import {
  type PartPictureSet,
  type PictureDrawing,
  partPictureSet,
} from "@/lib/part-picture";
import {
  type ItemPictureInput,
  itemDrawing,
} from "@/lib/picture-choice/choice";
import { PartPictureView } from "./part-picture-view";

/** The drawing and the addresses of its pictures for a slot, or null when the part has no picture. */
export function partPictureFor(
  input: ItemPictureInput,
  slot: { width: number; height: number },
): { drawing: PictureDrawing; set: PartPictureSet } | null {
  const drawing = itemDrawing(input);
  return drawing ? { drawing, set: partPictureSet(drawing, slot) } : null;
}

/**
 * Whether this part shows a picture: the owner's choice when there is one,
 * otherwise what Bindex can draw from the name, spec, material and kind.
 */
export function hasPartPicture(input: ItemPictureInput): boolean {
  return itemDrawing(input) !== null;
}

/**
 * Whether any of these parts has a picture. It is the rule of design-spec
 * amendment 30: when one row of a list has a picture, every row of that list
 * keeps the picture's room (`PictureRoom`), so the names line up; a list with
 * no picture keeps nothing.
 */
export function anyPartPicture(parts: Iterable<ItemPictureInput>): boolean {
  for (const part of parts) if (hasPartPicture(part)) return true;
  return false;
}

/**
 * The 40 px a picture takes, kept empty in a row whose part has none, in a
 * list where another row has one. Pass it as the `fallback` of `PartPicture`,
 * and only when `anyPartPicture` is true for the list. It is for the eye, not
 * for a screen reader.
 */
export function PictureRoom({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-picture-space=""
      className={cx("block size-10 flex-none", className)}
    />
  );
}

export type PartPictureProps = ItemPictureInput & {
  /**
   * The room the picture has, in CSS pixels. The picture file is the listed
   * size that fits it (a slot wider than high gets the 44 by 24 strip).
   */
  slot: { width: number; height: number };
  /**
   * The size it is shown at when that is smaller than the file's own size
   * (the strip in a phone's map cell). Keep the shape: the browser scales the
   * 2x and 3x files down, so it stays sharp.
   */
  shownAs?: { width: number; height: number };
  /** "lazy" below the fold (the default), "eager" for a picture the person came to see. */
  loading?: "lazy" | "eager";
  /**
   * What to show when the part has no picture (the photo thumbnail, say).
   * Without it, nothing is rendered and no space is kept.
   */
  fallback?: ReactNode;
  /** On the <picture>, a flex box: `justify-center` centres the image. */
  className?: string;
  /** On the <img>: how it is shown (a height, for the strip in a map cell). */
  imageClassName?: string;
};

/**
 * A part's picture, drawn by Bindex from the dimensions of its standard (see
 * docs/architecture.md, "Pictures of parts"). It is decided from the name, the
 * spec, the material and the kind, or chosen by the owner (`itemDrawing`), and
 * it renders nothing when there is no picture to show: no picture, no space and
 * no stand-in. A chosen picture looks like any other; a chosen "no picture" is
 * a part with no picture.
 *
 * A picture that fails to load is hidden, not shown as a broken image
 * (`PartPictureView`). A <picture> with a dark-scheme source chooses the rendering that suits the
 * system's colour scheme, with no script. The alt is empty on purpose: the name
 * is always beside it or in the spoken label. Width and height are the shown
 * size, so nothing shifts while it loads. The transparent image sits on
 * whatever surface the row has.
 */
export function PartPicture({
  name,
  spec,
  material,
  kind,
  pictureChoice,
  slot,
  shownAs,
  loading = "lazy",
  fallback = null,
  className,
  imageClassName,
}: PartPictureProps) {
  const drawing = itemDrawing({ name, spec, material, kind, pictureChoice });
  if (!drawing) return fallback;
  return (
    <DrawingPicture
      drawing={drawing}
      slot={slot}
      shownAs={shownAs}
      loading={loading}
      className={className}
      imageClassName={imageClassName}
    />
  );
}

export type DrawingPictureProps = Pick<
  PartPictureProps,
  "slot" | "shownAs" | "loading" | "className" | "imageClassName"
> & {
  /** The drawing to show. Nothing is decided here. */
  drawing: PictureDrawing;
};

/**
 * A drawing's picture, as it is given: this decides nothing. It is for the
 * Choose picture sheet's samples and preview, where the drawing is the
 * thing being looked at. Everything that shows a part uses `PartPicture`.
 */
export function DrawingPicture({
  drawing,
  slot,
  shownAs,
  loading = "lazy",
  className,
  imageClassName,
}: DrawingPictureProps) {
  const set = partPictureSet(drawing, slot);
  return (
    <PartPictureView
      set={set}
      width={shownAs?.width ?? set.width}
      height={shownAs?.height ?? set.height}
      loading={loading}
      className={className}
      imageClassName={imageClassName}
    />
  );
}
