import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  canonicalDrawing,
  type PartDrawing,
  type PartMaterial,
  type PartType,
} from "@/lib/part-picture";
import {
  type ColourScheme,
  PICTURE_SIZES,
  type PictureRatio,
  type PictureRequest,
} from "@/lib/part-picture/url";
import { drawPicture, drawRaw, settingsFor } from "./draw";
import { tessellate } from "./geometry";
import { buildModel } from "./models";

/**
 * Rendering tests that do not depend on exact bytes (processors differ in the
 * last bit of a float): they measure what a picture covers and how bright it
 * is, within bounds that any correct drawing meets.
 */

const size = (width: number, height: number) =>
  PICTURE_SIZES.find(
    (s) => s.width === width && s.height === height,
  ) as (typeof PICTURE_SIZES)[number];

const drawing = (
  type: PartType,
  material: PartMaterial = "steel",
  length: number | null = null,
  outerDiameter: number | null = null,
): PartDrawing =>
  canonicalDrawing({
    type,
    thread: "M3",
    length:
      type === "nut" || type === "washer"
        ? null
        : (length ?? (type === "insert" ? 4 : 8)),
    outerDiameter: type === "insert" ? (outerDiameter ?? 5) : null,
    material,
  });

const request = (
  d: PartDrawing,
  w = 64,
  h = 64,
  ratio: PictureRatio = 1,
  scheme: ColourScheme = "light",
): PictureRequest => ({ drawing: d, size: size(w, h), ratio, scheme });

type Measure = {
  width: number;
  height: number;
  /** Share of pixels that are mostly opaque. */
  coverage: number;
  /** Bounding box of the opaque pixels. */
  box: { x0: number; y0: number; x1: number; y1: number };
  /** Mean brightness 0 to 1 of the opaque pixels. */
  brightness: number;
};

function measure(req: PictureRequest): Measure {
  const { data, width, height } = drawRaw(req);
  let covered = 0;
  let sum = 0;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if ((data[o + 3] as number) < 128) continue;
      covered++;
      sum +=
        ((data[o] as number) +
          (data[o + 1] as number) +
          (data[o + 2] as number)) /
        3 /
        255;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return {
    width,
    height,
    coverage: covered / (width * height),
    box: { x0, y0, x1, y1 },
    brightness: covered ? sum / covered : 0,
  };
}

const TYPES: PartType[] = ["bhcs", "shcs", "fhcs", "nut", "washer", "insert"];

