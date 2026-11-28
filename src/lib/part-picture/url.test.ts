import { describe, expect, it } from "vitest";
import type { PartDrawing } from "./drawing";
import {
  COLOUR_SCHEMES,
  canonicalDrawing,
  PICTURE_PATH,
  PICTURE_RATIOS,
  PICTURE_SIZES,
  PICTURE_VERSION,
  parsePictureQuery,
  partPictureSet,
  partPictureUrl,
  pictureKey,
  pictureRatioFor,
  pictureSizeFor,
  sizeFromKey,
  sizeKey,
} from "./url";

const screw: PartDrawing = {
  type: "bhcs",
  thread: "M3",
  length: 8,
  outerDiameter: null,
  material: "steel",
};
const insert: PartDrawing = {
  type: "insert",
  thread: "M3",
  length: 4,
  outerDiameter: 5,
  material: "brass",
};
const nut: PartDrawing = {
  type: "nut",
  thread: "M4",
  length: null,
  outerDiameter: null,
  material: "black",
};
const size = (key: string) =>
  sizeFromKey(key) as NonNullable<ReturnType<typeof sizeFromKey>>;

/** The query of an address, as the route receives it. */
function queryOf(url: string): Record<string, string> {
  return Object.fromEntries(
    new URL(url, "https://bindex.example.com").searchParams,
  );
}

describe("partPictureUrl", () => {
  it("builds the address in one fixed order", () => {
    expect(
      partPictureUrl(screw, { size: size("64x64"), ratio: 2, scheme: "dark" }),
    ).toBe(
      `${PICTURE_PATH}?v=${PICTURE_VERSION}&type=bhcs&thread=M3&length=8&material=steel&size=64x64&ratio=2&scheme=dark`,
    );
    expect(
      partPictureUrl(insert, {
        size: size("44x24"),
        ratio: 3,
        scheme: "light",
      }),
    ).toBe(
      `${PICTURE_PATH}?v=${PICTURE_VERSION}&type=insert&thread=M3&length=4&od=5&material=brass&size=44x24&ratio=3&scheme=light`,
    );
    expect(partPictureUrl(nut, { size: size("40x40"), scheme: "light" })).toBe(
      `${PICTURE_PATH}?v=${PICTURE_VERSION}&type=nut&thread=M4&material=black&size=40x40&ratio=1&scheme=light`,
    );
  });

  it("carries the drawing version", () => {
    expect(PICTURE_VERSION).toBeGreaterThanOrEqual(1);
    expect(
      queryOf(partPictureUrl(screw, { size: size("40x40"), scheme: "light" }))
        .v,
    ).toBe(String(PICTURE_VERSION));
  });

  it("gives one picture one address, whatever the drawing's own rounding", () => {
    const a = partPictureUrl(
      { ...screw, length: 8.2 },
      { size: size("64x64"), scheme: "light" },
    );
    const b = partPictureUrl(
      { ...screw, length: 8 },
      { size: size("64x64"), scheme: "light" },
    );
    expect(a).toBe(b);
    // a nut has no length or diameter even if the drawing carried some
    const c = partPictureUrl(
      { ...nut, length: 5, outerDiameter: 7 },
      { size: size("64x64"), scheme: "light" },
    );
    expect(c).not.toMatch(/length|od=/);
  });

  it("snaps a ratio to 1, 2 or 3", () => {
    expect(
      [0, 1, 1.01, 1.5, 2, 2.625, 3, 4, Number.NaN, undefined].map(
        pictureRatioFor,
      ),
    ).toEqual([1, 1, 2, 2, 2, 3, 3, 3, 1, 1]);
  });

  it("round-trips through the route's parser", () => {
    for (const drawing of [screw, insert, nut]) {
      for (const s of PICTURE_SIZES) {
        for (const ratio of PICTURE_RATIOS) {
          for (const scheme of COLOUR_SCHEMES) {
            const url = partPictureUrl(drawing, { size: s, ratio, scheme });
            const parsed = parsePictureQuery(queryOf(url));
            expect(parsed.ok, url).toBe(true);
            if (parsed.ok) {
              expect(parsed.request).toEqual({
                drawing: canonicalDrawing(drawing),
                size: s,
                ratio,
                scheme,
              });
            }
          }
        }
      }
    }
  });
});

describe("pictureSizeFor", () => {
  it("takes the smallest listed size that fits", () => {
    expect(sizeKey(pictureSizeFor(40, 40))).toBe("40x40");
    expect(sizeKey(pictureSizeFor(41, 41))).toBe("64x64");
    expect(sizeKey(pictureSizeFor(120, 100))).toBe("120x120");
    expect(sizeKey(pictureSizeFor(130, 130))).toBe("160x160");
    expect(sizeKey(pictureSizeFor(1000, 1000))).toBe("256x256");
  });
  it("matches a strip by its shape, not a square", () => {
    expect(sizeKey(pictureSizeFor(44, 24))).toBe("44x24");
    expect(sizeKey(pictureSizeFor(90, 50))).toBe("44x24");
    expect(sizeKey(pictureSizeFor(50, 50))).toBe("64x64");
  });
});

describe("partPictureSet", () => {
  it("gives the displayed size and a source and a srcSet for each scheme", () => {
    const set = partPictureSet(screw, { width: 60, height: 60 });
    expect([set.width, set.height]).toEqual([64, 64]);
    expect(set.light.src).toContain("scheme=light");
    expect(set.dark.src).toContain("scheme=dark");
    expect(set.light.src).toContain("ratio=1");
    const entries = set.dark.srcSet.split(", ");
    expect(entries).toHaveLength(3);
    expect(entries.map((e) => e.split(" ")[1])).toEqual(["1x", "2x", "3x"]);
    expect(entries[2]).toContain("ratio=3");
    expect(entries[2]).toContain("scheme=dark");
  });
});

