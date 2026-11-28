import { describe, expect, it } from "vitest";
import {
  boundsOf,
  centreOf,
  frameToVideo,
  frameToView,
  liveCrop,
  pointInRect,
  scanSquare,
  videoToView,
} from "./geometry";

const near = (actual: { x: number; y: number }, x: number, y: number) => {
  expect(actual.x).toBeCloseTo(x, 6);
  expect(actual.y).toBeCloseTo(y, 6);
};

describe("liveCrop", () => {
  it("cuts the largest centred square from a landscape picture and scales it to 960", () => {
    expect(liveCrop({ width: 1920, height: 1080 })).toEqual({
      video: { width: 1920, height: 1080 },
      side: 1080,
      originX: 420,
      originY: 0,
      size: 960,
    });
  });

  it("cuts it from the middle of a portrait picture", () => {
    expect(liveCrop({ width: 1080, height: 1920 })).toMatchObject({
      side: 1080,
      originX: 0,
      originY: 420,
      size: 960,
    });
  });

  it("does not scale a small picture up", () => {
    expect(liveCrop({ width: 480, height: 360 })).toMatchObject({
      side: 360,
      originX: 60,
      originY: 0,
      size: 360,
    });
  });

  it("has nothing to cut before the camera has a picture", () => {
    expect(liveCrop({ width: 0, height: 0 })).toBeNull();
    expect(liveCrop({ width: 640, height: 0 })).toBeNull();
  });
});

describe("frameToVideo", () => {
  const crop = liveCrop({ width: 1920, height: 1080 });
  if (!crop) throw new Error("no crop");

  it("scales the decoded frame back up and adds the crop's origin", () => {
    near(frameToVideo({ x: 0, y: 0 }, crop), 420, 0);
    near(frameToVideo({ x: 480, y: 480 }, crop), 960, 540);
    near(frameToVideo({ x: 960, y: 960 }, crop), 1500, 1080);
    // 1080 / 960 = 1.125
    near(frameToVideo({ x: 100, y: 200 }, crop), 420 + 112.5, 225);
  });

  it("is the identity scale when nothing was shrunk", () => {
    const small = liveCrop({ width: 480, height: 360 });
    if (!small) throw new Error("no crop");
    near(frameToVideo({ x: 10, y: 20 }, small), 70, 20);
  });
});

describe("videoToView (object-fit: cover)", () => {
  it("fills a tall phone box from a landscape picture, cutting both sides", () => {
    const video = { width: 1920, height: 1080 };
    const view = { width: 390, height: 779 };
    const scale = 779 / 1080;
    // The middle of the picture is the middle of the box.
    near(videoToView({ x: 960, y: 540 }, video, view), 195, 389.5);
    // The picture is 1385 px wide on screen; 497.5 px are cut from each side.
    near(
      videoToView({ x: 0, y: 0 }, video, view),
      -(1920 * scale - 390) / 2,
      0,
    );
    near(
      videoToView({ x: 1920, y: 1080 }, video, view),
      390 + (1920 * scale - 390) / 2,
      779,
    );
  });

  it("fills a tall phone box from a portrait picture, cutting the top and bottom", () => {
    const video = { width: 1080, height: 1920 };
    const view = { width: 390, height: 779 };
    const scale = 779 / 1920; // taller than the width ratio 390 / 1080
    near(videoToView({ x: 540, y: 960 }, video, view), 195, 389.5);
    near(
      videoToView({ x: 0, y: 0 }, video, view),
      -(1080 * scale - 390) / 2,
      0,
    );
  });

  it("cuts the top and bottom of a landscape picture in a wide, short box", () => {
    const video = { width: 1000, height: 1000 };
    const view = { width: 600, height: 300 };
    // scale 0.6: 600 x 600 on screen, 150 px cut from the top and from the bottom.
    near(videoToView({ x: 0, y: 0 }, video, view), 0, -150);
    near(videoToView({ x: 500, y: 500 }, video, view), 300, 150);
  });

  it("maps an exactly fitting box one to one, scaled", () => {
    near(
      videoToView(
        { x: 200, y: 100 },
        { width: 400, height: 200 },
        { width: 800, height: 400 },
      ),
      400,
      200,
    );
  });
});

describe("frameToView", () => {
  it("maps the decoded frame onto a square box exactly", () => {
    // A 576 px square box over a 1920 x 1080 picture shows the middle 1080 x 1080,
    // which is exactly what the decoder reads.
    const crop = liveCrop({ width: 1920, height: 1080 });
    if (!crop) throw new Error("no crop");
    const view = { width: 576, height: 576 };
    near(frameToView({ x: 0, y: 0 }, crop, view), 0, 0);
    near(frameToView({ x: 960, y: 960 }, crop, view), 576, 576);
    near(frameToView({ x: 480, y: 480 }, crop, view), 288, 288);
  });

  it("puts the decoded frame in the middle of a tall box, with the video's sides cut off", () => {
    const crop = liveCrop({ width: 1920, height: 1080 });
    if (!crop) throw new Error("no crop");
    const view = { width: 390, height: 779 };
    // The centre of the frame is the centre of the video is the centre of the box.
    near(frameToView({ x: 480, y: 480 }, crop, view), 195, 389.5);
    // The frame's left edge is the video's x = 420, which the box cuts off.
    const left = frameToView({ x: 0, y: 0 }, crop, view);
    expect(left.x).toBeLessThan(0);
    expect(left.y).toBeCloseTo(0, 6);
  });

  it("a code 100 decoded pixels right of the centre is 112.5 video pixels, then scaled", () => {
    const crop = liveCrop({ width: 1920, height: 1080 });
    if (!crop) throw new Error("no crop");
    const view = { width: 390, height: 779 };
    const scale = 779 / 1080;
    const point = frameToView({ x: 580, y: 480 }, crop, view);
    near(point, 195 + 112.5 * scale, 389.5);
  });
});

describe("scanSquare", () => {
  it("is 200 px in the middle of the box", () => {
    expect(scanSquare({ width: 390, height: 779 })).toEqual({
      left: 95,
      top: 289.5,
      width: 200,
      height: 200,
    });
  });

  it("shrinks in a very small box, never past 70% of its shorter side", () => {
    expect(scanSquare({ width: 240, height: 300 }).width).toBe(168);
    expect(scanSquare({ width: 0, height: 0 }).width).toBe(0);
  });
});

describe("pointInRect, centreOf, boundsOf", () => {
  const rect = { left: 10, top: 10, width: 100, height: 50 };

  it("includes the edges and nothing beyond", () => {
    expect(pointInRect({ x: 10, y: 10 }, rect)).toBe(true);
    expect(pointInRect({ x: 110, y: 60 }, rect)).toBe(true);
    expect(pointInRect({ x: 110.1, y: 30 }, rect)).toBe(false);
    expect(pointInRect({ x: 50, y: 9.9 }, rect)).toBe(false);
  });

  it("takes the middle of an outline as the mean of its corners", () => {
    const quad = [
      { x: 0, y: 0 },
      { x: 40, y: 8 },
      { x: 36, y: 44 },
      { x: -4, y: 36 },
    ];
    expect(centreOf(quad)).toEqual({ x: 18, y: 22 });
    expect(boundsOf(quad)).toEqual({ left: -4, top: 0, width: 44, height: 44 });
  });
});
