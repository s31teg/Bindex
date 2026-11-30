import "server-only";
import sharp from "sharp";
import {
  BT_PITCH,
  btSize,
  isBtDiameter,
  THREAD_DIAMETER,
  THREAD_PITCH,
} from "@/lib/part-picture/dimensions";
import type { PictureDrawing } from "@/lib/part-picture/picture-drawing";
import type { PictureRequest } from "@/lib/part-picture/url";
import { tessellate } from "./geometry";
import { lookFor, nylonLook } from "./materials";
import { buildModel, longestDimension } from "./models";
import { type RasteriseOptions, rasterise } from "./rasterise";

/**
 * Draws one picture: the model of the part, rasterised at a size, encoded as
 * WebP with transparency. The look of a picture depends on its size in pixels:
 * a small one has a coarser thread (a true thread is finer than a pixel
 * there), thicker relative edges, fewer facets and more samples per pixel; a
 * large one is cut finely, has the true thread and gets a soft shadow.
 * Nothing here reads the clock or a random number: the same request draws
 * the same picture.
 */

/** Pixel counts the supersampled buffers should not pass (a buffer is about 40 bytes a sample). */
const MAX_SAMPLES = 2_600_000;

/** The thread should be at least about this many pixels from crest to crest, or it turns to grey. */
const MIN_PITCH_PIXELS = 3;

/** The types that stand (seen from above); every other type lies, like a screw on a bench. */
const STANDING: ReadonlySet<string> = new Set([
  "nut",
  "washer",
  "insert",
  "magnet",
  "squarenut",
  "washerdim",
  "nylocnut",
]);

/** The thread pitch that decides how coarse the thread is drawn; null for a part with no thread. */
function pitchOf(drawing: PictureDrawing): number | null {
  switch (drawing.type) {
    case "dowel":
    case "magnet":
    case "plunger":
      return null;
    case "btbhcs":
    case "btshcs": {
      // the address and the decision both keep to the diameters of BT_PITCH
      if (!isBtDiameter(drawing.outerDiameter)) {
        throw new Error("no BT screw of that diameter");
      }
      return BT_PITCH[btSize(drawing.outerDiameter)];
    }
    case "bhcs":
    case "shcs":
    case "fhcs":
    case "nut":
    case "washer":
    case "insert":
    case "squarenut":
    case "washerdim":
    case "nylocnut":
      return THREAD_PITCH[drawing.thread];
  }
}

/** The diameter that sets the depth step at which an edge is drawn. */
function nominalDiameter(drawing: PictureDrawing): number {
  switch (drawing.type) {
    case "dowel":
    case "plunger":
    case "btbhcs":
    case "btshcs":
      return drawing.outerDiameter;
    case "magnet":
      return Math.min(drawing.outerDiameter, 6);
    case "bhcs":
    case "shcs":
    case "fhcs":
    case "nut":
    case "washer":
    case "insert":
    case "squarenut":
    case "washerdim":
    case "nylocnut":
      return THREAD_DIAMETER[drawing.thread];
  }
}

export type DrawSettings = {
  options: RasteriseOptions;
  pitchScale: number;
  detail: number;
};

/** What the size of a request decides: sampling, thread coarseness, facets, line weight, shadow. */
export function settingsFor(request: PictureRequest): DrawSettings {
  const { drawing, size, ratio, scheme } = request;
  const width = size.width * ratio;
  const height = size.height * ratio;
  const px = Math.max(width, height);
  const standing = STANDING.has(drawing.type);

  let ss = px >= 600 ? 2 : px >= 300 ? 3 : px >= 90 ? 4 : 6;
  while (ss > 1 && width * height * ss * ss > MAX_SAMPLES) ss--;

  const big = px >= 300;
  const mid = px >= 90;

  // Pixels per mm the picture will have, to see how fine the true thread would be.
  const pixelsPerMm =
    (0.8 * Math.min(width, 1.7 * height)) / longestDimension(drawing);
  const pitch = pitchOf(drawing);
  const pitchScale =
    pitch === null
      ? 1
      : Math.min(3.5, Math.max(1, MIN_PITCH_PIXELS / (pitch * pixelsPerMm)));

  return {
    pitchScale,
    detail: big ? 1 : mid ? 0.6 : 0.4,
    options: {
      width,
      height,
      ss,
      pose: standing ? "standing" : "lying",
      yaw: standing ? 24 : 38,
      pitch: standing ? 36 : 30,
      look: lookFor(drawing.material, scheme),
      ...(drawing.type === "nylocnut" ? { nylon: nylonLook(scheme) } : {}),
      line: big ? 1.6 : mid ? 0.9 : 0.6,
      edgeAlpha: big ? 0.8 : mid ? 0.6 : 0.45,
      depthJump: Math.max(0.25, (0.5 * nominalDiameter(drawing)) / 3),
      // A shadow is part of the look of a picture shown large (160 CSS pixels and up).
      shadow: Math.max(size.width, size.height) >= 160,
      shadowAlpha: 0.3,
      pad: width > height * 1.4 ? 0.03 : 0.07,
    },
  };
}

/** The raw RGBA of a request (straight alpha), for tests and the encoder. */
export function drawRaw(request: PictureRequest): {
  data: Buffer;
  width: number;
  height: number;
} {
  const settings = settingsFor(request);
  const model = buildModel(request.drawing, {
    pitchScale: settings.pitchScale,
    detail: settings.detail,
  });
  const mesh = tessellate(model.patches);
  const options: RasteriseOptions = { ...settings.options, pose: model.pose };
  return {
    data: rasterise(mesh, options),
    width: options.width,
    height: options.height,
  };
}

/** One picture as a WebP file with transparency. Synchronous work except the encoding. */
export async function drawPicture(request: PictureRequest): Promise<Buffer> {
  const { data, width, height } = drawRaw(request);
  return sharp(data, { raw: { width, height, channels: 4 } })
    .webp({ quality: 90, alphaQuality: 100, effort: 4 })
    .toBuffer();
}
