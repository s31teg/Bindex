"use client";

import { memo } from "react";
import { cx } from "@/components/ui/cx";
import { type Size, scanSquare } from "./geometry";
import {
  type Marker,
  markerName,
  type PlacedMarker,
  placeMarkers,
} from "./markers";
import type { MarkerRole } from "./sighting";

export type ScanOverlayProps = {
  markers: readonly Marker[];
  /** The box that holds the video, in CSS pixels; 0 x 0 until it is measured. */
  view: Size;
  /** A tap on a marker takes that code. */
  onPick: (marker: Marker) => void;
};

/**
 * How each role is drawn. Colour is never the only difference: the found
 * marker is the heaviest line, a code in the square is lighter, and a code
 * outside it is thinner and dashed. Index Blue (accent) is the one marker that
 * will be taken; the others use the scanner frame colour.
 */
const STYLE: Record<
  MarkerRole,
  { width: number; stroke: string; dash: string | undefined }
> = {
  found: { width: 4, stroke: "stroke-accent", dash: undefined },
  square: { width: 3, stroke: "stroke-scanner-frame", dash: undefined },
  outside: { width: 2, stroke: "stroke-scanner-frame", dash: "6 4" },
};

const pointsAttr = (points: readonly { x: number; y: number }[]) =>
  points.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

const clipPath = (hit: PlacedMarker["hit"]) =>
  hit
    ? `polygon(${hit.map(({ x, y }) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(", ")})`
    : undefined;

/**
 * The square that decides (its corner brackets) and a marker on every code of
 * the latest reading. The outline is drawn from the code's own corner points;
 * the tap target is a real button of at least 44 x 44 px around it.
 */
export const ScanOverlay = memo(function ScanOverlay({
  markers,
  view,
  onPick,
}: ScanOverlayProps) {
  if (!(view.width > 0) || !(view.height > 0)) return null;
  const square = scanSquare(view);
  const placed = placeMarkers(markers, view);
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
            <g key={marker.key} data-marker-outline={marker.key}>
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
                fill="none"
                strokeWidth={style.width}
                strokeLinejoin="miter"
                strokeDasharray={style.dash}
                className={style.stroke}
              />
            </g>
          );
        })}
      </svg>
      {placed.map(({ marker, target, hit }) => (
        <button
          key={marker.key}
          type="button"
          aria-label={markerName(marker)}
          data-marker={marker.key}
          data-marker-role={marker.role}
          onClick={() => onPick(marker)}
          className={cx(
            "absolute z-10 m-0 cursor-pointer rounded-sm border-0 bg-transparent p-0",
            "[-webkit-tap-highlight-color:transparent]",
          )}
          style={{
            left: target.left,
            top: target.top,
            width: target.width,
            height: target.height,
            clipPath: clipPath(hit),
          }}
        />
      ))}
    </>
  );
});
