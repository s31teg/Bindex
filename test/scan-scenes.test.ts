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
import { REPEAT_WINDOW_MS } from "@/components/scan/repeat-filter";
import { classify, pickCandidates } from "@/components/scan/sighting";
import { isGtin } from "@/lib/barcode";
import { CODE_PATTERN } from "@/lib/codes";

/**
 * The fixtures of the live-scanner specs (e2e/27 to 30, 40 to 43) describe where each
 * code is drawn. This test holds them to what their names say, with the app's
 * own square and sighting rules, at the two screen sizes the specs use: the
 * phone's scanner box (390 x 779 px) and the desktop panel (576 x 576 px).
 * Where a scene is wrong, the e2e spec would fail much later and more
 * mysteriously.
 */

const dir = join(__dirname, "../e2e/fixtures");

type Entry = {
  /** A label's short code, or (with a `format`) the text the bars carry. */
  code: string;
  /** A product barcode drawn with zxing-wasm's writer, not a label's QR code. */
  format?: "ean13" | "ean8" | "upca" | "code128";
  /** With a `format`: the symbol with its quiet zones, in clip pixels. */
  width?: number;
  height?: number;
  cx: number;
  cy: number;
  /** Seconds in which the code is drawn (a scene that changes over time). */
  visible?: [number, number][];
  /** Seconds, x, y: where the code is between two times. */
  keys?: [number, number, number][];
};

type Size = { width: number; height: number };

const file = JSON.parse(
  readFileSync(join(dir, "scan-scenes.json"), "utf8"),
) as {
  frame: Size;
  modules: number;
  quietModules: number;
  scale: number;
  scenes: Record<
    string,
    {
      file: string;
      /** Seconds: the scene changes over time and loops. */
      duration?: number;
      /** The clip's own size, when it is not the common one. */
      frame?: Size;
      /** What Chrome delivers of the clip (it cuts a 720 x 1280 file to 720 x 1080). */
      video?: Size;
      codes: Entry[];
    }
  >;
  photos: Record<
    string,
    {
      file: string;
      frame: Size;
      codes: { code: string; cx: number; cy: number }[];
    }
  >;
};

const views = {
  phone: { width: 390, height: 779 },
  desktop: { width: 576, height: 576 },
};

/** The clip a scene is drawn on, and the picture the browser gets from it. */
function pictureOf(name: string) {
  const scene = file.scenes[name];
  if (!scene) throw new Error(name);
  const frame = scene.frame ?? file.frame;
  const video = scene.video ?? frame;
  return {
    scene,
    frame,
    video,
    // The cut-off at the top and the left, in clip pixels.
    cutX: (frame.width - video.width) / 2,
    cutY: (frame.height - video.height) / 2,
  };
}

/**
 * How far a symbol reaches from its centre, in clip pixels, quiet zones not
 * counted: a QR code is `modules x scale` square; a product barcode carries its
 * own size (its quiet zones are 9 modules of 3 px each side).
 */
function halfSize(entry: Entry): { x: number; y: number } {
  if (entry.format) {
    const quiet = 9 * 3;
    return {
      x: ((entry.width ?? 0) - 2 * quiet) / 2,
      y: ((entry.height ?? 0) - 0) / 2,
    };
  }
  const half = (file.modules * file.scale) / 2;
  return { x: half, y: half };
}

/** The extent of a symbol with its quiet zones, in clip pixels. */
function extentOf(entry: Entry): { width: number; height: number } {
  if (entry.format) {
    return { width: entry.width ?? 0, height: entry.height ?? 0 };
  }
  const side = (file.modules + 2 * file.quietModules) * file.scale;
  return { width: side, height: side };
}

/** The four corners of a code's symbol, in clip pixels, mapped to the view as the page maps them. */
function onView(
  name: string,
  entry: Entry,
  view: Size,
): { value: string; points: Point[] } {
  const { video, cutX, cutY } = pictureOf(name);
  const half = halfSize(entry);
  const corners = [
    { x: entry.cx - half.x, y: entry.cy - half.y },
    { x: entry.cx + half.x, y: entry.cy - half.y },
    { x: entry.cx + half.x, y: entry.cy + half.y },
    { x: entry.cx - half.x, y: entry.cy + half.y },
  ];
  return {
    value: "",
    points: corners.map((corner) =>
      videoToView({ x: corner.x - cutX, y: corner.y - cutY }, video, view),
    ),
  };
}

function sight(sceneName: string, size: keyof typeof views) {
  const { scene } = pictureOf(sceneName);
  const view = views[size];
  return classify(
    scene.codes.map((entry) => ({
      ...onView(sceneName, entry, view),
      // A label's QR code carries its address; a product barcode carries its own number.
      value: entry.format
        ? entry.code
        : `HTTPS://BINDEX.EXAMPLE.COM/I/${entry.code}`,
    })),
    scanSquare(view),
  );
}

/** Every place a code is drawn: where it is held, and each key of its path. */
const placesOf = (entry: Entry) => [
  { x: entry.cx, y: entry.cy },
  ...(entry.keys ?? []).map(([, x, y]) => ({ x, y })),
];