describe("a drawn picture", () => {
  it.each(
    TYPES.flatMap((type) => [64, 120].map((px) => [type, px] as const)),
  )("%s at %i px covers a sensible part of a picture of the asked size", (type, px) => {
    const m = measure(request(drawing(type), px, px));
    expect([m.width, m.height]).toEqual([px, px]);
    expect(m.coverage).toBeGreaterThan(0.06);
    expect(m.coverage).toBeLessThan(0.7);
    // it is inside the frame with a margin, and fills most of the long side
    const w = m.box.x1 - m.box.x0 + 1;
    const h = m.box.y1 - m.box.y0 + 1;
    // a margin is kept on every side
    expect(m.box.x0).toBeGreaterThan(0);
    expect(m.box.y0).toBeGreaterThan(0);
    expect(m.box.x1).toBeLessThan(px - 1);
    expect(m.box.y1).toBeLessThan(px - 1);
    expect(Math.max(w, h)).toBeGreaterThan(px * 0.6);
    expect(Math.max(w, h)).toBeLessThanOrEqual(px);
    expect(m.brightness).toBeGreaterThan(0.18);
    expect(m.brightness).toBeLessThan(0.95);
    // centred, to within a tenth of the size
    expect(Math.abs((m.box.x0 + m.box.x1) / 2 - px / 2)).toBeLessThan(px * 0.1);
    expect(Math.abs((m.box.y0 + m.box.y1) / 2 - px / 2)).toBeLessThan(px * 0.1);
  });

  it("is drawn at the pixel size of the size times the ratio", () => {
    for (const [w, h, ratio] of [
      [44, 24, 1],
      [44, 24, 3],
      [40, 40, 2],
    ] as const) {
      const m = measure(request(drawing("bhcs"), w, h, ratio));
      expect([m.width, m.height]).toEqual([w * ratio, h * ratio]);
      expect(m.coverage).toBeGreaterThan(0.05);
    }
  });

  it("fits a screw into the 44 by 24 strip", () => {
    const m = measure(request(drawing("bhcs"), 44, 24));
    const w = m.box.x1 - m.box.x0 + 1;
    const h = m.box.y1 - m.box.y0 + 1;
    expect(w).toBeGreaterThan(44 * 0.6);
    expect(h).toBeGreaterThan(24 * 0.3);
    expect(m.box.y1).toBeLessThan(24);
  });

  it("draws a longer screw as a longer box", () => {
    const aspect = (length: number) => {
      const { box } = measure(
        request(drawing("shcs", "steel", length), 120, 120),
      );
      return (box.x1 - box.x0 + 1) / (box.y1 - box.y0 + 1);
    };
    const short = aspect(5);
    const mid = aspect(12);
    // (a screw wider than the picture is scaled down to fit, so its shape stops
    // changing a little beyond 12 mm: the long one is a clearly longer shape still)
    const long = aspect(50);
    expect(mid).toBeGreaterThan(short * 1.15);
    expect(long).toBeGreaterThan(mid * 1.0);
    // and a long screw covers a smaller share of its square than a short one
    const coverage = (length: number) =>
      measure(request(drawing("shcs", "steel", length), 120, 120)).coverage;
    expect(coverage(25)).toBeLessThan(coverage(5));
  });

  it("draws a black part clearly darker than a steel one in the dark scheme too", () => {
    // The black finish is lifted only by a rim light and light edges, not by a grey body:
    // on the dark surface it must still read as black next to steel.
    for (const type of TYPES) {
      const black = measure(
        request(drawing(type, "black"), 120, 120, 1, "dark"),
      ).brightness;
      const steel = measure(
        request(drawing(type, "steel"), 120, 120, 1, "dark"),
      ).brightness;
      expect(black, type).toBeLessThan(steel * 0.55);
    }
    // At list size too (the 40 px picture of every row)
    const black40 = measure(
      request(drawing("bhcs", "black", 8), 40, 40, 1, "dark"),
    ).brightness;
    const steel40 = measure(
      request(drawing("bhcs", "steel", 8), 40, 40, 1, "dark"),
    ).brightness;
    expect(black40).toBeLessThan(steel40 * 0.65);
  });

  it("draws a black part darker than a steel one, and brass warm", () => {
    const black = measure(
      request(drawing("nut", "black"), 120, 120),
    ).brightness;
    const steel = measure(
      request(drawing("nut", "steel"), 120, 120),
    ).brightness;
    expect(black).toBeLessThan(steel - 0.1);
    const { data, width, height } = drawRaw(
      request(drawing("nut", "brass"), 120, 120),
    );
    let r = 0;
    let b = 0;
    for (let i = 0; i < width * height; i++) {
      if ((data[i * 4 + 3] as number) < 128) continue;
      r += data[i * 4] as number;
      b += data[i * 4 + 2] as number;
    }
    expect(r).toBeGreaterThan(b * 1.4);
  });

  it("keeps the part visible against each surface", () => {
    // The dark scheme is drawn for #17181C: the outline and highlights of a black part
    // must be clearly lighter than it, though its body stays dark. The light scheme is
    // drawn for white: a black part must be clearly darker.
    const surfaceDark = (0x17 + 0x18 + 0x1c) / 3 / 255;
    for (const type of TYPES) {
      const { data } = drawRaw(
        request(drawing(type, "black"), 120, 120, 1, "dark"),
      );
      let covered = 0;
      let lit = 0;
      for (let i = 0; i < data.length; i += 4) {
        if ((data[i + 3] as number) < 128) continue;
        covered++;
        const b =
          ((data[i] as number) +
            (data[i + 1] as number) +
            (data[i + 2] as number)) /
          765;
        if (b > surfaceDark + 0.2) lit++;
      }
      expect(lit / covered, type).toBeGreaterThan(0.08);
    }
    const light = measure(
      request(drawing("shcs", "black"), 120, 120, 1, "light"),
    );
    expect(light.brightness).toBeLessThan(0.6);
  });

  it("gives the same picture twice in one run", () => {
    for (const type of TYPES) {
      const a = drawRaw(request(drawing(type), 64, 64, 2, "dark"));
      const b = drawRaw(request(drawing(type), 64, 64, 2, "dark"));
      expect(a.data.equals(b.data), type).toBe(true);
    }
  });

  it("keeps the thread of a list-size picture fine, as on the approved sheet", () => {
    // At 40 px a true M3 thread is under two pixels from crest to crest. It is
    // coarsened so that it still shows, but by a factor of about two, not four:
    // the coarse 3.5 times made an M3x8 look like a self-tapping screw.
    const s = settingsFor(request(drawing("bhcs", "steel", 8), 40, 40, 1));
    expect(s.pitchScale).toBeGreaterThan(1.3);
    expect(s.pitchScale).toBeLessThan(2.4);
  });

  it("draws a soft shadow only on the large sizes", () => {
    expect(
      settingsFor(request(drawing("bhcs"), 120, 120, 3)).options.shadow,
    ).toBe(false);
    expect(settingsFor(request(drawing("bhcs"), 160, 160)).options.shadow).toBe(
      true,
    );
    expect(
      settingsFor(request(drawing("bhcs"), 256, 256, 2)).options.shadow,
    ).toBe(true);
  });

  it("keeps the supersampled buffers bounded at the largest size", () => {
    const s = settingsFor(
      request(drawing("bhcs", "steel", 100), 256, 256, 3),
    ).options;
    expect(s.width * s.ss * s.height * s.ss).toBeLessThanOrEqual(2_600_000);
    expect(s.ss).toBeGreaterThanOrEqual(1);
  });

  it("draws a long M10 screw and the biggest part without trouble", () => {
    const d = canonicalDrawing({
      type: "shcs",
      thread: "M10",
      length: 100,
      outerDiameter: null,
      material: "steel",
    });
    const m = measure(request(d, 64, 64));
    expect(m.coverage).toBeGreaterThan(0.03);
    const w = canonicalDrawing({
      type: "washer",
      thread: "M10",
      length: null,
      outerDiameter: null,
      material: "black",
    });
    expect(measure(request(w, 40, 40, 1, "dark")).coverage).toBeGreaterThan(
      0.1,
    );
  });

  it("draws every size of every part", () => {
    for (const thread of [
      "M2",
      "M2.5",
      "M4",
      "M5",
      "M6",
      "M8",
      "M10",
    ] as const) {
      for (const type of TYPES) {
        const d = canonicalDrawing({
          type,
          thread,
          length: type === "nut" || type === "washer" ? null : 10,
          outerDiameter: type === "insert" ? Number(thread.slice(1)) + 2 : null,
          material: "steel",
        });
        const m = measure(request(d, 40, 40));
        expect(m.coverage, `${type} ${thread}`).toBeGreaterThan(0.04);
      }
    }
  });
});

