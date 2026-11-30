import type { ThreadSize } from "./dimensions";
import { PART_TYPES, type PartDrawing, type PartMaterial } from "./drawing";

/**
 * What the picture engine can draw: the six types that part names decide today
 * (`PartDrawing`) and seven more that only the address and the models know
 * until the decision draws them. Every drawing has the same five fields, so
 * a golden line (`type thread length outerDiameter material`) keeps its format.
 *
 * `PART_TYPES` is the list of the types a name can decide. `PICTURE_TYPES` is
 * the list of the types that can be drawn at all.
 */
export const NEW_PART_TYPES = [
  "squarenut",
  "washerdim",
  "dowel",
  "magnet",
  "plunger",
  "btbhcs",
  "btshcs",
  "nylocnut",
] as const;

export const PICTURE_TYPES = [...PART_TYPES, ...NEW_PART_TYPES] as const;
export type PictureType = (typeof PICTURE_TYPES)[number];

/** The types of a part that has no metric thread: they carry no thread in the address. */
export type PlainType = "dowel" | "magnet" | "plunger" | "btbhcs" | "btshcs";

export type PictureDrawing =
  | PartDrawing
  | {
      type: "squarenut" | "nylocnut";
      thread: ThreadSize;
      length: null;
      outerDiameter: null;
      material: PartMaterial;
    }
  | {
      /** A flat washer with its own outside diameter and thickness: `length` is the thickness. */
      type: "washerdim";
      thread: ThreadSize;
      length: number;
      outerDiameter: number;
      material: PartMaterial;
    }
  | {
      /**
       * Dowel pin: `outerDiameter` is the diameter and `length` the length.
       * Magnet: the diameter and the thickness. Plunger: the body diameter and
       * the body length. BT screw: the nominal diameter (2, 2.5 or 3) and the length.
       */
      type: PlainType;
      thread: null;
      length: number;
      outerDiameter: number;
      material: PartMaterial;
    };
