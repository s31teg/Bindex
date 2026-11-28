/**
 * Where a code is, from the picture the decoder read to the screen. Pure
 * arithmetic, no DOM, so every step has a test.
 *
 * Three spaces are involved:
 *  - frame: the pixels the decoder read: the part of the camera picture that is
 *    on the screen, scaled down so that it has at most `LIVE_PIXELS` pixels
 *    (see `liveCrop`);
 *  - video: the pixels of the camera picture, `video.videoWidth` by `videoHeight`;
 *  - view: CSS pixels inside the box that holds the video, which is drawn with
 *    `object-fit: cover` (the picture fills the box and the overflow is cut).
 */

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Rect = { left: number; top: number; width: number; height: number };

/**
 * Most pixels of the frame that is decoded. The limit is on the area, not on
 * the long side: an upright 1080 x 1920 picture shown in a tall box is read
 * whole at 679 x 1357 (a long-side limit of 960 px made it 481 x 960, half the
 * resolution in the square, so a small label had to be about twice as near),
 * and a landscape one at 1280 x 720. The cost is the time of a reading, about
 * twice that of the old limit (see docs/architecture.md); pace.ts keeps the
 * phone cool by resting a third of every reading.
 */
export const LIVE_PIXELS = 921_600;

/** The square on the screen that decides what is taken, in CSS pixels. */
export const SQUARE_EDGE = 200;

/** Which part of the camera picture is decoded, and at what size. */
export type FrameCrop = {
  /** The camera picture, in video pixels. */
  video: Size;
  /** The part of the picture that is on the screen, in video pixels. */
  region: Rect;
  /** The decoded frame, in pixels: the region scaled down to at most LIVE_PIXELS pixels. */
  frame: Size;
};

/**
 * The part of the camera picture that is on the screen, scaled to at most
 * `maxPixels` pixels in all. The video is drawn with `object-fit: cover`
 * and centred, so the picture is scaled by the larger of the two ratios and
 * the overflow is cut evenly from both sides; that cut-off part is not read,
 * and everything that is shown is. Null while the camera has no picture or the
 * box that holds it has no size yet.
 */
export function liveCrop(
  video: Size,
  view: Size,
  maxPixels = LIVE_PIXELS,
): FrameCrop | null {
  if (
    !(video.width > 0) ||
    !(video.height > 0) ||
    !(view.width > 0) ||
    !(view.height > 0)
  ) {
    return null;
  }
  // View pixels per video pixel.
  const scale = Math.max(view.width / video.width, view.height / video.height);
  const width = Math.min(video.width, view.width / scale);
  const height = Math.min(video.height, view.height / scale);
  const shrink = Math.min(1, Math.sqrt(maxPixels / (width * height)));
  return {
    video: { width: video.width, height: video.height },
    region: {
      left: (video.width - width) / 2,
      top: (video.height - height) / 2,
      width,
      height,
    },
    frame: {
      width: Math.max(1, Math.round(width * shrink)),
      height: Math.max(1, Math.round(height * shrink)),
    },
  };
}

/** A point of the decoded frame in video pixels. */
export function frameToVideo(point: Point, crop: FrameCrop): Point {
  return {
    x: crop.region.left + point.x * (crop.region.width / crop.frame.width),
    y: crop.region.top + point.y * (crop.region.height / crop.frame.height),
  };
}

/**
 * A point of the video in view pixels, for a video shown with `object-fit:
 * cover` and the default centred position: the picture is scaled by the larger
 * of the two ratios, so it fills the box, and the overflow is cut evenly from
 * both sides.
 */
export function videoToView(point: Point, video: Size, view: Size): Point {
  const scale = Math.max(view.width / video.width, view.height / video.height);
  return {
    x: point.x * scale + (view.width - video.width * scale) / 2,
    y: point.y * scale + (view.height - video.height * scale) / 2,
  };
}

/** A point of the decoded frame in view pixels. */
export function frameToView(point: Point, crop: FrameCrop, view: Size): Point {
  return videoToView(frameToVideo(point, crop), crop.video, view);
}

/**
 * The square that decides, as drawn: centred in the view, 200 px, or smaller
 * when the view is narrow (never more than 70% of its shorter side).
 */
export function scanSquare(view: Size, edge = SQUARE_EDGE): Rect {
  const side = Math.max(
    0,
    Math.min(edge, Math.floor(Math.min(view.width, view.height) * 0.7)),
  );
  return {
    left: (view.width - side) / 2,
    top: (view.height - side) / 2,
    width: side,
    height: side,
  };
}

/** True when the point is inside the rectangle, its edges included. */
export function pointInRect(point: Point, rect: Rect): boolean {
  return (
    point.x >= rect.left &&
    point.x <= rect.left + rect.width &&
    point.y >= rect.top &&
    point.y <= rect.top + rect.height
  );
}

/** The middle of an outline: the mean of its corners. */
export function centreOf(points: readonly Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
  }
  return { x: x / points.length, y: y / points.length };
}

/** The smallest rectangle holding every point. */
export function boundsOf(points: readonly Point[]): Rect {
  if (points.length === 0) return { left: 0, top: 0, width: 0, height: 0 };
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { left: minX, top: minY, width: maxX - minX, height: maxY - minY };
}

/** The area of a polygon (shoelace), always positive. */
export function polygonArea(points: readonly Point[]): number {
  let twice = 0;
  for (let index = 0; index < points.length; index++) {
    const a = points[index] as Point;
    const b = points[(index + 1) % points.length] as Point;
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2;
}

/** The size of an outline: the edge of the square with the same area, so a tilted code is as large as an upright one. */
export function outlineSize(points: readonly Point[]): number {
  return Math.sqrt(polygonArea(points));
}