/** The extent of a model along the screw's axis, in mm. */
function axisExtent(d: PartDrawing): number {
  const mesh = tessellate(
    buildModel(d, { pitchScale: 1, detail: 0.4 }).patches,
  );
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (let i = 2; i < mesh.count * 9; i += 3) {
    const z = mesh.positions[i] as number;
    min = Math.min(min, z);
    max = Math.max(max, z);
  }
  return max - min;
}

describe("the length of a screw", () => {
  it("is measured from the top of the head for a countersunk screw (ISO 10642)", () => {
    // M3 x 8: the whole screw is 8 mm, head included.
    expect(axisExtent(drawing("fhcs", "steel", 8))).toBeCloseTo(8, 1);
    expect(axisExtent(drawing("fhcs", "steel", 20))).toBeCloseTo(20, 1);
  });

  it("is measured from under the head for a button or socket head screw", () => {
    // The head sits on top of the stated length (ISO 7380-1 and ISO 4762).
    const bhcs = axisExtent(drawing("bhcs", "steel", 8));
    expect(bhcs).toBeGreaterThan(8 + 1.65 * 0.8);
    expect(bhcs).toBeLessThanOrEqual(8 + 1.65 + 0.05);
    expect(axisExtent(drawing("shcs", "steel", 8))).toBeCloseTo(8 + 3, 1);
  });

  it("is longer overall for a button head than for a countersunk screw of the same length", () => {
    expect(axisExtent(drawing("bhcs", "steel", 10))).toBeGreaterThan(
      axisExtent(drawing("fhcs", "steel", 10)) + 1,
    );
  });

  it("keeps a countersunk screw longer than its head, whatever is asked", () => {
    const d = canonicalDrawing({
      type: "fhcs",
      thread: "M10",
      length: 2,
      outerDiameter: null,
      material: "steel",
    });
    expect(d.length).toBe(9.5);
    expect(axisExtent(d)).toBeCloseTo(9.5, 1);
  });
});

describe("the encoded picture", () => {
  it("is a WebP with an alpha channel of the asked size", async () => {
    const bytes = await drawPicture(
      request(drawing("bhcs"), 64, 64, 2, "dark"),
    );
    const meta = await sharp(bytes).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(128);
    expect(meta.height).toBe(128);
    expect(meta.hasAlpha).toBe(true);
    // the corners are transparent
    const raw = await sharp(bytes).ensureAlpha().raw().toBuffer();
    expect(raw[3]).toBe(0);
    expect(bytes.length).toBeGreaterThan(300);
    expect(bytes.length).toBeLessThan(60_000);
  });
});
