import {
  BT_DIAMETERS,
  BT_LENGTH_RANGE,
  DOWEL_DIAMETERS,
  dowelLengthRange,
  fhcsMinLength,
  INSERT_LENGTH_RANGE,
  insertOdRange,
  isBtDiameter,
  isDowelDiameter,
  isNylocThread,
  isThreadSize,
  MAGNET_RANGE,
  magnetThicknessRange,
  NYLOC_THREADS,
  PLUNGER_BODY,
  plungerKey,
  SCREW_LENGTH_RANGE,
  WASHER_DIM_RANGE,
} from "./dimensions";
import {
  clamp,
  PART_MATERIALS,
  type PartDrawing,
  type PartMaterial,
  roundTo,
} from "./drawing";
import {
  PICTURE_TYPES,
  type PictureDrawing,
  type PictureType,
} from "./picture-drawing";

/**
 * The address of a part's picture, and the rules a request for one must meet.
 * Pure and shared: the page builds the address, the route checks it with the
 * same lists, so the two cannot drift apart.
 *
 * The address carries `v`, the version of the drawing. Whoever changes how a
 * picture looks (a model, a table, the shading) raises PICTURE_VERSION, so every
 * address changes, the browser asks again and old files are never served for a
 * new drawing. The route refuses any other `v`, so a stale address is never
 * answered with a newer drawing stored under it for a year.
 */

/** Raise this when the drawing of any picture changes. */
export const PICTURE_VERSION = 2;

export const PICTURE_PATH = "/api/v1/part-pictures";

/** The sizes a picture can have, in CSS pixels. The cell is the strip in a box map. */
export const PICTURE_SIZES = [
  { width: 40, height: 40 },
  { width: 44, height: 24 },
  { width: 64, height: 64 },
  { width: 96, height: 96 },
  { width: 120, height: 120 },
  { width: 160, height: 160 },
  { width: 256, height: 256 },
] as const;
export type PictureSize = (typeof PICTURE_SIZES)[number];

/** Device pixel ratios a picture is drawn for. */
export const PICTURE_RATIOS = [1, 2, 3] as const;
export type PictureRatio = (typeof PICTURE_RATIOS)[number];

export const COLOUR_SCHEMES = ["light", "dark"] as const;
export type ColourScheme = (typeof COLOUR_SCHEMES)[number];

/** "64x64": how a size is written in the address. */
export function sizeKey(size: { width: number; height: number }): string {
  return `${size.width}x${size.height}`;
}

export function sizeFromKey(key: string): PictureSize | undefined {
  return PICTURE_SIZES.find((size) => sizeKey(size) === key);
}

/**
 * The listed size to ask for when a screen has room for `width` by `height`
 * CSS pixels: the smallest listed size that is at least as wide and as high,
 * else the largest. A strip wider than high (the 44 by 24 cell) is matched
 * by its shape first, so a 90 by 50 slot gets a 44 by 24 picture scaled up
 * by the browser, not a square one.
 */
export function pictureSizeFor(width: number, height: number): PictureSize {
  const wide = width >= height * 1.4;
  const pool = PICTURE_SIZES.filter((size) =>
    wide ? size.width > size.height : size.width <= size.height,
  );
  const fitting = pool.find((s) => s.width >= width && s.height >= height);
  if (fitting) return fitting;
  // Nothing in the shape's pool is big enough: the biggest of that pool.
  const biggest = pool[pool.length - 1] as PictureSize;
  return biggest;
}

/** A device pixel ratio as one of 1, 2 or 3 (a 1.5 or 2.625 screen gets 2 or 3). */
export function pictureRatioFor(ratio: number | undefined): PictureRatio {
  if (!ratio || !Number.isFinite(ratio) || ratio <= 1) return 1;
  if (ratio <= 2) return 2;
  return 3;
}

/**
 * What the route draws from: a drawing made canonical (lengths on their grid and
 * inside their limits), the size, the ratio and the colour scheme.
 */
export type PictureRequest = {
  drawing: PictureDrawing;
  size: PictureSize;
  ratio: PictureRatio;
  scheme: ColourScheme;
};

