import {
  boundsOf,
  centreOf,
  type FrameCrop,
  frameToView,
  type Point,
  type Rect,
  type Size,
} from "./geometry";
import type { MarkerRole } from "./sighting";

/** How long a marker stays after its code was last read. */
export const MARKER_TTL_MS = 500;

/** The smallest tap target, in CSS pixels. */
export const TARGET_MIN = 44;

/** A code on the live picture. Its outline is kept in frame pixels and mapped when drawn. */
export type Marker = {
  key: string;
  /** The text of the code, as read. */
  value: string;
  /** The short code of a Bindex label, else null. */
  label: string | null;
  role: MarkerRole;
  /** The four corners in the decoded frame's pixels. */
  frame: Point[];
  crop: FrameCrop;
  /** When a reading last found it (performance.now()). */
  seenAt: number;
};

export type Sighted = Omit<Marker, "seenAt">;

/**
 * The markers after one reading: each code in the reading is (re)placed where
 * it was just found; a code the reading did not find stays until it has been
 * missing for `ttl`, then goes. An empty reading only ages the markers.
 * Existing markers keep their place in the list so a tap target does not jump
 * in the tab order.
 */
export function updateMarkers(
  previous: readonly Marker[],
  reading: readonly Sighted[],
  now: number,
  ttl = MARKER_TTL_MS,
): Marker[] {
  const found = new Map(reading.map((code) => [code.key, code]));
  const next: Marker[] = [];
  for (const marker of previous) {
    const fresh = found.get(marker.key);
    if (fresh) {
      next.push({ ...fresh, seenAt: now });
      found.delete(marker.key);
    } else if (now - marker.seenAt < ttl) {
      next.push(marker);
    }
  }
  for (const code of found.values()) next.push({ ...code, seenAt: now });
  return next;
}

/** A marker on the screen: its outline in view pixels and its tap target. */
export type PlacedMarker = {
  marker: Marker;
  /** The outline, in view pixels. */
  outline: Point[];
  /** At least 44 x 44 px, around the code, kept inside the view. */
  target: Rect;
  /** The part of the target that answers a tap, relative to the target; null when it is all of it. */
  hit: Point[] | null;
};

/** The tap target of an outline: the outline's box, at least 44 x 44 px, kept inside the view. */
export function targetRect(outline: readonly Point[], view: Size): Rect {
  const box = boundsOf(outline);
  const centre = centreOf(outline);
  const width = Math.max(TARGET_MIN, box.width);
  const height = Math.max(TARGET_MIN, box.height);
  let left = centre.x - width / 2;
  let top = centre.y - height / 2;
  // A code at the edge keeps a target that can be reached whole.
  if (view.width >= width)
    left = Math.min(Math.max(left, 0), view.width - width);
  if (view.height >= height) {
    top = Math.min(Math.max(top, 0), view.height - height);
  }
  return { left, top, width, height };
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height
  );
}

/** Keeps the part of a polygon where `nx * x + ny * y <= limit` (one Sutherland-Hodgman step). */
function clipHalfPlane(
  polygon: readonly Point[],
  nx: number,
  ny: number,
  limit: number,
): Point[] {
  const out: Point[] = [];
  const side = (p: Point) => nx * p.x + ny * p.y - limit;
  for (let index = 0; index < polygon.length; index++) {
    const current = polygon[index] as Point;
    const following = polygon[(index + 1) % polygon.length] as Point;
    const a = side(current);
    const b = side(following);
    if (a <= 0) out.push(current);
    if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
      const t = a / (a - b);
      out.push({
        x: current.x + (following.x - current.x) * t,
        y: current.y + (following.y - current.y) * t,
      });
    }
  }
  return out;
}