describe("canonicalDrawing", () => {
  it("clamps and rounds a screw's length to half a millimetre", () => {
    expect(canonicalDrawing({ ...screw, length: 0 }).length).toBe(2);
    expect(canonicalDrawing({ ...screw, length: 8.26 }).length).toBe(8.5);
    expect(canonicalDrawing({ ...screw, length: 8.24 }).length).toBe(8);
    expect(canonicalDrawing({ ...screw, length: 500 }).length).toBe(100);
  });
  it("clamps an insert's diameter and length", () => {
    const d = canonicalDrawing({ ...insert, length: 99, outerDiameter: 99 });
    expect(d.length).toBe(25);
    expect(d.outerDiameter).toBe(9);
    expect(
      canonicalDrawing({ ...insert, outerDiameter: 1 }).outerDiameter,
    ).toBe(3.8);
  });
});

describe("parsePictureQuery", () => {
  const good = {
    v: String(PICTURE_VERSION),
    type: "bhcs",
    thread: "M3",
    length: "8",
    material: "steel",
    size: "64x64",
    ratio: "2",
    scheme: "dark",
  };
  const refused = (
    query: Record<string, string | string[] | undefined>,
    field: string,
  ) => {
    const result = parsePictureQuery(query);
    expect(result.ok, JSON.stringify(query)).toBe(false);
    if (!result.ok) expect(result.field).toBe(field);
  };

  it("accepts a good address", () => {
    expect(parsePictureQuery(good).ok).toBe(true);
  });

  it("refuses every parameter that is out of bounds", () => {
    refused({ ...good, v: String(PICTURE_VERSION + 1) }, "v");
    refused({ ...good, v: undefined }, "v");
    refused({ ...good, type: "grub" }, "type");
    refused({ ...good, type: "../etc" }, "type");
    refused({ ...good, type: undefined }, "type");
    refused({ ...good, type: ["bhcs", "shcs"] }, "type");
    refused({ ...good, thread: "M7" }, "thread");
    refused({ ...good, thread: "M12" }, "thread");
    refused({ ...good, thread: "3" }, "thread");
    refused({ ...good, thread: "M3/../../x" }, "thread");
    refused({ ...good, material: "gold" }, "material");
    refused({ ...good, material: "Steel" }, "material");
    refused({ ...good, size: "65x65" }, "size");
    refused({ ...good, size: "64x64/../x" }, "size");
    refused({ ...good, size: undefined }, "size");
    refused({ ...good, ratio: "4" }, "ratio");
    refused({ ...good, ratio: "1.5" }, "ratio");
    refused({ ...good, ratio: "0" }, "ratio");
    refused({ ...good, scheme: "sepia" }, "scheme");
    refused({ ...good, scheme: undefined }, "scheme");
    refused({ ...good, length: "abc" }, "length");
    refused({ ...good, length: "-5" }, "length");
    refused({ ...good, length: "1e3" }, "length");
    refused({ ...good, length: "8/../x" }, "length");
    refused({ ...good, length: "" }, "length");
    refused({ ...good, length: undefined }, "length");
    refused({ ...good, od: "5" }, "od");
    refused({ ...good, extra: "1" }, "extra");
  });

  it("wants no length on a nut or a washer, and a length and diameter on an insert", () => {
    const nutQuery = { ...good, type: "nut", length: undefined };
    expect(parsePictureQuery(nutQuery).ok).toBe(true);
    refused({ ...nutQuery, length: "8" }, "length");
    refused({ ...nutQuery, type: "washer", od: "5" }, "od");
    const insertQuery = { ...good, type: "insert", length: "4", od: "5" };
    expect(parsePictureQuery(insertQuery).ok).toBe(true);
    refused({ ...insertQuery, od: undefined }, "od");
    refused({ ...insertQuery, od: "five" }, "od");
    refused({ ...insertQuery, length: undefined }, "length");
  });

  it("clamps a length to half a millimetre inside the limits", () => {
    const result = parsePictureQuery({ ...good, length: "8.3" });
    expect(result.ok && result.request.drawing.length).toBe(8.5);
    const long = parsePictureQuery({ ...good, length: "999" });
    expect(long.ok && long.request.drawing.length).toBe(100);
    const short = parsePictureQuery({ ...good, length: "0.1" });
    expect(short.ok && short.request.drawing.length).toBe(2);
  });
});

describe("pictureKey", () => {
  it("is a file-name-safe string that differs for every part of a request", () => {
    const base = {
      drawing: screw,
      size: size("64x64"),
      ratio: 2 as const,
      scheme: "dark" as const,
    };
    const keys = new Set([
      pictureKey(base),
      pictureKey({ ...base, ratio: 3 }),
      pictureKey({ ...base, scheme: "light" }),
      pictureKey({ ...base, size: size("40x40") }),
      pictureKey({ ...base, drawing: { ...screw, length: 8.5 } }),
      pictureKey({ ...base, drawing: { ...screw, type: "shcs" } }),
      pictureKey({ ...base, drawing: { ...screw, material: "black" } }),
      pictureKey({ ...base, drawing: { ...screw, thread: "M4" } }),
    ]);
    expect(keys.size).toBe(8);
    for (const key of keys) expect(key).toMatch(/^[A-Za-z0-9._-]+$/);
    expect(pictureKey(base)).toBe(
      `v${PICTURE_VERSION}_bhcs_M3_8_-_steel_64x64_r2_dark`,
    );
  });
});
