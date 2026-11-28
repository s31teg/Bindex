/**
 * Where a code is, from the picture the decoder read to the screen. Pure
 * arithmetic, no DOM, so every step has a test.
 *
 * Three spaces are involved:
 *  - frame: the pixels the decoder read, a square `size` px wide, cut from the
 *    middle of the video and scaled down (see `liveCrop`);
 *  - video: the pixels of the camera picture, `video.videoWidth` by `videoHeight`;
 *  - view: CSS pixels inside the box that holds the video, which is drawn with
 *    `object-fit: cover` (the picture fills the box and the overflow is cut).
 */

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Rect = { left: number; top: number; width: number; height: number };

/** Longest side of the square cut from the middle of the video frame that is decoded. */
export const LIVE_FRAME = 960;

/** The square on the screen that decides what is taken, in CSS pixels. */
export const SQUARE_EDGE = 200;

/** Which part of the camera picture is decoded, and at what size. */
export type FrameCrop = {
  /** The camera picture, in video pixels. */
  video: Size;
  /** Edge of the square cut from the middle of the picture, in video pixels. */
  side: number;
  /** Top-left corner of that square, in video pixels. */
  originX: number;
  originY: number;
  /** Edge of the decoded frame, in pixels (the square scaled down to at most LIVE_FRAME). */
  size: number;
};

/**
 * The largest centred square of the video, scaled down to at most `maxSize`.
 * Null while the camera has no picture yet.
 */
export function liveCrop(video: Size, maxSize = LIVE_FRAME): FrameCrop | null {
  const { width, height } = video;
  if (!(width > 0) || !(height > 0)) return null;
  const side = Math.min(width, height);
  return {
    video: { width, height },
    side,
    originX: (width - side) / 2,
    originY: (height - side) / 2,
    size: Math.min(side, maxSize),
  };
}

/** A point of the decoded frame in video pixels. */
export function frameToVideo(point: Point, crop: FrameCrop): Point {
  const scale = crop.side / crop.size;
  return {
    x: crop.originX + point.x * scale,
    y: crop.originY + point.y * scale,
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
