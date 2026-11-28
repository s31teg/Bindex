"use client";

import { memo, useState } from "react";
import { cx } from "@/components/ui/cx";
import { type Size, scanSquare } from "./geometry";
import {
  bracketPath,
  clipPathOf,
  type Marker,
  type MarkerRole,
  markerName,
  type PlacedMarker,
  placeMarkers,
} from "./markers";

export type ScanOverlayProps = {
  markers: readonly Marker[];
  /** The box that holds the video, in CSS pixels; 0 x 0 until it is measured. */
  view: Size;
  /** A tap on a marker takes that code. */
  onPick: (marker: Marker) => void;
};

/**
 * How each role is drawn. Colour is never the only difference. The found
 * marker is the only one with corner brackets and a tint, and the heaviest
 * line; a code in the square is a plain solid outline, lighter; a code outside
 * it is thinner and dashed. Index Blue (accent) is the one marker that will be
 * taken; the others use the scanner frame colour.
 */
const STYLE: Record<
  MarkerRole,
  {
    width: number;
    stroke: string;
    dash: string | undefined;
    fill: string | undefined;
    brackets: boolean;
  }
> = {
  found: {
    width: 4,
    stroke: "stroke-accent",
    dash: undefined,
    fill: "fill-accent/15",
    brackets: true,
  },
  square: {
    width: 3,
    stroke: "stroke-scanner-frame",
    dash: undefined,
    fill: undefined,
    brackets: false,
  },
  outside: {
    width: 2,
    stroke: "stroke-scanner-frame",
    dash: "6 4",
    fill: undefined,
    brackets: false,
  },
};

const pointsAttr = (points: readonly { x: number; y: number }[]) =>
  points.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

/**
 * The keyboard focus ring of a marker whose button is clipped to the part of its
 * target that it keeps: the button's own outline would be cut off by the clip, so
 * the ring is drawn in the overlay's picture around the same pieces.
 */
export function FocusRing({ placed }: { placed: PlacedMarker | undefined }) {
  if (!placed?.hit) return null;
  const { hit, target, marker } = placed;
  return (
    <>
      {hit.map((piece) => (
        <polygon
          key={piece.map(({ x, y }) => `${x},${y}`).join(" ")}
          data-marker-ring={marker.key}
          points={pointsAttr(
            piece.map((p) => ({ x: p.x + target.left, y: p.y + target.top })),
          )}
          fill="none"
          strokeWidth={4}
          strokeLinejoin="miter"
          style={{ stroke: "var(--focus)", paintOrder: "stroke" }}
        />
      ))}
    </>
  );
}

/**
 * The square that decides (its corner brackets) and a marker on every code the
 * scanner knows of. The outline is drawn from the code's own corner points; the
 * tap target is a real button of at least 44 x 44 px around it, only for a code
 * of the latest reading (an older marker is drawn without one, because the phone
 * may have moved since).
 */
export const ScanOverlay = memo(function ScanOverlay({
  markers,
  view,
  onPick,
}: ScanOverlayProps) {
  // The key of the marker whose button has keyboard focus and a clipped target:
  // the button's own ring would be cut off by its clip-path, so the ring is drawn here.
  const [ringKey, setRingKey] = useState<string | null>(null);
  if (!(view.width > 0) || !(view.height > 0)) return null;
  const square = scanSquare(view);
  const placed = placeMarkers(markers, view);
  const ring = placed.find(
    ({ marker, hit }) => marker.key === ringKey && hit !== null,
  );
  return (
    <>
      <div
        aria-hidden="true"
        data-scan-square=""
        className="pointer-events-none absolute"
        style={{
          left: square.left,
          top: square.top,
          width: square.width,
          height: square.height,
        }}
      >
        <span className="absolute top-0 left-0 size-8 border-t-2 border-l-2 border-scanner-frame" />
        <span className="absolute top-0 right-0 size-8 border-t-2 border-r-2 border-scanner-frame" />
        <span className="absolute bottom-0 left-0 size-8 border-b-2 border-l-2 border-scanner-frame" />
        <span className="absolute right-0 bottom-0 size-8 border-r-2 border-b-2 border-scanner-frame" />
      </div>
      <svg
        aria-hidden="true"
        width={view.width}
        height={view.height}
        viewBox={`0 0 ${view.width} ${view.height}`}
        className="pointer-events-none absolute inset-0 z-10 size-full"
      >
        {placed.map(({ marker, outline }) => {
          const style = STYLE[marker.role];
          return (
            <g
              key={marker.key}
              data-marker-outline={marker.key}
              data-marker-role={marker.role}
              data-marker-current={marker.current ? "" : undefined}
            >
              {/* A dark line under the coloured one keeps it visible on a white label. */}
              <polygon
                points={pointsAttr(outline)}
                fill="none"
                strokeWidth={style.width + 3}
                strokeLinejoin="miter"
                className="stroke-bg"
              />
              <polygon
                points={pointsAttr(outline)}
                strokeWidth={style.width}
                strokeLinejoin="miter"
                strokeDasharray={style.dash}
                className={cx(style.stroke, style.fill ?? "fill-none")}
              />
              {style.brackets && (
                <>
                  <path
                    d={bracketPath(outline)}
                    fill="none"
                    strokeWidth={style.width + 3}
                    strokeLinecap="square"
                    className="stroke-bg"
                  />
                  <path
                    data-marker-brackets={marker.key}
                    d={bracketPath(outline)}
                    fill="none"
                    strokeWidth={style.width}
                    strokeLinecap="square"
                    className={style.stroke}
                  />
                </>
              )}
            </g>
          );
        })}
        <FocusRing placed={ring} />
      </svg>
      {placed.map(({ marker, target, hit, tappable }) =>
        tappable ? (
          <button
            key={marker.key}
            type="button"
            aria-label={markerName(marker)}
            data-marker={marker.key}
            data-marker-role={marker.role}
            onClick={() => onPick(marker)}
            onFocus={(event) =>
              setRingKey(
                event.currentTarget.matches(":focus-visible")
                  ? marker.key
                  : null,
              )
            }
            onBlur={() => setRingKey(null)}
            className={cx(
              "absolute z-10 m-0 cursor-pointer rounded-sm border-0 bg-transparent p-0",
              "[-webkit-tap-highlight-color:transparent]",
              // A clipped button cannot show its own ring; the overlay draws it.
              hit && "focus-visible:outline-none",
            )}
            style={{
              left: target.left,
              top: target.top,
              width: target.width,
              height: target.height,
              clipPath: clipPathOf(hit),
            }}
          />
        ) : null,
      )}
    </>
  );
});
