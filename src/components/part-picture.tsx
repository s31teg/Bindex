import type { ReactNode } from "react";
import {
  type PartInput,
  type PartPictureSet,
  type PictureDrawing,
  partDrawing,
  partPictureSet,
} from "@/lib/part-picture";
import { PartPictureView } from "./part-picture-view";

/** The drawing and the addresses of its pictures for a slot, or null when the part has no picture. */
export function partPictureFor(
  input: PartInput,
  slot: { width: number; height: number },
): { drawing: PictureDrawing; set: PartPictureSet } | null {
  const drawing = partDrawing(input);
  return drawing ? { drawing, set: partPictureSet(drawing, slot) } : null;
}

/** Whether Bindex can draw this part: the name, spec, material and kind decide. */
export function hasPartPicture(input: PartInput): boolean {
  return partDrawing(input) !== null;
}

export type PartPictureProps = PartInput & {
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
 * spec, the material and the kind alone, and it renders nothing when Bindex
 * cannot tell what the part is: no picture, no space and no stand-in.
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
  slot,
  shownAs,
  loading = "lazy",
  fallback = null,
  className,
  imageClassName,
}: PartPictureProps) {
  const found = partPictureFor({ name, spec, material, kind }, slot);
  if (!found) return fallback;
  const { set } = found;
  const width = shownAs?.width ?? set.width;
  const height = shownAs?.height ?? set.height;
  return (
    <PartPictureView
      set={set}
      width={width}
      height={height}
      loading={loading}
      className={className}
      imageClassName={imageClassName}
    />
  );
}
