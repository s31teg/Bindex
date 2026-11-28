import { describe, expect, it } from "vitest";
import {
  boundsOf,
  centreOf,
  frameToVideo,
  frameToView,
  LIVE_PIXELS,
  liveCrop,
  pointInRect,
  scanSquare,
  videoToView,
} from "./geometry";

const near = (actual: { x: number; y: number }, x: number, y: number) => {
  expect(actual.x).toBeCloseTo(x, 6);
  expect(actual.y).toBeCloseTo(y, 6);
};

describe("liveCrop: the part of the picture that is on the screen", () => {
  it("is the middle 1080 x 1080 of a landscape picture in a square box, scaled to the pixel limit (960 x 960)", () => {
    const crop = liveCrop(
      { width: 1920, height: 1080 },
      { width: 576, height: 576 },
    );
    expect(crop).toEqual({
      video: { width: 1920, height: 1080 },
      region: { left: 420, top: 0, width: 1080, height: 1080 },
      frame: { width: 960, height: 960 },
    });
  });

  it("is a tall strip of a landscape picture in a tall phone box, as tall as the picture", () => {
    const crop = liveCrop(
      { width: 1920, height: 1080 },
      { width: 390, height: 779 },
    );
    if (!crop) throw new Error("no crop");
    // The box is 390 x 779: the picture is scaled by 779 / 1080 and its sides are cut off.
    expect(crop.region.top).toBe(0);
    expect(crop.region.height).toBe(1080);
    expect(crop.region.width).toBeCloseTo(390 / (779 / 1080), 6);
    expect(crop.region.left).toBeCloseTo((1920 - crop.region.width) / 2, 6);
    // The strip is 541 x 1080, well under the pixel limit: it is read as it is, not scaled down.
    expect(crop.frame).toEqual({
      width: Math.round(crop.region.width),
      height: 1080,
    });
  });

  it("reads the whole height of a portrait picture, top and bottom included", () => {
    // An iPhone: the camera picture is 1080 x 1920 and the box is 390 x 779.
    const crop = liveCrop(
      { width: 1080, height: 1920 },
      { width: 390, height: 779 },
    );
    if (!crop) throw new Error("no crop");
    expect(crop.region.top).toBe(0);
    expect(crop.region.height).toBe(1920);
    expect(crop.region.width).toBeCloseTo(390 / (779 / 1920), 6);
    // Not a square: the old centred square left the top and bottom fifth of the screen unread.
    expect(crop.frame.width).toBeLessThan(crop.frame.height);
    // Limited by area, not by its long side: 679 x 1357, not 481 x 960. The square on the screen
    // (200 px) is 348 px of the frame, where a long-side limit of 960 gave 246.
    expect(crop.frame.width * crop.frame.height).toBeLessThanOrEqual(
      LIVE_PIXELS + crop.frame.width + crop.frame.height,
    );
    expect(crop.frame.width * crop.frame.height).toBeGreaterThan(
      LIVE_PIXELS * 0.99,
    );
    const squareInFrame = 200 * (crop.frame.width / 390);
    expect(squareInFrame).toBeGreaterThan(340);
    expect(squareInFrame).toBeLessThan(355);
  });

  it("reads a portrait picture that Chrome cut to 720 x 1080 in the same way", () => {
    const crop = liveCrop(
      { width: 720, height: 1080 },
      { width: 390, height: 779 },
    );
    if (!crop) throw new Error("no crop");
    expect(crop.region.top).toBe(0);
    expect(crop.region.height).toBe(1080);
    expect(crop.region.left).toBeGreaterThan(0);
    expect(crop.frame.height).toBe(1080);
  });

  it("reads the strip of a landscape picture that a wide, short box shows", () => {
    const crop = liveCrop(
      { width: 1000, height: 1000 },
      { width: 600, height: 300 },
    );
    expect(crop?.region).toEqual({
      left: 0,
      top: 250,
      width: 1000,
      height: 500,
    });
    expect(crop?.frame).toEqual({ width: 1000, height: 500 });
  });

  it("does not scale a small picture up", () => {
    expect(
      liveCrop({ width: 480, height: 360 }, { width: 360, height: 360 }),
    ).toMatchObject({
      region: { left: 60, top: 0, width: 360, height: 360 },
      frame: { width: 360, height: 360 },
    });
  });

  it("has nothing to read before the camera has a picture or the box has a size", () => {
    const view = { width: 390, height: 779 };
    expect(liveCrop({ width: 0, height: 0 }, view)).toBeNull();
    expect(liveCrop({ width: 640, height: 0 }, view)).toBeNull();
    expect(
      liveCrop({ width: 1920, height: 1080 }, { width: 0, height: 0 }),
    ).toBeNull();
    expect(
      liveCrop({ width: 1920, height: 1080 }, { width: 390, height: 0 }),
    ).toBeNull();
  });

  it("covers every point of the box: its corners map to the corners of the frame", () => {
    for (const video of [
      { width: 1920, height: 1080 },
      { width: 1080, height: 1920 },
      { width: 720, height: 1080 },
      { width: 640, height: 480 },
    ]) {
      for (const view of [
        { width: 390, height: 779 },
        { width: 576, height: 576 },
        { width: 1440, height: 900 },
      ]) {
        const crop = liveCrop(video, view);
        if (!crop) throw new Error("no crop");
        // Inverse of frameToView: the frame's corners are the box's corners (a pixel of rounding).
        const topLeft = frameToView({ x: 0, y: 0 }, crop, view);
        const bottomRight = frameToView(
          { x: crop.frame.width, y: crop.frame.height },
          crop,
          view,
        );
        const pixel = Math.max(
          view.width / crop.frame.width,
          view.height / crop.frame.height,
        );
        expect(Math.abs(topLeft.x)).toBeLessThan(1e-6);
        expect(Math.abs(topLeft.y)).toBeLessThan(1e-6);
        expect(Math.abs(bottomRight.x - view.width)).toBeLessThan(pixel);
        expect(Math.abs(bottomRight.y - view.height)).toBeLessThan(pixel);
        expect(crop.frame.width * crop.frame.height).toBeLessThanOrEqual(
          LIVE_PIXELS + crop.frame.width + crop.frame.height,
        );
      }
    }
  });
});