/** The same drawing with every number clamped and rounded to the grid the address uses. */
export function canonicalDrawing(drawing: PartDrawing): PartDrawing;
export function canonicalDrawing(drawing: PictureDrawing): PictureDrawing;
export function canonicalDrawing(drawing: PictureDrawing): PictureDrawing {
  switch (drawing.type) {
    case "nut":
    case "washer": {
      const { type, thread, material } = drawing;
      return { type, thread, length: null, outerDiameter: null, material };
    }
    case "insert": {
      const { type, thread, material } = drawing;
      const range = insertOdRange(thread);
      return {
        type,
        thread,
        length: roundTo(
          clamp(
            drawing.length ?? INSERT_LENGTH_RANGE.min,
            INSERT_LENGTH_RANGE.min,
            INSERT_LENGTH_RANGE.max,
          ),
          0.5,
        ),
        outerDiameter: roundTo(
          clamp(drawing.outerDiameter ?? range.min, range.min, range.max),
          0.1,
        ),
        material,
      };
    }
    case "bhcs":
    case "shcs":
    case "fhcs": {
      const { type, thread, material } = drawing;
      return {
        type,
        thread,
        length: roundTo(
          clamp(
            drawing.length ?? SCREW_LENGTH_RANGE.min,
            type === "fhcs" ? fhcsMinLength(thread) : SCREW_LENGTH_RANGE.min,
            SCREW_LENGTH_RANGE.max,
          ),
          0.5,
        ),
        outerDiameter: null,
        material,
      };
    }
    case "squarenut":
    case "nylocnut": {
      const { type, thread, material } = drawing;
      return { type, thread, length: null, outerDiameter: null, material };
    }
    case "washerdim": {
      const { type, thread, material } = drawing;
      const range = WASHER_DIM_RANGE[thread];
      return {
        type,
        thread,
        length: roundTo(clamp(drawing.length, range.h.min, range.h.max), 0.1),
        outerDiameter: roundTo(
          clamp(drawing.outerDiameter, range.od.min, range.od.max),
          0.1,
        ),
        material,
      };
    }
    case "dowel": {
      const { type, material } = drawing;
      const od = roundTo(drawing.outerDiameter, 0.1);
      const range = dowelLengthRange(od);
      return {
        type,
        thread: null,
        length: roundTo(clamp(drawing.length, range.min, range.max), 0.5),
        outerDiameter: od,
        material,
      };
    }
    case "magnet": {
      const { type, material } = drawing;
      const od = roundTo(
        clamp(
          drawing.outerDiameter,
          MAGNET_RANGE.diameter.min,
          MAGNET_RANGE.diameter.max,
        ),
        0.1,
      );
      const range = magnetThicknessRange(od);
      return {
        type,
        thread: null,
        length: roundTo(clamp(drawing.length, range.min, range.max), 0.1),
        outerDiameter: od,
        material,
      };
    }
    case "plunger": {
      const { type, material } = drawing;
      return {
        type,
        thread: null,
        length: roundTo(drawing.length, 0.1),
        outerDiameter: roundTo(drawing.outerDiameter, 0.1),
        material,
      };
    }
    case "btbhcs":
    case "btshcs": {
      const { type, material } = drawing;
      return {
        type,
        thread: null,
        length: roundTo(
          clamp(drawing.length, BT_LENGTH_RANGE.min, BT_LENGTH_RANGE.max),
          0.5,
        ),
        outerDiameter: roundTo(drawing.outerDiameter, 0.1),
        material,
      };
    }
  }
}

/**
 * Which parameters an address of each type carries: "thread", "length" and
 * "od" are each required or refused. `length` is a thickness for a magnet and
 * a sized washer; `od` is the diameter of a dowel, magnet, plunger body and BT
 * screw.
 */
const PARAMS_OF: Record<
  PictureType,
  { thread: boolean; length: boolean; od: boolean }
> = {
  bhcs: { thread: true, length: true, od: false },
  shcs: { thread: true, length: true, od: false },
  fhcs: { thread: true, length: true, od: false },
  nut: { thread: true, length: false, od: false },
  washer: { thread: true, length: false, od: false },
  insert: { thread: true, length: true, od: true },
  squarenut: { thread: true, length: false, od: false },
  washerdim: { thread: true, length: true, od: true },
  dowel: { thread: false, length: true, od: true },
  magnet: { thread: false, length: true, od: true },
  plunger: { thread: false, length: true, od: true },
  btbhcs: { thread: false, length: true, od: true },
  btshcs: { thread: false, length: true, od: true },
  nylocnut: { thread: true, length: false, od: false },
};

