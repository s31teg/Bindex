"use client";

import { useCallback, useState } from "react";
import type { PartPictureSet } from "@/lib/part-picture";
import { cx } from "./ui/cx";

/**
 * The <picture> of a part, and nothing when its image fails to load (the
 * session ended, the server is busy, no network). A broken image would show
 * the browser's own broken-image icon in a bordered box; a picture is only a
 * help to recognise the part, so a picture that cannot be had is left out and
 * the row reads as one with no picture.
 *
 * Rendered on the server like any markup. An image that fails before the page
 * is interactive has already fired its error event, so the check after mount
 * looks at the image itself.
 */
export function PartPictureView({
  set,
  width,
  height,
  loading,
  className,
  imageClassName,
}: {
  set: PartPictureSet;
  width: number;
  height: number;
  loading: "lazy" | "eager";
  className?: string;
  imageClassName?: string;
}) {
  const [failed, setFailed] = useState(false);
  const check = useCallback((img: HTMLImageElement | null) => {
    // A finished load with no pixels is a failed one.
    if (img?.complete && img.currentSrc && img.naturalWidth === 0) {
      setFailed(true);
    }
  }, []);
  if (failed) return null;
  return (
    <picture className={cx("flex flex-none", className)}>
      <source media="(prefers-color-scheme: dark)" srcSet={set.dark.srcSet} />
      <img
        ref={check}
        src={set.light.src}
        srcSet={set.light.srcSet}
        width={width}
        height={height}
        alt=""
        loading={loading}
        decoding="async"
        data-part-picture=""
        onError={() => setFailed(true)}
        className={cx("block max-w-full object-contain", imageClassName)}
      />
    </picture>
  );
}
