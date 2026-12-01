import {
  boundsOf,
  centreOf,
  type FrameCrop,
  frameToView,
  type Point,
  pointInRect,
  type Rect,
  type Size,
} from "./geometry";
import type { ReadCode } from "./sighting";
import type { ScanMode } from "./types";

/** How long a marker stays after its code was last read. */
export const MARKER_TTL_MS = 500;

/**
 * How long, in seconds, a label must be out of the picture (not merely out of
 * the square) before it is taken again by itself, as the captions say it. The
 * repeat window is 3.75 s counted from the last reading that showed the label,
 * and a label out of the picture for this long is not read for at least this
 * long between two sightings (the gap is never shorter than the time away), so
 * what the caption says is always enough.
 */
export const AWAY_SECONDS = 4;

/** The smallest tap target, in CSS pixels. */
export const TARGET_MIN = 44;

/** What a code is to the screen. */
export type MarkerRole =
  /** The one that will be taken: the only candidate in the square, lately and now. */
  | "found"
  /** In the square but not the one: several are there, or a barcode next to a label. */
  | "square"
  /** Outside the square: shown, tapped to take, never taken by itself. */
  | "outside";

/**
 * How a request for a code ended, as far as the person is concerned: it was
 * answered and done ("ok"), the server answered no ("refused", for example
 * none left), or no answer came and nobody knows whether the server did it
 * ("unknown").
 */
export type TakeOutcome = "ok" | "refused" | "unknown";

/** A code of one reading: its outline in view pixels (to decide) and in frame pixels (to draw). */
export type ScanCode = ReadCode & {
  /** The four corners in the decoded frame's pixels. */
  frame: Point[];
  crop: FrameCrop;
};

/** A code on the live picture. Its outline is kept in frame pixels and mapped when drawn. */
export type Marker = {
  key: string;
  /** The text of the code, as read. */
  value: string;
  /** The short code of a Bindex label, else null. */
  label: string | null;
  /** What the scanner decided about it; drawn and caption both follow it. */
  role: MarkerRole;
  /** Could be taken by itself: in the square, a label before any other kind of code. */
  candidate: boolean;
  /** Found by the latest reading. An older marker is drawn but answers no tap. */
  current: boolean;
  /** The four corners in the decoded frame's pixels. */
  frame: Point[];
  crop: FrameCrop;
  /** When a reading last found it, on the clock the readings are dated by (the time its picture was grabbed). */
  seenAt: number;
  /**
   * How the last request for this code ended while the code is still held in
   * view (it will not be taken again by itself until it has left and come
   * back); null when there is none, or it was never taken.
   */
  after?: TakeOutcome | null;
  /**
   * In view and held, with no request to speak of: it counts as already
   * seen (it was in the square when a sheet closed or the page came back, or
   * it was first read in the square within 1.5 s of the first reading back,
   * or its answer is no longer kept), so it is not taken by itself; a tap
   * takes it.
   */
  held?: boolean;
};