/** The materials an address of each type may name: a magnet or a plunger is drawn steel only, a BT screw steel or black. */
const MATERIALS_OF: Record<PictureType, readonly PartMaterial[]> = {
  bhcs: PART_MATERIALS,
  shcs: PART_MATERIALS,
  fhcs: PART_MATERIALS,
  nut: PART_MATERIALS,
  washer: PART_MATERIALS,
  insert: PART_MATERIALS,
  squarenut: PART_MATERIALS,
  washerdim: PART_MATERIALS,
  dowel: PART_MATERIALS,
  magnet: ["steel"],
  plunger: ["steel"],
  btbhcs: ["steel", "black"],
  btshcs: ["steel", "black"],
  nylocnut: PART_MATERIALS,
};

/** The materials an address of a type may name. */
export function materialsOf(type: PictureType): readonly PartMaterial[] {
  return MATERIALS_OF[type];
}

/** What makes a canonical drawing one that cannot exist: a size outside the table of its type. */
function sizeRefusal(
  drawing: PictureDrawing,
): { field: string; message: string } | null {
  switch (drawing.type) {
    case "dowel":
      return isDowelDiameter(drawing.outerDiameter)
        ? null
        : {
            field: "od",
            message: `The diameter of a dowel pin must be one of ${DOWEL_DIAMETERS.join(", ")}.`,
          };
    case "plunger":
      return plungerKey(drawing.outerDiameter, drawing.length) in PLUNGER_BODY
        ? null
        : {
            field: "od",
            message: `The size of a plunger must be one of ${Object.keys(PLUNGER_BODY).join(", ")}.`,
          };
    case "btbhcs":
    case "btshcs":
      return isBtDiameter(drawing.outerDiameter)
        ? null
        : {
            field: "od",
            message: `The diameter of a BT screw must be one of ${BT_DIAMETERS.join(", ")}.`,
          };
    case "nylocnut":
      return isNylocThread(drawing.thread)
        ? null
        : {
            field: "thread",
            message: `The thread of a nylon-insert nut must be one of ${NYLOC_THREADS.join(", ")}.`,
          };
    default:
      return null;
  }
}

function number(value: number): string {
  return String(roundTo(value, 0.1));
}

/**
 * The address of one picture: `/api/v1/part-pictures?v=1&type=bhcs&thread=M3&length=8&material=steel&size=64x64&ratio=2&scheme=dark`.
 * The parameters are always in this order, so one picture has one address.
 * `size` is a listed size (see pictureSizeFor for choosing one).
 */
export function partPictureUrl(
  drawing: PictureDrawing,
  options: { size: PictureSize; ratio?: number; scheme: ColourScheme },
): string {
  const d = canonicalDrawing(drawing);
  const params = new URLSearchParams();
  params.set("v", String(PICTURE_VERSION));
  params.set("type", d.type);
  if (d.thread !== null) params.set("thread", d.thread);
  if (d.length !== null) params.set("length", number(d.length));
  if (d.outerDiameter !== null) params.set("od", number(d.outerDiameter));
  params.set("material", d.material);
  params.set("size", sizeKey(options.size));
  params.set("ratio", String(pictureRatioFor(options.ratio)));
  params.set("scheme", options.scheme);
  return `${PICTURE_PATH}?${params.toString()}`;
}

/**
 * What a `<picture>` needs for a part: the displayed size, and for each colour
 * scheme a `src` (the 1x file) and a `srcSet` (1x, 2x, 3x). Use it as
 *
 *     <picture>
 *       <source media="(prefers-color-scheme: dark)" srcSet={set.dark.srcSet} />
 *       <img src={set.light.src} srcSet={set.light.srcSet} width={set.width} height={set.height} alt="" />
 *     </picture>
 */
export type PartPictureSet = {
  width: number;
  height: number;
  light: { src: string; srcSet: string };
  dark: { src: string; srcSet: string };
};

export function partPictureSet(
  drawing: PictureDrawing,
  slot: { width: number; height: number },
): PartPictureSet {
  const size = pictureSizeFor(slot.width, slot.height);
  const forScheme = (scheme: ColourScheme) => {
    const at = (ratio: PictureRatio) =>
      partPictureUrl(drawing, { size, ratio, scheme });
    return {
      src: at(1),
      srcSet: PICTURE_RATIOS.map((r) => `${at(r)} ${r}x`).join(", "),
    };
  };
  return {
    width: size.width,
    height: size.height,
    light: forScheme("light"),
    dark: forScheme("dark"),
  };
}