/**
 * Where each target answers a tap. Targets of codes that lie close together
 * overlap (a 44 px target around a 20 px code reaches its neighbour). Each
 * target then gives up the part of the overlap that is nearer to the other
 * code, so a tap always reaches the code it is nearest to, and a tap on a code
 * itself reaches that code. A target that overlaps nothing is whole (null).
 * Polygons are relative to the target's top-left corner.
 */
export function hitAreas(
  targets: readonly Rect[],
  centres: readonly Point[],
): (Point[] | null)[] {
  return targets.map((rect, index) => {
    const mine = centres[index];
    if (!mine) return null;
    let polygon: Point[] = [
      { x: rect.left, y: rect.top },
      { x: rect.left + rect.width, y: rect.top },
      { x: rect.left + rect.width, y: rect.top + rect.height },
      { x: rect.left, y: rect.top + rect.height },
    ];
    let clipped = false;
    targets.forEach((other, otherIndex) => {
      const theirs = centres[otherIndex];
      if (otherIndex === index || !theirs || !overlaps(rect, other)) return;
      if (theirs.x === mine.x && theirs.y === mine.y) return;
      // Closer to mine than to theirs: (theirs - mine) . p <= (|theirs|^2 - |mine|^2) / 2
      const nx = theirs.x - mine.x;
      const ny = theirs.y - mine.y;
      const limit =
        (theirs.x ** 2 + theirs.y ** 2 - mine.x ** 2 - mine.y ** 2) / 2;
      polygon = clipHalfPlane(polygon, nx, ny, limit);
      clipped = true;
    });
    if (!clipped) return null;
    return polygon.map((p) => ({ x: p.x - rect.left, y: p.y - rect.top }));
  });
}

/** Every marker placed on the screen for a view: outline, target and the part of it that answers a tap. */
export function placeMarkers(
  markers: readonly Marker[],
  view: Size,
): PlacedMarker[] {
  const outlines = markers.map((marker) =>
    marker.frame.map((point) => frameToView(point, marker.crop, view)),
  );
  const targets = outlines.map((outline) => targetRect(outline, view));
  const hits = hitAreas(
    targets,
    outlines.map((outline) => centreOf(outline)),
  );
  return markers.map((marker, index) => ({
    marker,
    outline: outlines[index] as Point[],
    target: targets[index] as Rect,
    hit: hits[index] ?? null,
  }));
}

/** The accessible name of a marker button. */
export function markerName(marker: Pick<Marker, "label" | "value">): string {
  if (marker.label) return `Bindex label ${marker.label}`;
  const text = marker.value.trim();
  return `Barcode ${text.length > 24 ? `${text.slice(0, 24)}…` : text}`;
}

/** What the caption says about the markers that are on the picture. */
export function captionFor(
  markers: readonly Pick<Marker, "role" | "label">[],
  state: { starting?: boolean; busy?: boolean } = {},
): string {
  if (state.starting) return "Starting the camera";
  if (state.busy) return "Looking up";
  const found = markers.find((marker) => marker.role === "found");
  const inSquare = markers.filter((marker) => marker.role === "square");
  const outside = markers.filter((marker) => marker.role === "outside");
  const nounFor = (list: typeof markers) =>
    list.every((marker) => marker.label !== null) ? "labels" : "codes";

  if (found) {
    const what = found.label ? `label ${found.label}` : "a barcode";
    return outside.length > 0
      ? `Found ${what}. Other codes are outside the square.`
      : `Found ${what}.`;
  }
  if (inSquare.length > 0) {
    return `${inSquare.length} ${nounFor(inSquare)} in the square. Move closer so that one is in the square, or tap the one you want.`;
  }
  if (outside.length === 1) {
    const only = outside[0] as (typeof outside)[number];
    const what = only.label ? `Label ${only.label}` : "A barcode";
    return `${what} is outside the square. Move it into the square, or tap it.`;
  }
  if (outside.length > 1) {
    return `${outside.length} ${nounFor(outside)} outside the square. Move one into the square, or tap the one you want.`;
  }
  return "Point at a Bindex label";
}