/** A marker on the screen: its outline in view pixels and its tap target. */
export type PlacedMarker = {
  marker: Marker;
  /** The outline, in view pixels. */
  outline: Point[];
  /** At least 44 x 44 px, around the code, kept inside the view. */
  target: Rect;
  /**
   * The part of the target that answers a tap, relative to the target, as
   * convex pieces; null when it is all of it. Always null for a marker that
   * answers no tap.
   */
  hit: Point[][] | null;
  /** Whether a tap on the marker takes the code: only a code of the latest reading does. */
  tappable: boolean;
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

/** A half-plane `nx * x + ny * y <= limit`. */
type HalfPlane = { nx: number; ny: number; limit: number };

/** Keeps the part of a convex polygon inside a half-plane (one Sutherland-Hodgman step). */
function clipHalfPlane(polygon: readonly Point[], plane: HalfPlane): Point[] {
  const out: Point[] = [];
  const side = (p: Point) => plane.nx * p.x + plane.ny * p.y - plane.limit;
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

const rectPolygon = (rect: Rect): Point[] => [
  { x: rect.left, y: rect.top },
  { x: rect.left + rect.width, y: rect.top },
  { x: rect.left + rect.width, y: rect.top + rect.height },
  { x: rect.left, y: rect.top + rect.height },
];

const rectPlanes = (rect: Rect): HalfPlane[] => [
  { nx: -1, ny: 0, limit: -rect.left },
  { nx: 1, ny: 0, limit: rect.left + rect.width },
  { nx: 0, ny: -1, limit: -rect.top },
  { nx: 0, ny: 1, limit: rect.top + rect.height },
];

const areaOf = (polygon: readonly Point[]): number => {
  let twice = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i] as Point;
    const b = polygon[(i + 1) % polygon.length] as Point;
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2;
};

/**
 * The convex polygon minus a convex region given as the intersection of
 * half-planes, as disjoint convex pieces: the part of the polygon outside the
 * first plane, then the part inside it but outside the second, and so on.
 */
function subtract(
  polygon: readonly Point[],
  region: readonly HalfPlane[],
): Point[][] {
  const pieces: Point[][] = [];
  let inside: Point[] = [...polygon];
  for (const plane of region) {
    const outside = clipHalfPlane(inside, {
      nx: -plane.nx,
      ny: -plane.ny,
      limit: -plane.limit,
    });
    if (outside.length >= 3 && areaOf(outside) > 1e-9) pieces.push(outside);
    inside = clipHalfPlane(inside, plane);
    if (inside.length < 3) break;
  }
  // What is left of `inside` lies in the region: it is the part that is given up.
  return pieces;
}

/** Pieces smaller than this (in square CSS pixels) are rounding, not area. */
const SLIVER = 1e-6;

/** How far a code's outline is grown when it is taken from its neighbours, so a point on its edge is its own. */
const EDGE = 0.01;

/** The convex hull of some points (a decoder's four corners are one already, in any order). */
function hullOf(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: readonly Point[]) => {
    const out: Point[] = [];
    for (const point of list) {
      while (
        out.length >= 2 &&
        cross(
          out[out.length - 2] as Point,
          out[out.length - 1] as Point,
          point,
        ) <= 0
      ) {
        out.pop();
      }
      out.push(point);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** The half-planes of a convex polygon, each moved outwards by `grow` pixels. */
function polygonPlanes(polygon: readonly Point[], grow = 0): HalfPlane[] {
  const sum = polygon.reduce(
    (total, p) => ({ x: total.x + p.x, y: total.y + p.y }),
    { x: 0, y: 0 },
  );
  const middle = { x: sum.x / polygon.length, y: sum.y / polygon.length };
  return polygon.map((a, index) => {
    const b = polygon[(index + 1) % polygon.length] as Point;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    let nx = (b.y - a.y) / length;
    let ny = (a.x - b.x) / length;
    let limit = nx * a.x + ny * a.y;
    if (nx * middle.x + ny * middle.y > limit) {
      nx = -nx;
      ny = -ny;
      limit = -limit;
    }
    return { nx, ny, limit: limit + grow };
  });
}

/** Whether a polygon is an area at all (a code whose corners are in a line holds nothing). */
const isArea = (polygon: readonly Point[]) =>
  polygon.length >= 3 && areaOf(polygon) > SLIVER;

/**
 * Where each target answers a tap. A point inside a code's own outline
 * belongs to that code and to no other: to its button when its marker is
 * current, to nothing (a dead zone) when it is stale. So a code never gives up
 * what it draws, however small its neighbour is, and never reaches into a
 * neighbour's outline. Targets that overlap (a 44 px target around a 20 px
 * code reaches its neighbour) share only what is left of the overlap: there a
 * point belongs to the code whose middle is nearer, and a target that
 * overlaps nothing is whole. Where two outlines themselves overlap, the
 * overlap is shared by which code is nearer. Pieces are convex and do not overlap,
 * relative to the target's top-left corner; null when the target is whole.
 * Without `outlines`, only the overlaps are shared.
 */
export function hitAreas(
  targets: readonly Rect[],
  centres: readonly Point[],
  outlines: readonly (readonly Point[])[] = [],
): (Point[][] | null)[] {
  const hulls = targets.map((_, index) => {
    const hull = hullOf(outlines[index] ?? []);
    return isArea(hull) ? hull : null;
  });
  return targets.map((rect, index) => {
    const mine = centres[index];
    if (!mine) return null;
    const whole = rectPolygon(rect);
    let pieces: Point[][] = [whole];
    targets.forEach((other, otherIndex) => {
      const theirs = centres[otherIndex];
      if (otherIndex === index || !theirs) return;
      const theirHull = hulls[otherIndex] ?? null;
      const reaches =
        overlaps(rect, other) ||
        (theirHull !== null && overlaps(rect, boundsRect(theirHull)));
      if (!reaches) return;
      if (
        overlaps(rect, other) &&
        (theirs.x !== mine.x || theirs.y !== mine.y)
      ) {
        // The part of the other target that is nearer to the other code than to this one:
        // 2 (mine - theirs) . p < |mine|^2 - |theirs|^2
        const nearer: HalfPlane = {
          nx: mine.x - theirs.x,
          ny: mine.y - theirs.y,
          limit:
            (mine.x ** 2 + mine.y ** 2 - theirs.x ** 2 - theirs.y ** 2) / 2,
        };
        const region = [...rectPlanes(other), nearer];
        pieces = pieces.flatMap((piece) => subtract(piece, region));
      }
      if (theirHull) {
        // Their outline is theirs, live or stale.
        const region = polygonPlanes(theirHull, EDGE);
        pieces = pieces.flatMap((piece) => subtract(piece, region));
      }
    });
    const base = pieces.reduce((total, piece) => total + areaOf(piece), 0);
    if (base >= areaOf(whole) - SLIVER) return null;
    // What this code draws is its own, wherever the nearer-centre rule would have put it.
    const hull = hulls[index] ?? null;
    if (hull) {
      let own = hull;
      for (const plane of rectPlanes(rect)) own = clipHalfPlane(own, plane);
      let extra: Point[][] = isArea(own) ? [own] : [];
      hulls.forEach((theirHull, otherIndex) => {
        const theirs = centres[otherIndex];
        if (otherIndex === index || !theirHull || !theirs) return;
        // Where two outlines overlap, the part nearer the other code is the other code's.
        const region = [
          ...polygonPlanes(theirHull, EDGE),
          {
            nx: mine.x - theirs.x,
            ny: mine.y - theirs.y,
            limit:
              (mine.x ** 2 + mine.y ** 2 - theirs.x ** 2 - theirs.y ** 2) / 2,
          },
        ];
        extra = extra.flatMap((piece) => subtract(piece, region));
      });
      for (const piece of pieces) {
        const region = polygonPlanes(piece);
        extra = extra.flatMap((left) => subtract(left, region));
      }
      pieces = [...pieces, ...extra.filter((piece) => areaOf(piece) > SLIVER)];
    }
    return pieces
      .filter((piece) => piece.length >= 3)
      .map((piece) =>
        piece.map((p) => ({ x: p.x - rect.left, y: p.y - rect.top })),
      );
  });
}

const boundsRect = (polygon: readonly Point[]): Rect => boundsOf(polygon);

/**
 * Every marker placed on the screen for a view: outline, target and the part
 * of it that answers a tap. Every drawn marker takes part in sharing the
 * overlaps, the ones of an older reading too: only a marker of the latest
 * reading answers a tap, but an older one keeps its own outline and the area
 * it would have had, as a dead zone, so a tap that the person aims at a drawn
 * marker never lands on its live neighbour instead. An older marker has no
 * button.
 */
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
    outlines,
  );
  return markers.map((marker, index) => ({
    marker,
    outline: outlines[index] as Point[],
    target: targets[index] as Rect,
    hit: marker.current ? (hits[index] ?? null) : null,
    tappable: marker.current,
  }));
}

/** True when the point is inside the convex polygon (edges included). */
function insideConvex(polygon: readonly Point[], point: Point): boolean {
  let sign = 0;
  for (let index = 0; index < polygon.length; index++) {
    const a = polygon[index] as Point;
    const b = polygon[(index + 1) % polygon.length] as Point;
    const cross = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
    if (Math.abs(cross) < 1e-9) continue;
    const side = cross > 0 ? 1 : -1;
    if (sign === 0) sign = side;
    else if (side !== sign) return false;
  }
  return true;
}

/**
 * The marker whose button answers a tap at this point of the view, or null:
 * what the browser's hit test gives for the buttons the overlay draws (a
 * button is its target clipped to its hit pieces; a marker of an older reading
 * has none, so a tap on its area reaches nothing).
 */
export function markerAt(
  placed: readonly PlacedMarker[],
  point: Point,
): Marker | null {
  for (const entry of placed) {
    if (!entry.tappable || !pointInRect(point, entry.target)) continue;
    if (!entry.hit) return entry.marker;
    const local = {
      x: point.x - entry.target.left,
      y: point.y - entry.target.top,
    };
    if (entry.hit.some((piece) => insideConvex(piece, local))) {
      return entry.marker;
    }
  }
  return null;
}

/** The accessible name of a marker button. */
export function markerName(marker: Pick<Marker, "label" | "value">): string {
  if (marker.label) return `Bindex label ${marker.label}`;
  const text = marker.value.trim();
  return `Barcode ${text.length > 24 ? `${text.slice(0, 24)}…` : text}`;
}

const plural = (count: number, noun: string) =>
  count === 1 ? `1 ${noun}` : `${count} ${noun}s`;

/**
 * What the caption says about a code that was taken (or looked up) and is
 * still in view: it will not be taken again by itself, so it says what
 * happened and what to do to take another.
 */
function afterSentence(
  marker: Pick<Marker, "label" | "after">,
  mode: ScanMode,
): string | null {
  if (!marker.after) return null;
  const what = marker.label ? `label ${marker.label}` : "that barcode";
  // Out of the picture, not out of the square: a label that stays on the screen is still the same sighting.
  const again = `tap it after a moment, or take it out of the picture for ${AWAY_SECONDS} seconds and bring it back`;
  if (mode !== "take") {
    return `${marker.label ? `Label ${marker.label}` : "That barcode"} was looked up. To look again, ${again}.`;
  }
  switch (marker.after) {
    case "ok":
      return `One taken from ${what}. To take another, ${again}.`;
    case "refused":
      return `Nothing was taken from ${what}. To try again, ${again}.`;
    default:
      return `Not sure that one was taken from ${what}. To try again, ${again}; within two minutes it is not taken twice.`;
  }
}

/** What the caption says about a code that is held in view without having been taken in this screen: it counts as already seen. */
function heldSentence(
  marker: Pick<Marker, "label" | "held" | "after">,
  mode: ScanMode,
): string | null {
  if (!marker.held || marker.after) return null;
  const what = marker.label ? `Label ${marker.label}` : "That barcode";
  const again = `tap it, or take it out of the picture for ${AWAY_SECONDS} seconds and bring it back`;
  return mode === "take"
    ? `${what} counts as already seen, so it is not taken by itself. To take it, ${again}.`
    : `${what} counts as already seen, so it is not looked up by itself. To look it up, ${again}.`;
}

/**
 * What the caption says about the markers that are on the picture. It follows
 * the roles the decision gave, so it names the code that will be taken and
 * counts only the codes that can be taken.
 */
export function captionFor(
  markers: readonly Pick<
    Marker,
    "role" | "label" | "candidate" | "after" | "held"
  >[],
  state: {
    starting?: boolean;
    busy?: boolean;
    mode?: ScanMode;
    /** A wait of Put away (see `waitCaption`): it replaces the idle caption while it lasts. */
    waiting?: PutWait | null;
  } = {},
): string {
  if (state.starting) return "Starting the camera";
  if (state.busy) return "Looking up";
  const mode = state.mode ?? "take";
  // While Put away waits for a label, a code that is not one (the packet that is still in view) says nothing
  // new: its "looked up" sentence would tell the owner to tap it, which would send it as the label.
  if (
    state.waiting &&
    markers.length > 0 &&
    markers.every((marker) => marker.label === null)
  ) {
    return waitCaption(state.waiting);
  }
  const found = markers.find((marker) => marker.role === "found");
  // Several in the square are counted by what can be taken: a barcode beside a label is not one of them.
  const inSquare = markers.filter(
    (marker) => marker.role === "square" && marker.candidate,
  );
  const outside = markers.filter((marker) => marker.role === "outside");
  const nounFor = (list: typeof markers) =>
    list.every((marker) => marker.label !== null) ? "label" : "code";

  if (found) {
    const done = afterSentence(found, mode) ?? heldSentence(found, mode);
    if (done) return done;
    const what = found.label ? `label ${found.label}` : "a barcode";
    const others = markers.filter((marker) => marker !== found);
    if (others.length === 0) return `Found ${what}.`;
    return others.every((marker) => marker.role === "outside")
      ? `Found ${what}. Other codes are outside the square.`
      : `Found ${what}. Tap another code to take that one instead.`;
  }
  if (inSquare.length > 0) {
    const noun = nounFor(inSquare);
    return inSquare.length === 1
      ? `1 ${noun} in the square. Hold the phone still, or tap it.`
      : `${plural(inSquare.length, noun)} in the square. Move closer so that one is in the square, or tap the one you want.`;
  }
  if (outside.length === 1) {
    const only = outside[0] as (typeof outside)[number];
    const done = afterSentence(only, mode);
    if (done) return done;
    const what = only.label ? `Label ${only.label}` : "A barcode";
    return `${what} is outside the square. Move it into the square, or tap it.`;
  }
  if (outside.length > 1) {
    return `${plural(outside.length, nounFor(outside))} outside the square. Move one into the square, or tap the one you want.`;
  }
  if (state.waiting) return waitCaption(state.waiting);
  return mode === "put"
    ? "Point at a packet's barcode or a Bindex label"
    : "Point at a Bindex label";
}

/** What Put away waits for after "Scan where it goes" (a place's label) or "Scan its Bindex label". */
export type PutWait = { kind: "place"; itemName: string } | { kind: "label" };

/** The caption while Put away waits (design-spec amendment 45). */
export function waitCaption(wait: PutWait): string {
  return wait.kind === "place"
    ? `Scan the label of the place where ${wait.itemName} goes.`
    : "Scan the Bindex label of the item, or of the place it lives in.";
}

/**
 * The corner brackets that mark the found code: four L-shaped strokes just
 * outside the outline's box. They are a shape no other marker has, so the
 * found code stands out without relying on colour (on this screen Index Blue
 * and the scanner frame are one value). Returns an SVG path.
 */
export function bracketPath(outline: readonly Point[], gap = 8): string {
  const box = boundsOf(outline);
  const left = box.left - gap;
  const top = box.top - gap;
  const right = box.left + box.width + gap;
  const bottom = box.top + box.height + gap;
  const arm = Math.min(28, Math.max(14, Math.min(box.width, box.height) * 0.3));
  const f = (n: number) => n.toFixed(1);
  return [
    `M${f(left)} ${f(top + arm)}V${f(top)}H${f(left + arm)}`,
    `M${f(right - arm)} ${f(top)}H${f(right)}V${f(top + arm)}`,
    `M${f(right)} ${f(bottom - arm)}V${f(bottom)}H${f(right - arm)}`,
    `M${f(left + arm)} ${f(bottom)}H${f(left)}V${f(bottom - arm)}`,
  ].join("");
}

/** A CSS `clip-path` for the pieces of a hit area, relative to the target; undefined when the target is whole. */
export function clipPathOf(hit: PlacedMarker["hit"]): string | undefined {
  if (!hit) return undefined;
  const f = (n: number) => n.toFixed(2);
  const path = hit
    .map(
      (piece) =>
        `${piece
          .map((p, index) => `${index === 0 ? "M" : "L"}${f(p.x)} ${f(p.y)}`)
          .join("")}Z`,
    )
    .join("");
  return `path("${path}")`;
}
