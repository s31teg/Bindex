import { Camera, Package } from "lucide-react";
import type { ComponentPropsWithoutRef } from "react";
import { cx } from "./ui/cx";
import { Icon } from "./ui/icon";
import { Pressable } from "./ui/pressable";

export type PhotoFrameProps = {
  /** The image URL. Leave out for the quiet placeholder (loading, or no photo). */
  src?: string | null;
  /** Describes the photo. Pass "" only when the name beside it already says it. */
  alt: string;
  /** 48 in list rows, 72 in the detail panel, 96 on the item screen, "wide" fills the width at 4:3. */
  size?: 48 | 72 | 96 | "wide";
  /** A caption under the frame, for example "Packaging photo". */
  caption?: string;
  /**
   * "cover" (the default) fills the frame and crops; "contain" draws the whole
   * picture on surface2, for a place's photo (design-spec amendment 42).
   */
  fit?: "cover" | "contain";
  className?: string;
};

const SIZE = {
  48: { box: "size-12", px: 48 },
  72: { box: "size-[72px]", px: 72 },
  96: { box: "size-24", px: 96 },
  wide: { box: "aspect-[4/3] w-full", px: 0 },
} as const;

/**
 * A photo thumbnail: a plain lazy-loaded <img> in a fixed-ratio frame (1 px
 * line border, radius 4, surface2 behind it). Without a source it shows the
 * package icon on surface2.
 */
export function PhotoFrame({
  src,
  alt,
  size = 96,
  caption,
  fit = "cover",
  className,
}: PhotoFrameProps) {
  const { box, px } = SIZE[size];
  const frame = (
    <span
      className={cx(
        "relative box-border block flex-none overflow-hidden rounded-md border border-line bg-surface-2",
        box,
        !caption && className,
      )}
    >
      {src ? (
        // biome-ignore lint/performance/noImgElement: photos are served by /media with their own sizing; the frame fixes the ratio
        <img
          src={src}
          alt={alt}
          width={px || 400}
          height={px ? px : 300}
          loading="lazy"
          decoding="async"
          className={cx(
            "block size-full",
            fit === "contain" ? "object-contain" : "object-cover",
          )}
        />
      ) : (
        <span
          role="img"
          aria-label={alt || "No photo"}
          className="flex size-full items-center justify-center text-muted"
        >
          <Icon icon={Package} size={size === 48 ? 20 : 24} />
        </span>
      )}
    </span>
  );
  if (!caption) return frame;
  return (
    <figure className={cx("m-0 flex flex-col gap-2", className)}>
      {frame}
      <figcaption className="type-caption text-muted">{caption}</figcaption>
    </figure>
  );
}

export type EmptyPhotoProps = {
  /** Where "Add photo" goes; without it a button is rendered for the caller's handler. */
  href?: string;
  label?: string;
  className?: string;
} & Omit<ComponentPropsWithoutRef<"button">, "className" | "children">;

/** The 96 px "Add photo" target: a dashed muted border, camera icon and label. */
export function EmptyPhoto({
  href,
  label = "Add photo",
  className,
  ...rest
}: EmptyPhotoProps) {
  const classes = cx(
    "type-caption box-border flex size-24 flex-none flex-col items-center justify-center gap-1 rounded-md border border-dashed border-muted bg-transparent p-0 text-muted active:bg-surface-2",
    className,
  );
  const body = (
    <>
      <Icon icon={Camera} size={24} />
      <span>{label}</span>
    </>
  );
  return href ? (
    <Pressable href={href} className={classes}>
      {body}
    </Pressable>
  ) : (
    <Pressable {...rest} className={classes}>
      {body}
    </Pressable>
  );
}
