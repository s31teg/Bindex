import { describe, expect, it } from "vitest";
import { WASHER_DIM_RANGE } from "./dimensions";
import type { PartDrawing } from "./drawing";
import { PICTURE_TYPES, type PictureDrawing } from "./picture-drawing";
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

/** One good drawing of each type that has no thread to name, and the new ones with one. */
const dowel: PictureDrawing = {
  type: "dowel",
  thread: null,
  length: 16,
  outerDiameter: 3,
  material: "steel",
};
const magnet: PictureDrawing = {
  type: "magnet",
  thread: null,
  length: 3,
  outerDiameter: 10,
  material: "steel",
};
const plunger: PictureDrawing = {
  type: "plunger",
  thread: null,
  length: 4,
  outerDiameter: 3,
  material: "steel",
};
const btScrew: PictureDrawing = {
  type: "btbhcs",
  thread: null,
  length: 8,
  outerDiameter: 3,
  material: "black",
};
const btCap: PictureDrawing = { ...btScrew, type: "btshcs", length: 12 };
const squareNut: PictureDrawing = {
  type: "squarenut",
  thread: "M3",
  length: null,
  outerDiameter: null,
  material: "brass",
};
const nylocNut: PictureDrawing = {
  type: "nylocnut",
  thread: "M3",
  length: null,
  outerDiameter: null,
  material: "steel",
};
const sizedWasher: PictureDrawing = {
  type: "washerdim",
  thread: "M3",
  length: 0.5,
  outerDiameter: 6,
  material: "steel",
};
const NEW_DRAWINGS = [
  dowel,
  magnet,
  plunger,
  btScrew,
  btCap,
  squareNut,
  nylocNut,
  sizedWasher,
];