/** The parts of an address as strings, as the route receives them. */
export type RawPictureQuery = Record<string, string | string[] | undefined>;

export type PictureQueryResult =
  | { ok: true; request: PictureRequest }
  | { ok: false; message: string; field: string };

function single(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function fail(field: string, message: string): PictureQueryResult {
  return { ok: false, field, message };
}

const DECIMAL = /^\d{1,3}(?:\.\d{1,2})?$/;

/**
 * Checks the parameters of an address and turns them into a request. Unknown
 * type, thread, material, size, ratio, scheme or version, a missing or extra
 * measurement, and anything that is not a plain number are refused. A length or
 * an outside diameter outside its limits is clamped, then rounded to its grid
 * (half a millimetre, a tenth), so the drawing is always one that can exist.
 */
export function parsePictureQuery(query: RawPictureQuery): PictureQueryResult {
  const known = [
    "v",
    "type",
    "thread",
    "length",
    "od",
    "material",
    "size",
    "ratio",
    "scheme",
  ];
  for (const key of Object.keys(query)) {
    if (!known.includes(key)) return fail(key, `Unknown parameter "${key}".`);
  }
  if (single(query.v) !== String(PICTURE_VERSION)) {
    return fail("v", `The picture version must be ${PICTURE_VERSION}.`);
  }
  const type = single(query.type);
  if (!type || !(PICTURE_TYPES as readonly string[]).includes(type)) {
    return fail("type", `The type must be one of ${PICTURE_TYPES.join(", ")}.`);
  }
  const params = PARAMS_OF[type as PictureType];
  const thread = single(query.thread);
  if (params.thread) {
    if (!isThreadSize(thread)) {
      return fail("thread", "The thread is not one that Bindex draws.");
    }
  } else if (query.thread !== undefined) {
    return fail("thread", `A ${type} has no thread.`);
  }
  const material = single(query.material);
  if (!material || !(PART_MATERIALS as readonly string[]).includes(material)) {
    return fail(
      "material",
      `The material must be one of ${PART_MATERIALS.join(", ")}.`,
    );
  }
  const allowed = MATERIALS_OF[type as PictureType];
  if (!(allowed as readonly string[]).includes(material)) {
    return fail(
      "material",
      `The material of a ${type} must be ${allowed.join(" or ")}.`,
    );
  }
  const size = single(query.size)
    ? sizeFromKey(single(query.size) as string)
    : undefined;
  if (!size) return fail("size", "That size is not one of the listed sizes.");
  const ratioText = single(query.ratio);
  const ratio = PICTURE_RATIOS.find((r) => String(r) === ratioText);
  if (!ratio) return fail("ratio", "The ratio must be 1, 2 or 3.");
  const scheme = single(query.scheme);
  if (scheme !== "light" && scheme !== "dark") {
    return fail("scheme", "The scheme must be light or dark.");
  }

  const lengthText = single(query.length);
  const odText = single(query.od);
  if (query.length !== undefined && !params.length) {
    return fail("length", `A ${type} has no length.`);
  }
  if (query.od !== undefined && !params.od) {
    return fail("od", `A ${type} has no outside diameter.`);
  }
  if (params.length && (!lengthText || !DECIMAL.test(lengthText))) {
    return fail("length", "The length must be a number of millimetres.");
  }
  if (params.od && (!odText || !DECIMAL.test(odText))) {
    return fail("od", "The outside diameter must be a number of millimetres.");
  }

  const drawing = canonicalDrawing({
    type,
    thread: params.thread ? thread : null,
    length: params.length ? Number(lengthText) : null,
    outerDiameter: params.od ? Number(odText) : null,
    material,
  } as PictureDrawing);
  const refusal = sizeRefusal(drawing);
  if (refusal) return fail(refusal.field, refusal.message);
  return { ok: true, request: { drawing, size, ratio, scheme } };
}

/** A stable key for a request: the file name of its stored picture, and the memory cache's key. */
export function pictureKey(request: PictureRequest): string {
  const { drawing, size, ratio, scheme } = request;
  const parts = [
    `v${PICTURE_VERSION}`,
    drawing.type,
    drawing.thread ?? "-",
    drawing.length === null ? "-" : number(drawing.length),
    drawing.outerDiameter === null ? "-" : number(drawing.outerDiameter),
    drawing.material,
    sizeKey(size),
    `r${ratio}`,
    scheme,
  ];
  return parts.join("_");
}
