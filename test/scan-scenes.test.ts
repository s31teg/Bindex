import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  frameToView,
  liveCrop,
  type Point,
  scanSquare,
  videoToView,
} from "@/components/scan/geometry";
import { classify } from "@/components/scan/sighting";
import { CODE_PATTERN } from "@/lib/codes";

/**
 * The fixtures of the live-scanner specs (e2e/27 to 30) describe where each
 * code is drawn. This test holds them to what their names say, with the app's
 * own square and sighting rules, at the two screen sizes the specs use: the
 * phone's scanner box (390 x 779 px) and the desktop panel (576 x 576 px).
 * Where a scene is wrong, the e2e spec would fail much later and more
 * mysteriously.
 */

const dir = join(__dirname, "../e2e/fixtures");
const file = JSON.parse(
  readFileSync(join(dir, "scan-scenes.json"), "utf8"),
) as {
  frame: { width: number; height: number };
  modules: number;
  quietModules: number;
  scale: number;
  scenes: Record<
    string,
    { file: string; codes: { code: string; cx: number; cy: number }[] }
  >;
  photos: Record<
    string,
    {
      file: string;
      frame: { width: number; height: number };
      codes: { code: string; cx: number; cy: number }[];
    }
  >;
};

const views = {
  phone: { width: 390, height: 779 },
  desktop: { width: 576, height: 576 },
};

/** The four corners of a code's symbol, in clip pixels, mapped to the view as the page maps them. */
function onView(
  entry: { cx: number; cy: number },
  view: { width: number; height: number },
): { value: string; points: Point[] } {
  const half = (file.modules * file.scale) / 2;
  const corners = [
    { x: entry.cx - half, y: entry.cy - half },
    { x: entry.cx + half, y: entry.cy - half },
    { x: entry.cx + half, y: entry.cy + half },
    { x: entry.cx - half, y: entry.cy + half },
  ];
  const video = file.frame;
  return {
    value: "",
    points: corners.map((corner) => videoToView(corner, video, view)),
  };
}

function sight(sceneName: string, size: keyof typeof views) {
  const scene = file.scenes[sceneName];
  if (!scene) throw new Error(sceneName);
  const view = views[size];
  return classify(
    scene.codes.map((entry) => ({
      ...onView(entry, view),
      value: `HTTPS://BINDEX.EXAMPLE.COM/I/${entry.code}`,
    })),
    scanSquare(view),
  );
}

describe("the scenes of the live-scanner specs", () => {
  it("name files that exist, with codes the app accepts, each used once", () => {
    const codes: string[] = [];
    for (const item of [
      ...Object.values(file.scenes),
      ...Object.values(file.photos),
    ]) {
      expect(existsSync(join(dir, item.file)), item.file).toBe(true);
      for (const entry of item.codes) {
        expect(entry.code, entry.code).toMatch(CODE_PATTERN);
        codes.push(entry.code);
      }
    }
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("draw every symbol, quiet zone included, inside the frame and clear of its neighbours", () => {
    const side = (file.modules + 2 * file.quietModules) * file.scale;
    for (const [name, scene] of Object.entries(file.scenes)) {
      for (const entry of scene.codes) {
        expect(entry.cx - side / 2, name).toBeGreaterThanOrEqual(0);
        expect(entry.cx + side / 2, name).toBeLessThanOrEqual(file.frame.width);
        expect(entry.cy - side / 2, name).toBeGreaterThanOrEqual(0);
        expect(entry.cy + side / 2, name).toBeLessThanOrEqual(
          file.frame.height,
        );
      }
      for (const [index, a] of scene.codes.entries()) {
        for (const b of scene.codes.slice(index + 1)) {
          const gap = Math.max(Math.abs(a.cx - b.cx), Math.abs(a.cy - b.cy));
          // Their symbols (without quiet zones) are at least a quiet zone apart.
          expect(gap, name).toBeGreaterThanOrEqual(
            file.modules * file.scale + file.quietModules * file.scale,
          );
        }
      }
    }
  });

  it("keep every code inside the part of the clip the decoder reads and the phone shows", () => {
    const crop = liveCrop(file.frame);
    if (!crop) throw new Error("no crop");
    for (const scene of Object.values(file.scenes)) {
      for (const entry of scene.codes) {
        // Decoded: the middle 1080 x 1080 of the 1920 x 1080 clip.
        expect(entry.cx).toBeGreaterThan(crop.originX);
        expect(entry.cx).toBeLessThan(crop.originX + crop.side);
        // Shown: the middle 540 px of its width on the phone's box.
        const left = videoToView(
          { x: entry.cx, y: entry.cy },
          file.frame,
          views.phone,
        );
        expect(left.x).toBeGreaterThan(0);
        expect(left.x).toBeLessThan(views.phone.width);
        expect(left.y).toBeGreaterThan(0);
        expect(left.y).toBeLessThan(views.phone.height);
      }
    }
  });

  it("agree with the frame mapping the page uses", () => {
    // The frame's middle is the clip's middle on both boxes.
    const crop = liveCrop(file.frame);
    if (!crop) throw new Error("no crop");
    for (const view of Object.values(views)) {
      const middle = frameToView(
        { x: crop.size / 2, y: crop.size / 2 },
        crop,
        view,
      );
      expect(middle.x).toBeCloseTo(view.width / 2, 6);
      expect(middle.y).toBeCloseTo(view.height / 2, 6);
    }
  });

  for (const size of ["phone", "desktop"] as const) {
    describe(`at the ${size}'s size`, () => {
      it("two-inside: both labels are in the square, so nothing is taken by itself", () => {
        const sighting = sight("two-inside", size);
        expect(sighting.placed.map((code) => code.inSquare)).toEqual([
          true,
          true,
        ]);
        expect(sighting.target).toBeNull();
      });

      it("inside-outside: one label is in the square and is the target, the other is outside", () => {
        const sighting = sight("inside-outside", size);
        expect(sighting.placed.map((code) => code.inSquare)).toEqual([
          true,
          false,
        ]);
        expect(sighting.target?.key).toBe("SCANC1");
      });

      it("only-outside: the one label is outside the square, so nothing is taken", () => {
        const sighting = sight("only-outside", size);
        expect(sighting.placed.map((code) => code.inSquare)).toEqual([false]);
        expect(sighting.target).toBeNull();
      });
    });
  }
});