describe("frameToVideo", () => {
  const crop = liveCrop(
    { width: 1920, height: 1080 },
    { width: 576, height: 576 },
  );
  if (!crop) throw new Error("no crop");

  it("scales the decoded frame back up and adds the region's origin", () => {
    near(frameToVideo({ x: 0, y: 0 }, crop), 420, 0);
    near(frameToVideo({ x: 480, y: 480 }, crop), 960, 540);
    near(frameToVideo({ x: 960, y: 960 }, crop), 1500, 1080);
    // 1080 / 960 = 1.125
    near(frameToVideo({ x: 100, y: 200 }, crop), 420 + 112.5, 225);
  });

  it("is the identity scale when nothing was shrunk", () => {
    const small = liveCrop(
      { width: 480, height: 360 },
      { width: 360, height: 360 },
    );
    if (!small) throw new Error("no crop");
    near(frameToVideo({ x: 10, y: 20 }, small), 70, 20);
  });

  it("maps a portrait picture's frame with a different scale on each axis, from the region's origin", () => {
    // iPhone picture 1080 x 1920 in a 390 x 779 box: a 961 x 1920 region read as 679 x 1357.
    const tall = liveCrop(
      { width: 1080, height: 1920 },
      { width: 390, height: 779 },
    );
    if (!tall) throw new Error("no crop");
    near(frameToVideo({ x: 0, y: 0 }, tall), tall.region.left, 0);
    near(
      frameToVideo({ x: tall.frame.width, y: tall.frame.height }, tall),
      tall.region.left + tall.region.width,
      1920,
    );
    // The middle of the frame is the middle of the picture.
    near(
      frameToVideo({ x: tall.frame.width / 2, y: tall.frame.height / 2 }, tall),
      540,
      960,
    );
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
    const view = { width: 576, height: 576 };
    const crop = liveCrop({ width: 1920, height: 1080 }, view);
    if (!crop) throw new Error("no crop");
    near(frameToView({ x: 0, y: 0 }, crop, view), 0, 0);
    near(frameToView({ x: 960, y: 960 }, crop, view), 576, 576);
    near(frameToView({ x: 480, y: 480 }, crop, view), 288, 288);
  });

  it("maps a tall box exactly: the frame is what the box shows, nothing more and nothing less", () => {
    const view = { width: 390, height: 779 };
    const crop = liveCrop({ width: 1920, height: 1080 }, view);
    if (!crop) throw new Error("no crop");
    // The centre of the frame is the centre of the video is the centre of the box.
    near(
      frameToView(
        { x: crop.frame.width / 2, y: crop.frame.height / 2 },
        crop,
        view,
      ),
      195,
      389.5,
    );
    near(frameToView({ x: 0, y: 0 }, crop, view), 0, 0);
  });

  it("puts a code near the top of a portrait picture near the top of the box", () => {
    // The picture of a phone held upright: 1080 x 1920. A code 100 px from the top is
    // 100 * 779 / 1920 = 40.6 px from the top of the box, well outside the old centred square.
    const view = { width: 390, height: 779 };
    const crop = liveCrop({ width: 1080, height: 1920 }, view);
    if (!crop) throw new Error("no crop");
    // The same point from the frame: the frame y of video y = 100.
    const scale = crop.frame.height / 1920;
    const point = frameToView(
      { x: crop.frame.width / 2, y: 100 * scale },
      crop,
      view,
    );
    expect(point.x).toBeCloseTo(195, 0);
    expect(point.y).toBeCloseTo((100 * 779) / 1920, 3);
    expect(point.y).toBeLessThan(779 * 0.2);
    // And near the bottom.
    const low = frameToView(
      { x: crop.frame.width / 2, y: 1820 * scale },
      crop,
      view,
    );
    expect(low.y).toBeGreaterThan(779 * 0.8);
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