describe("the address of the types added for plain parts", () => {
  const dark = (d: PictureDrawing) =>
    partPictureUrl(d, { size: size("40x40"), ratio: 3, scheme: "dark" });
  const good = {
    v: String(PICTURE_VERSION),
    type: "dowel",
    length: "16",
    od: "3",
    material: "steel",
    size: "40x40",
    ratio: "3",
    scheme: "light",
  };
  const refusedAs = (
    query: Record<string, string | undefined>,
    field: string,
  ) => {
    const result = parsePictureQuery(query);
    expect(result.ok, JSON.stringify(query)).toBe(false);
    if (!result.ok) expect(result.field).toBe(field);
  };

  it("lists every type that can be drawn", () => {
    expect([...PICTURE_TYPES]).toEqual([
      "bhcs",
      "shcs",
      "fhcs",
      "nut",
      "washer",
      "insert",
      "squarenut",
      "washerdim",
      "dowel",
      "magnet",
      "plunger",
      "btbhcs",
      "btshcs",
      "nylocnut",
    ]);
  });

  it("a dowel's address has no thread and parses back to the same drawing", () => {
    const url = dark(dowel);
    expect(url).toBe(
      `/api/v1/part-pictures?v=${PICTURE_VERSION}&type=dowel&length=16&od=3&material=steel&size=40x40&ratio=3&scheme=dark`,
    );
    expect(queryOf(url)).not.toHaveProperty("thread");
    const parsed = parsePictureQuery(queryOf(url));
    expect(parsed.ok && parsed.request.drawing).toEqual(dowel);
  });

  it("round-trips every new type through the route's parser", () => {
    for (const drawing of NEW_DRAWINGS) {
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

  it("a dowel with a thread is refused", () => {
    refusedAs({ ...good, thread: "M3" }, "thread");
    refusedAs(
      { ...good, type: "plunger", od: "3", length: "4", thread: "M3" },
      "thread",
    );
    // and a type with a thread needs one
    refusedAs(
      { ...good, type: "squarenut", length: undefined, od: undefined },
      "thread",
    );
  });

  it("a plunger size not in the table is refused", () => {
    const plungerQuery = { ...good, type: "plunger", od: "3", length: "4" };
    expect(parsePictureQuery(plungerQuery).ok).toBe(true);
    refusedAs({ ...plungerQuery, od: "6", length: "7" }, "od");
    refusedAs({ ...plungerQuery, od: "3", length: "5" }, "od");
  });

  it("a magnet with material black is refused", () => {
    const magnetQuery = { ...good, type: "magnet", od: "10", length: "3" };
    expect(parsePictureQuery(magnetQuery).ok).toBe(true);
    refusedAs({ ...magnetQuery, material: "black" }, "material");
    refusedAs({ ...magnetQuery, material: "brass" }, "material");
    // a plunger is steel only too; a dowel may be black or brass; a BT screw steel or black
    refusedAs(
      { ...good, type: "plunger", od: "3", length: "4", material: "brass" },
      "material",
    );
    expect(parsePictureQuery({ ...good, material: "brass" }).ok).toBe(true);
    const bt = { ...good, type: "btbhcs", od: "3", length: "8" };
    expect(parsePictureQuery({ ...bt, material: "black" }).ok).toBe(true);
    refusedAs({ ...bt, material: "brass" }, "material");
  });

  it("a dowel's diameter must be one of ISO 2338's, and its length is clamped to 25 diameters", () => {
    refusedAs({ ...good, od: "3.2" }, "od");
    refusedAs({ ...good, od: "12" }, "od");
    const long = parsePictureQuery({ ...good, od: "2", length: "100" });
    expect(long.ok && long.request.drawing.length).toBe(50);
    const bigLong = parsePictureQuery({ ...good, od: "10", length: "999" });
    expect(bigLong.ok && bigLong.request.drawing.length).toBe(100);
    const short = parsePictureQuery({ ...good, od: "5", length: "1" });
    expect(short.ok && short.request.drawing.length).toBe(5);
  });

  it("a BT length of 40 is clamped to 25", () => {
    const query = { ...good, type: "btshcs", od: "3", length: "40" };
    const parsed = parsePictureQuery(query);
    expect(parsed.ok && parsed.request.drawing.length).toBe(25);
    const short = parsePictureQuery({ ...query, length: "1" });
    expect(short.ok && short.request.drawing.length).toBe(3);
    refusedAs({ ...query, od: "4" }, "od");
  });

  it("a washerdim od of 4.7 on M3 is clamped to 4.8", () => {
    const query = {
      ...good,
      type: "washerdim",
      thread: "M3",
      od: "4.7",
      length: "0.5",
    };
    const parsed = parsePictureQuery(query);
    expect(parsed.ok && parsed.request.drawing.outerDiameter).toBe(4.8);
    const thick = parsePictureQuery({ ...query, od: "6", length: "1.1" });
    expect(thick.ok && thick.request.drawing.length).toBe(1);
    const wide = parsePictureQuery({ ...query, od: "20" });
    expect(wide.ok && wide.request.drawing.outerDiameter).toBe(
      WASHER_DIM_RANGE.M3.od.max,
    );
  });

  it("a magnet's diameter is clamped to 2 to 50 and its thickness to 0.5 to the diameter", () => {
    const query = { ...good, type: "magnet", od: "60", length: "30" };
    const parsed = parsePictureQuery(query);
    expect(parsed.ok && parsed.request.drawing.outerDiameter).toBe(50);
    expect(parsed.ok && parsed.request.drawing.length).toBe(20);
    const thin = parsePictureQuery({ ...query, od: "5", length: "9" });
    expect(thin.ok && thin.request.drawing.length).toBe(5);
    const tiny = parsePictureQuery({ ...query, od: "1", length: "0.1" });
    expect(tiny.ok && tiny.request.drawing.outerDiameter).toBe(2);
    expect(tiny.ok && tiny.request.drawing.length).toBe(0.5);
  });

  it("a square nut has no length or diameter; a sized washer needs both", () => {
    const nutQuery = {
      ...good,
      type: "squarenut",
      thread: "M3",
      length: undefined,
      od: undefined,
    };
    expect(parsePictureQuery(nutQuery).ok).toBe(true);
    refusedAs({ ...nutQuery, length: "2" }, "length");
    refusedAs({ ...nutQuery, od: "6" }, "od");
    const washerQuery = {
      ...good,
      type: "washerdim",
      thread: "M3",
      length: "0.5",
      od: "6",
    };
    expect(parsePictureQuery(washerQuery).ok).toBe(true);
    refusedAs({ ...washerQuery, od: undefined }, "od");
    refusedAs({ ...washerQuery, length: undefined }, "length");
  });

  it("a nylon-insert nut's address has a thread and no length or od, and parses back to the same drawing", () => {
    const url = partPictureUrl(nylocNut, {
      size: size("40x40"),
      ratio: 2,
      scheme: "light",
    });
    expect(url).toBe(
      `/api/v1/part-pictures?v=${PICTURE_VERSION}&type=nylocnut&thread=M3&material=steel&size=40x40&ratio=2&scheme=light`,
    );
    const query = Object.fromEntries(new URL(url, "http://x").searchParams);
    const parsed = parsePictureQuery(query);
    expect(parsed.ok && parsed.request.drawing).toEqual(
      canonicalDrawing(nylocNut),
    );
    refusedAs({ ...query, thread: undefined }, "thread");
  });

  it("a nylon-insert nut of M2 or M2.5 is refused, on thread", () => {
    const query = {
      ...good,
      type: "nylocnut",
      length: undefined,
      od: undefined,
    };
    for (const thread of ["M3", "M4", "M5", "M6", "M8", "M10"]) {
      expect(parsePictureQuery({ ...query, thread }).ok, thread).toBe(true);
    }
    for (const thread of ["M2", "M2.5", "M12"]) {
      refusedAs({ ...query, thread }, "thread");
    }
  });

  it("a nylon-insert nut with a length is refused", () => {
    const query = {
      ...good,
      type: "nylocnut",
      thread: "M3",
      length: undefined,
      od: undefined,
    };
    refusedAs({ ...query, length: "2" }, "length");
    refusedAs({ ...query, od: "6" }, "od");
  });

  it("a nylon-insert nut takes steel, black and brass", () => {
    const query = {
      ...good,
      type: "nylocnut",
      thread: "M3",
      length: undefined,
      od: undefined,
    };
    for (const material of ["steel", "black", "brass"]) {
      expect(parsePictureQuery({ ...query, material }).ok, material).toBe(true);
    }
    refusedAs({ ...query, material: "nylon" }, "material");
  });

  it("every type's canonical drawing is a fixed point", () => {
    const odd: PictureDrawing[] = [
      ...NEW_DRAWINGS,
      { ...dowel, length: 77.77, outerDiameter: 2.04 },
      { ...magnet, length: 99, outerDiameter: 99 },
      { ...sizedWasher, length: 0.04, outerDiameter: 99 },
      { ...btScrew, length: 99 },
      screw,
      insert,
      nut,
      { ...nut, type: "washer" },
      { ...screw, type: "fhcs", length: 1 },
    ];
    for (const drawing of odd) {
      const once = canonicalDrawing(drawing);
      expect(canonicalDrawing(once), drawing.type).toEqual(once);
    }
  });

  it("the six old types canonicalise as before", () => {
    const old = (d: PartDrawing) => canonicalDrawing(d);
    expect(old({ ...nut, type: "nut" })).toEqual({
      type: "nut",
      thread: "M4",
      length: null,
      outerDiameter: null,
      material: "black",
    });
    expect(
      old({ ...nut, type: "washer", length: 5, outerDiameter: 5 }),
    ).toEqual({
      type: "washer",
      thread: "M4",
      length: null,
      outerDiameter: null,
      material: "black",
    });
    expect(old({ ...insert, length: 99, outerDiameter: 99 })).toEqual({
      ...insert,
      length: 25,
      outerDiameter: 9,
    });
    expect(old({ ...screw, length: 8.26, outerDiameter: 4 })).toEqual({
      ...screw,
      length: 8.5,
      outerDiameter: null,
    });
    expect(old({ ...screw, type: "shcs", length: 500 }).length).toBe(100);
    // a countersunk screw is never shorter than one and a half heads: M10 gives 9.5
    expect(
      old({ ...screw, type: "fhcs", thread: "M10", length: 2 }).length,
    ).toBe(9.5);
  });

  it("keeps the order of the parameters: thread only when there is one", () => {
    expect(Object.keys(queryOf(dark(magnet)))).toEqual([
      "v",
      "type",
      "length",
      "od",
      "material",
      "size",
      "ratio",
      "scheme",
    ]);
    expect(Object.keys(queryOf(dark(sizedWasher)))).toEqual([
      "v",
      "type",
      "thread",
      "length",
      "od",
      "material",
      "size",
      "ratio",
      "scheme",
    ]);
    expect(Object.keys(queryOf(dark(squareNut)))).toEqual([
      "v",
      "type",
      "thread",
      "material",
      "size",
      "ratio",
      "scheme",
    ]);
  });

  it("writes a dash in the thread slot of the key of a part with none", () => {
    expect(
      pictureKey({
        drawing: dowel,
        size: size("40x40"),
        ratio: 3,
        scheme: "light",
      }),
    ).toBe(`v${PICTURE_VERSION}_dowel_-_16_3_steel_40x40_r3_light`);
  });
});