describe("the scenes of the live-scanner specs", () => {
  it("name files that exist, with codes the app accepts, each used once", () => {
    const codes: string[] = [];
    for (const item of [
      ...Object.values(file.scenes),
      ...Object.values(file.photos),
    ]) {
      expect(existsSync(join(dir, item.file)), item.file).toBe(true);
      for (const entry of item.codes as Entry[]) {
        if (entry.format) {
          // A product barcode: the text the bars carry is a valid GTIN, and it has its own size.
          expect(entry.format, entry.code).toBe("ean13");
          expect(isGtin(entry.code), entry.code).toBe(true);
          expect(entry.code, entry.code).toMatch(/^\d{13}$/);
          expect(entry.width, entry.code).toBe((95 + 2 * 9) * 3);
          expect(entry.height, entry.code).toBeGreaterThan(0);
        } else {
          expect(entry.code, entry.code).toMatch(CODE_PATTERN);
        }
        codes.push(entry.code);
      }
    }
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("draw every symbol, quiet zone included, inside the frame and clear of its neighbours", () => {
    for (const [name, scene] of Object.entries(file.scenes)) {
      const { frame } = pictureOf(name);
      for (const entry of scene.codes) {
        const { width, height } = extentOf(entry);
        for (const place of placesOf(entry)) {
          expect(place.x - width / 2, name).toBeGreaterThanOrEqual(0);
          expect(place.x + width / 2, name).toBeLessThanOrEqual(frame.width);
          expect(place.y - height / 2, name).toBeGreaterThanOrEqual(0);
          expect(place.y + height / 2, name).toBeLessThanOrEqual(frame.height);
        }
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

  it("keep every code in the part of the picture that the phone shows, and so in the part the decoder reads", () => {
    for (const [name, scene] of Object.entries(file.scenes)) {
      const { video, cutX, cutY } = pictureOf(name);
      const crop = liveCrop(video, views.phone);
      if (!crop) throw new Error("no crop");
      for (const entry of scene.codes) {
        const half = halfSize(entry);
        for (const place of placesOf(entry)) {
          const x = place.x - cutX;
          const y = place.y - cutY;
          // Decoded: the whole symbol is inside the region read (the part of the picture on the screen).
          expect(x - half.x, name).toBeGreaterThanOrEqual(crop.region.left);
          expect(x + half.x, name).toBeLessThanOrEqual(
            crop.region.left + crop.region.width,
          );
          expect(y - half.y, name).toBeGreaterThanOrEqual(crop.region.top);
          expect(y + half.y, name).toBeLessThanOrEqual(
            crop.region.top + crop.region.height,
          );
          // Shown: on the phone's box.
          const shown = videoToView({ x, y }, video, views.phone);
          expect(shown.x, name).toBeGreaterThan(0);
          expect(shown.x, name).toBeLessThan(views.phone.width);
          expect(shown.y, name).toBeGreaterThan(0);
          expect(shown.y, name).toBeLessThan(views.phone.height);
        }
      }
    }
  });

  it("agree with the frame mapping the page uses", () => {
    // The frame's middle is the picture's middle on both boxes.
    for (const view of Object.values(views)) {
      const crop = liveCrop(file.frame, view);
      if (!crop) throw new Error("no crop");
      const middle = frameToView(
        { x: crop.frame.width / 2, y: crop.frame.height / 2 },
        crop,
        view,
      );
      expect(middle.x).toBeCloseTo(view.width / 2, 6);
      expect(middle.y).toBeCloseTo(view.height / 2, 6);
    }
  });

  it("time the scenes that change in whole loops of the 30 frames a second Chrome plays", () => {
    for (const [name, scene] of Object.entries(file.scenes)) {
      if (scene.duration === undefined) continue;
      expect(Number.isInteger(scene.duration * 30), name).toBe(true);
      for (const entry of scene.codes) {
        for (const [from, to] of entry.visible ?? []) {
          expect(from, name).toBeGreaterThanOrEqual(0);
          expect(to, name).toBeLessThanOrEqual(scene.duration);
          expect(to, name).toBeGreaterThan(from);
        }
        for (const [index, key] of (entry.keys ?? []).entries()) {
          const [before] = (entry.keys ?? [])[index - 1] ?? [-1];
          expect(key[0], name).toBeGreaterThan(before);
        }
      }
    }
  });

  it("make the scenes mean what their names say", () => {
    const loop = (name: string) => {
      const scene = file.scenes[name];
      if (!scene?.duration) throw new Error(name);
      return scene;
    };
    // return: the label is gone for longer than the repeat window (3.75 s) and a slow reading, and in view for long enough to be taken.
    const back = loop("return").codes[0]?.visible?.[0];
    expect(back).toBeDefined();
    expect(
      ((loop("return").duration ?? 0) - (back?.[1] ?? 0)) * 1000,
    ).toBeGreaterThanOrEqual(REPEAT_WINDOW_MS + 500);
    expect((back?.[1] ?? 0) - (back?.[0] ?? 0)).toBeGreaterThanOrEqual(3);
    // flicker: the second label is missing for 1.2 s of every loop (longer than a glare of 1.0 s, shorter than the 1.5 s a vanished label keeps blocking), the first never.
    const flicker = loop("flicker");
    const [first, second] = flicker.codes;
    expect(first?.visible).toEqual([[0, flicker.duration]]);
    expect(
      (flicker.duration ?? 0) - (second?.visible?.[0]?.[1] ?? 0),
    ).toBeCloseTo(1.2, 6);
    // slide: the label crosses the whole square (277 clip px wide on the phone) fast, comes back out of it, pans slowly
    // from outside the square into it and across (about two thirds of a label size a second, a label being 125 clip px:
    // no stillness before the pan, so the dwell can only start inside the square), then is held in it.
    const slide = loop("slide").codes[0];
    const keys = slide?.keys ?? [];
    const speeds = keys.slice(1).map(([t, x], index) => {
      const [t0, x0] = keys[index] ?? [0, 0, 0];
      return Math.abs(x - x0) / (t - t0);
    });
    const label = file.modules * file.scale;
    expect(speeds).toHaveLength(4);
    // The two fast legs go faster than 150 clip px a second.
    expect(speeds.slice(0, 2).every((speed) => speed > 150)).toBe(true);
    // The slow pan is between 0.5 and 0.7 label sizes a second: slower than a sweep, faster than "held".
    expect(speeds[2] ?? 0).toBeGreaterThan(0.5 * label);
    expect(speeds[2] ?? 0).toBeLessThan(0.7 * label);
    const [, panFrom] = keys[2] ?? [0, 0];
    const [, panTo] = keys[3] ?? [0, 0];
    // It starts outside the square, on the left, and ends inside it.
    expect(panFrom).toBeLessThan(960 - 277 / 2);
    expect(panTo).toBeGreaterThan(960 - 277 / 2);
    expect(panTo).toBeLessThan(960 + 277 / 2);
    // The last leg is held still.
    expect(speeds[3]).toBe(0);
    expect(Math.min(...keys.map(([, x]) => x))).toBeLessThan(960 - 277 / 2);
    expect(Math.max(...keys.map(([, x]) => x))).toBeGreaterThan(960 + 277 / 2);
  });

  for (const size of ["phone", "desktop"] as const) {
    describe(`at the ${size}'s size`, () => {
      it("two-inside: both labels are in the square, so nothing is taken by itself", () => {
        const sighting = sight("two-inside", size);
        expect(sighting.placed.map((code) => code.inSquare)).toEqual([
          true,
          true,
        ]);
        expect(sighting.candidates).toHaveLength(2);
      });

      it("inside-outside: one label is in the square and is the one candidate, the other is outside", () => {
        const sighting = sight("inside-outside", size);
        expect(sighting.placed.map((code) => code.inSquare)).toEqual([
          true,
          false,
        ]);
        expect(sighting.candidates.map((code) => code.key)).toEqual(["SCANC1"]);
      });

      it("only-outside: the one label is outside the square, so nothing is taken", () => {
        const sighting = sight("only-outside", size);
        expect(sighting.placed.map((code) => code.inSquare)).toEqual([false]);
        expect(sighting.candidates).toEqual([]);
      });

      it("return and slide: the one label is held in the square", () => {
        for (const name of ["return", "slide"]) {
          const sighting = sight(name, size);
          expect(sighting.candidates, name).toHaveLength(1);
        }
      });

      it("barcode: the one product barcode is in the square, so it is the one candidate", () => {
        const sighting = sight("barcode", size);
        expect(sighting.placed.map((code) => code.inSquare)).toEqual([true]);
        expect(sighting.candidates.map((code) => code.key)).toEqual([
          "5012345678900",
        ]);
        // It is not a Bindex label: its key is its own text.
        expect(sighting.candidates[0]?.label).toBeNull();
      });

      it("flicker: both labels are in the square, so the first is never alone unless the second has been gone", () => {
        const sighting = sight("flicker", size);
        expect(sighting.placed.map((code) => code.inSquare)).toEqual([
          true,
          true,
        ]);
        expect(
          pickCandidates(sighting.placed.filter((c) => c.inSquare)),
        ).toHaveLength(2);
      });
    });
  }

  it("portrait: both labels are in view and outside the square, at the top and at the bottom of the phone's screen", () => {
    const sighting = sight("portrait", "phone");
    expect(sighting.placed.map((code) => code.inSquare)).toEqual([
      false,
      false,
    ]);
    const [top, bottom] = sighting.placed;
    // The top label is in the top fifth of the 779 px screen, the other in the bottom fifth: the
    // part the old centred square never read (it read only the middle two thirds of the picture).
    expect(top?.centre.y ?? 999).toBeLessThan(779 * 0.2);
    expect(bottom?.centre.y ?? 0).toBeGreaterThan(779 * 0.8);
    const { video, cutY } = pictureOf("portrait");
    const oldSquare = {
      top: (video.height - video.width) / 2,
      bottom: (video.height + video.width) / 2,
    };
    for (const entry of pictureOf("portrait").scene.codes) {
      const y = entry.cy - cutY;
      expect(y < oldSquare.top + 62 || y > oldSquare.bottom - 62).toBe(true);
    }
  });
});
