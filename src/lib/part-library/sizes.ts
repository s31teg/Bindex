import {
  BT_DIAMETERS,
  DOWEL_DIAMETERS,
  type PartMaterial,
  type PictureType,
  PLUNGER_BODY,
  plungerKey,
  roundTo,
} from "@/lib/part-picture";
import {
  FIELDS_OF,
  type SheetField,
  type SheetValues,
  sheetFields,
  threadOptions,
} from "@/lib/picture-choice/sheet";
import { SAMPLE_DRAWINGS } from "@/lib/picture-choice/words";
import type { DrawnSize } from "./family";

/**
 * The sizes of a drawn part: which fields a size of each of the
 * fourteen pictures holds, how its label is written, how it becomes the values
 * the Choose picture sheet reads (so the library draws exactly what Bindex
 * would), and the steps its numbers must lie on. Nothing here draws.
 */

export type SizeField = "thread" | "length" | "outerDiameter";

/**
 * The fields a size of this picture holds, from `FIELDS_OF` and in its order:
 * thread, length, outerDiameter. (A plunger's pair is one list on the sheet but
 * two numbers in a size. A washer's thickness and a magnet's thickness are the
 * `length`; a dowel's, magnet's, plunger's and BT screw's diameter is the
 * `outerDiameter`.)
 */
export function sizeFieldsOf(type: PictureType): SizeField[] {
  const takes = FIELDS_OF[type];
  const fields: SizeField[] = [];
  if (takes.thread) fields.push("thread");
  if (takes.length) fields.push("length");
  if (takes.outerDiameter) fields.push("outerDiameter");
  return fields;
}

/** The fields in the order a label writes them: M3×5×4 is thread, outside diameter, length. */
const WRITTEN_ORDER: Record<PictureType, readonly SizeField[]> = {
  shcs: ["thread", "length"],
  bhcs: ["thread", "length"],
  fhcs: ["thread", "length"],
  nut: ["thread"],
  washer: ["thread"],
  squarenut: ["thread"],
  nylocnut: ["thread"],
  insert: ["thread", "outerDiameter", "length"],
  washerdim: ["thread", "outerDiameter", "length"],
  dowel: ["outerDiameter", "length"],
  magnet: ["outerDiameter", "length"],
  plunger: ["outerDiameter", "length"],
  btbhcs: ["outerDiameter", "length"],
  btshcs: ["outerDiameter", "length"],
};

/** The fields of a size in the order its label writes them. */
export function writtenFieldsOf(type: PictureType): readonly SizeField[] {
  return WRITTEN_ORDER[type];
}

/**
 * The step of each number field, as `numberLimits` gives it in `sheet.ts`
 * (sizes.test.ts pins this table against it): 0.5 mm for the length of a
 * screw, insert, dowel pin and self-tapping screw, 0.1 mm for a diameter and
 * a thickness. A list field (thread, dowel and BT diameter, plunger pair) has none.
 */
const STEPS: Partial<Record<PictureType, Partial<Record<SizeField, number>>>> =
  {
    shcs: { length: 0.5 },
    bhcs: { length: 0.5 },
    fhcs: { length: 0.5 },
    insert: { length: 0.5, outerDiameter: 0.1 },
    washerdim: { length: 0.1, outerDiameter: 0.1 },
    dowel: { length: 0.5 },
    magnet: { length: 0.1, outerDiameter: 0.1 },
    btbhcs: { length: 0.5 },
    btshcs: { length: 0.5 },
  };

export function stepOf(type: PictureType, field: SizeField): number | null {
  return STEPS[type]?.[field] ?? null;
}

/** A field's name as the Choose picture sheet writes it, in lower case and with no unit: "length", "thickness", "outside diameter", "size". */
export function sheetFieldWord(type: PictureType, field: SheetField): string {
  const model = sheetFields(type, {}).find((f) => f.field === field);
  return (model?.label ?? field).replace(/\s*\(mm\)\s*$/, "").toLowerCase();
}

/** The word for a size field of a type. A plunger's two numbers are a diameter and a length. */
function fieldWord(type: PictureType, field: SizeField): string {
  if (type === "plunger") return field === "length" ? "length" : "diameter";
  return sheetFieldWord(type, field);
}

/** The words a person reads for the fields of a size, in the order its label writes them: "thread, outside diameter and length". */
export function fieldWords(type: PictureType): string {
  const words = WRITTEN_ORDER[type].map((field) => fieldWord(type, field));
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** True when a size holds a value for every field its picture takes. */
export function hasAllFields(type: PictureType, size: DrawnSize): boolean {
  return sizeFieldsOf(type).every((field) => size[field] !== undefined);
}

/**
 * A size's label, never stored: M3×12 (screw: thread × length), M3 (nut,
 * washer), M3×5×4 (insert: thread × outside diameter × length), M3×6×0.5
 * (sized washer: thread × outside diameter × thickness), 3×16 (dowel:
 * diameter × length), 10×3 (magnet: diameter × thickness), 3×4 (plunger:
 * diameter × length), BT3×8 (self-tapping screw). The forms Bindex itself
 * teaches (`SPEC_HINT`). Numbers are written as JavaScript writes them
 * (`String(n)`). A field the size lacks is left out, so a half-made size
 * still has some label.
 */
export function sizeLabel(type: PictureType, size: DrawnSize): string {
  const parts = WRITTEN_ORDER[type]
    .map((field) => size[field])
    .filter((value) => value !== undefined)
    .map((value) => String(value));
  const joined = parts.join("×");
  return type === "btbhcs" || type === "btshcs" ? `BT${joined}` : joined;
}

/**
 * The values `readSheet` takes for one size and one finish: numbers as
 * `String(n)`; a plunger as `{ size: "<outerDiameter>x<length>" }` (`readSheet`
 * refuses the two fields apart: "Choose one from the list."); a dowel's or
 * BT screw's diameter as the list's own value (the same text).
 */
export function sheetValuesOf(
  type: PictureType,
  size: DrawnSize,
  finish: PartMaterial,
): SheetValues {
  const values: SheetValues = { finish };
  if (type === "plunger") {
    if (size.outerDiameter !== undefined && size.length !== undefined) {
      values.size = plungerKey(size.outerDiameter, size.length);
    }
    return values;
  }
  const takes = FIELDS_OF[type];
  if (takes.thread && size.thread !== undefined) values.thread = size.thread;
  if (takes.length && size.length !== undefined) {
    values.length = String(size.length);
  }
  if (takes.outerDiameter && size.outerDiameter !== undefined) {
    values.outerDiameter = String(size.outerDiameter);
  }
  return values;
}

/**
 * The first number of a size that is not a whole step of its field, with the
 * step and the value it would round to. `readSheet` rounds a typed number to
 * its step before drawing, so a stored 5.7 would draw as 5.5 under a label
 * that says 5.7: the library refuses it instead of rounding in silence.
 */
export function sizeStepProblem(
  type: PictureType,
  size: DrawnSize,
): { field: SizeField; step: number; rounded: number } | null {
  for (const field of WRITTEN_ORDER[type]) {
    const step = stepOf(type, field);
    const value = size[field];
    if (step === null || typeof value !== "number") continue;
    const rounded = roundTo(value, step);
    if (rounded !== value) return { field, step, rounded };
  }
  return null;
}

export type SizeGrammar = {
  type: PictureType;
  /** The label's form in words: "thread × length". */
  label: string;
  /** The fields in the order a label writes them. `options` is a list the field must be taken from; `step` the grid of a number. */
  fields: {
    field: SizeField;
    label: string;
    unit: "mm" | null;
    options?: readonly string[];
    step?: number;
  }[];
  /** The label of `SAMPLE_DRAWINGS[type]`: "M3×12". */
  example: string;
};

/** What a person needs to write a size of this picture: the form, each field, the list it is taken from, the step of its numbers, an example. */
export function sizeGrammar(type: PictureType): SizeGrammar {
  const fields = WRITTEN_ORDER[type].map((field) => {
    const entry: SizeGrammar["fields"][number] = {
      field,
      label: fieldWord(type, field),
      unit: field === "thread" ? null : "mm",
    };
    const options = optionsOf(type, field);
    if (options) entry.options = options;
    const step = stepOf(type, field);
    if (step !== null) entry.step = step;
    if (type === "btbhcs" || type === "btshcs") {
      if (field === "outerDiameter") entry.unit = null;
    }
    return entry;
  });
  const sample = SAMPLE_DRAWINGS[type];
  const size: DrawnSize = {};
  const takes = FIELDS_OF[type];
  if (takes.thread && sample.thread !== null) size.thread = sample.thread;
  if (takes.length && sample.length !== null) size.length = sample.length;
  if (takes.outerDiameter && sample.outerDiameter !== null) {
    size.outerDiameter = sample.outerDiameter;
  }
  return {
    type,
    label: fields.map((f) => f.label).join(" × "),
    fields,
    example: sizeLabel(type, size),
  };
}

/**
 * The list a field must be taken from: the threads of the picture, a dowel's
 * diameters, a BT screw's sizes. A plunger's two numbers are each one of the
 * values the four sizes use, and the pair must be one of them (3×4, not 3×5).
 */
function optionsOf(
  type: PictureType,
  field: SizeField,
): readonly string[] | undefined {
  if (field === "thread") return threadOptions(type);
  if (type === "dowel" && field === "outerDiameter") {
    return DOWEL_DIAMETERS.map(String);
  }
  if ((type === "btbhcs" || type === "btshcs") && field === "outerDiameter") {
    return BT_DIAMETERS.map(String);
  }
  if (type === "plunger") {
    const index = field === "outerDiameter" ? 0 : 1;
    return [
      ...new Set(Object.keys(PLUNGER_BODY).map((key) => key.split("x")[index])),
    ] as string[];
  }
  return undefined;
}
