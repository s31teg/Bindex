import {
  BT_DIAMETERS,
  BT_LENGTH_RANGE,
  DOWEL_DIAMETERS,
  dowelLengthRange,
  fhcsMinLength,
  INSERT_LENGTH_RANGE,
  INSERT_TYPICAL,
  insertOdRange,
  isBtDiameter,
  isDowelDiameter,
  MAGNET_RANGE,
  magnetThicknessRange,
  materialsOf,
  NYLOC_THREADS,
  type PartInput,
  type PartMaterial,
  type PictureDrawing,
  type PictureType,
  PLUNGER_BODY,
  plungerKey,
  roundTo,
  SCREW_LENGTH_RANGE,
  THREAD_SIZES,
  type ThreadSize,
  typicalScrewLength,
  WASHER_BODY,
  WASHER_DIM_RANGE,
} from "@/lib/part-picture";
import { specAsStored } from "@/lib/spec";
import { checkPictureChoice, itemDrawing, type PictureChoice } from "./choice";
import { noPictureReason, suggestSpecs } from "./suggest";
import * as words from "./words";

/**
 * The chooser's model (design-spec amendment 48): which sizes each of the
 * fourteen pictures takes and their limits, how a typed sheet becomes a
 * drawing, where the sheet starts, and which row it marks. Pure; browser-safe.
 *
 * It asks what Bindex would draw only through `itemDrawing`, `suggestSpecs`
 * and `noPictureReason`, never the engine's own rule.
 */

export { TYPE_GROUPS } from "./words";

/** The controls of a picture's sizes. A plunger's "size" is its body diameter and length together. */
export type SheetField =
  | "thread"
  | "length"
  | "outerDiameter"
  | "size"
  | "finish";

/** What the sheet's controls hold, as text (a number field keeps what was typed). */
export type SheetValues = Partial<Record<SheetField, string>>;

/**
 * Which of a drawing's `thread`, `length` and `outerDiameter` each type
 * takes: the shape of the route's own table, which `url.ts` does not export
 * (a test pins it against `checkPictureChoice`).
 */
export const FIELDS_OF: Readonly<
  Record<
    PictureType,
    { thread: boolean; length: boolean; outerDiameter: boolean }
  >
> = {
  shcs: { thread: true, length: true, outerDiameter: false },
  bhcs: { thread: true, length: true, outerDiameter: false },
  fhcs: { thread: true, length: true, outerDiameter: false },
  nut: { thread: true, length: false, outerDiameter: false },
  washer: { thread: true, length: false, outerDiameter: false },
  squarenut: { thread: true, length: false, outerDiameter: false },
  nylocnut: { thread: true, length: false, outerDiameter: false },
  insert: { thread: true, length: true, outerDiameter: true },
  washerdim: { thread: true, length: true, outerDiameter: true },
  dowel: { thread: false, length: true, outerDiameter: true },
  magnet: { thread: false, length: true, outerDiameter: true },
  plunger: { thread: false, length: true, outerDiameter: true },
  btbhcs: { thread: false, length: true, outerDiameter: true },
  btshcs: { thread: false, length: true, outerDiameter: true },
};

export type Limits = { min: number; max: number; step: number };

/** The threads a picture's list offers. */
export function threadOptions(type: PictureType): readonly string[] {
  return type === "nylocnut" ? NYLOC_THREADS : THREAD_SIZES;
}

const PLUNGER_KEYS = Object.keys(PLUNGER_BODY);

function isThread(type: PictureType, value: string | undefined): boolean {
  return value !== undefined && threadOptions(type).includes(value);
}

function limitsOf(min: number, max: number, step: number): Limits {
  return { min: roundTo(min, step), max: roundTo(max, step), step };
}

const NUMBER_TEXT = /^\d{1,3}(?:[.,]\d+)?$/;

/** A typed number, a comma read as a point, or null when it is not a number the field takes. */
export function parseSheetNumber(text: string | undefined): number | null {
  const trimmed = (text ?? "").trim();
  if (!NUMBER_TEXT.test(trimmed)) return null;
  return Number(trimmed.replace(",", "."));
}

/** The numeric value of a list field that holds a number ("3" for a dowel's diameter). */
function listNumber(text: string | undefined): number | null {
  if (text === undefined || text.trim() === "") return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/**
 * The limits of a number field (null where the field is not a number, or a
 * limit depends on another field that holds nothing valid yet).
 */
export function numberLimits(
  type: PictureType,
  field: "length" | "outerDiameter",
  values: SheetValues,
): Limits | null {
  const thread = isThread(type, values.thread)
    ? (values.thread as ThreadSize)
    : null;
  switch (type) {
    case "shcs":
    case "bhcs":
      return field === "length"
        ? limitsOf(SCREW_LENGTH_RANGE.min, SCREW_LENGTH_RANGE.max, 0.5)
        : null;
    case "fhcs":
      return field === "length" && thread
        ? limitsOf(fhcsMinLength(thread), SCREW_LENGTH_RANGE.max, 0.5)
        : null;
    case "insert": {
      if (field === "length") {
        return limitsOf(INSERT_LENGTH_RANGE.min, INSERT_LENGTH_RANGE.max, 0.5);
      }
      if (!thread) return null;
      const range = insertOdRange(thread);
      return limitsOf(range.min, range.max, 0.1);
    }
    case "washerdim": {
      if (!thread) return null;
      const range = WASHER_DIM_RANGE[thread];
      const own = field === "length" ? range.h : range.od;
      return limitsOf(own.min, own.max, 0.1);
    }
    case "dowel": {
      if (field !== "length") return null;
      const diameter = listNumber(values.outerDiameter);
      if (diameter === null || !isDowelDiameter(diameter)) return null;
      const range = dowelLengthRange(diameter);
      return limitsOf(range.min, range.max, 0.5);
    }
    case "magnet": {
      if (field === "outerDiameter") {
        return limitsOf(
          MAGNET_RANGE.diameter.min,
          MAGNET_RANGE.diameter.max,
          0.1,
        );
      }
      const typed = parseSheetNumber(values.outerDiameter);
      const diameter = typed === null ? null : roundTo(typed, 0.1);
      const range =
        diameter !== null &&
        diameter >= MAGNET_RANGE.diameter.min &&
        diameter <= MAGNET_RANGE.diameter.max
          ? magnetThicknessRange(diameter)
          : MAGNET_RANGE.thickness;
      return limitsOf(range.min, range.max, 0.1);
    }
    case "btbhcs":
    case "btshcs":
      return field === "length"
        ? limitsOf(BT_LENGTH_RANGE.min, BT_LENGTH_RANGE.max, 0.5)
        : null;
    default:
      return null;
  }
}

/** What one control of the sheet is, for the component to draw. */
export type SheetFieldModel = {
  field: SheetField;
  label: string;
  /** `list` is a Select, `number` a text field, `segmented` the finish, `fixed` the finish with no control. */
  control: "list" | "number" | "segmented" | "fixed";
  options: { value: string; label: string }[];
  /** For a number field: its limits for the values now. */
  limits: Limits | null;
  help: string | null;
};

const NO_OPTIONS: { value: string; label: string }[] = [];

/** The materials a type is drawn in, in the sheet's order. */
export function finishOptions(type: PictureType): PartMaterial[] {
  const allowed = materialsOf(type);
  return (["steel", "black", "brass"] as const).filter((m) =>
    allowed.includes(m),
  );
}

/** The controls of a picture, in order, with their help for the values now. */
export function sheetFields(
  type: PictureType,
  values: SheetValues,
): SheetFieldModel[] {
  const out: SheetFieldModel[] = [];
  const thread = isThread(type, values.thread)
    ? (values.thread as string)
    : null;
  const number = (
    field: "length" | "outerDiameter",
    label: string,
    help: (limits: Limits) => string | null,
  ) => {
    const limits = numberLimits(type, field, values);
    out.push({
      field,
      label,
      control: "number",
      options: NO_OPTIONS,
      limits,
      help: limits ? help(limits) : null,
    });
  };
  const list = (
    field: SheetField,
    label: string,
    options: { value: string; label: string }[],
    help: string | null = null,
  ) => out.push({ field, label, control: "list", options, limits: null, help });
  const threadList = () =>
    list(
      "thread",
      words.LABEL_THREAD,
      threadOptions(type).map((t) => ({ value: t, label: t })),
      type === "nylocnut" ? words.HELP_NYLOC : null,
    );
  const lengthHelp = (l: Limits) => words.helpLength(l.min, l.max);
  const withThread = (l: Limits) =>
    thread ? words.helpOutsideDiameter(l.min, l.max, thread) : null;
  const magnetHelp = (l: Limits) => words.helpMagnet(l.min, l.max);

  switch (type) {
    case "shcs":
    case "bhcs":
    case "fhcs":
      threadList();
      number("length", words.LABEL_LENGTH, lengthHelp);
      break;
    case "nut":
    case "nylocnut":
    case "squarenut":
    case "washer":
      threadList();
      break;
    case "insert":
      threadList();
      number("outerDiameter", words.LABEL_OUTSIDE_DIAMETER, withThread);
      number("length", words.LABEL_LENGTH, lengthHelp);
      break;
    case "washerdim":
      threadList();
      number("outerDiameter", words.LABEL_OUTSIDE_DIAMETER, withThread);
      number("length", words.LABEL_THICKNESS, withThread);
      break;
    case "dowel":
      list(
        "outerDiameter",
        words.LABEL_DIAMETER_LIST,
        DOWEL_DIAMETERS.map((d) => ({ value: String(d), label: `${d} mm` })),
      );
      number("length", words.LABEL_LENGTH, lengthHelp);
      break;
    case "magnet":
      number("outerDiameter", words.LABEL_DIAMETER_NUMBER, magnetHelp);
      number("length", words.LABEL_THICKNESS, magnetHelp);
      break;
    case "plunger":
      list(
        "size",
        words.LABEL_SIZE,
        PLUNGER_KEYS.map((key) => ({
          value: key,
          label: `${key.replace("x", "×")} mm`,
        })),
        words.HELP_PLUNGER,
      );
      break;
    case "btbhcs":
    case "btshcs":
      list(
        "outerDiameter",
        words.LABEL_SIZE,
        BT_DIAMETERS.map((d) => ({ value: String(d), label: `BT${d}` })),
      );
      number("length", words.LABEL_LENGTH, lengthHelp);
      break;
  }
  const finishes = finishOptions(type);
  out.push({
    field: "finish",
    label: words.LABEL_FINISH,
    control: finishes.length > 1 ? "segmented" : "fixed",
    options: finishes.map((m) => ({ value: m, label: words.FINISH_NAMES[m] })),
    limits: null,
    help: finishes.length > 1 ? null : words.FINISH_FIXED,
  });
  return out;
}

export type SheetReading =
  | { ok: true; drawing: PictureDrawing }
  | { ok: false; errors: Partial<Record<SheetField, string>> };

/**
 * What "Use this picture" and the live preview read: the drawing the sheet's
 * values make, or each field's own error. A drawing the route would not
 * answer is never returned: the last step is `checkPictureChoice`.
 */
export function readSheet(
  type: PictureType,
  values: SheetValues,
): SheetReading {
  const errors: Partial<Record<SheetField, string>> = {};
  const takes = FIELDS_OF[type];

  let thread: string | null = null;
  if (takes.thread) {
    if (isThread(type, values.thread)) thread = values.thread as string;
    else errors.thread = words.LIST_ERROR;
  }

  const numberOf = (
    field: "length" | "outerDiameter",
    limits: Limits | null,
  ): number | null => {
    const typed = parseSheetNumber(values[field]);
    if (limits === null) {
      // A limit that waits on a field that is wrong: that field has the error.
      return null;
    }
    const rounded = typed === null ? null : roundTo(typed, limits.step);
    if (rounded === null || rounded < limits.min || rounded > limits.max) {
      errors[field] = words.numberError(limits.min, limits.max);
      return null;
    }
    return rounded;
  };

  let length: number | null = null;
  let outerDiameter: number | null = null;
  switch (type) {
    case "plunger": {
      const key = values.size ?? "";
      const [d, l] = key.split("x").map(Number);
      if (PLUNGER_KEYS.includes(key) && d !== undefined && l !== undefined) {
        outerDiameter = d;
        length = l;
      } else {
        errors.size = words.LIST_ERROR;
      }
      break;
    }
    case "dowel": {
      const diameter = listNumber(values.outerDiameter);
      if (diameter !== null && isDowelDiameter(diameter)) {
        outerDiameter = diameter;
      } else {
        errors.outerDiameter = words.LIST_ERROR;
      }
      length = numberOf("length", numberLimits(type, "length", values));
      break;
    }
    case "btbhcs":
    case "btshcs": {
      const size = listNumber(values.outerDiameter);
      if (size !== null && isBtDiameter(size)) {
        outerDiameter = size;
      } else {
        errors.outerDiameter = words.LIST_ERROR;
      }
      length = numberOf("length", numberLimits(type, "length", values));
      break;
    }
    default: {
      if (takes.outerDiameter) {
        outerDiameter = numberOf(
          "outerDiameter",
          numberLimits(type, "outerDiameter", values),
        );
      }
      if (takes.length) {
        length = numberOf("length", numberLimits(type, "length", values));
      }
    }
  }

  const finishes = finishOptions(type);
  let material: PartMaterial = "steel";
  if (finishes.length === 1) {
    material = finishes[0] as PartMaterial;
  } else if (finishes.includes(values.finish as PartMaterial)) {
    material = values.finish as PartMaterial;
  } else {
    errors.finish = words.LIST_ERROR;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const drawing = {
    type,
    thread: takes.thread ? thread : null,
    length: takes.length ? length : null,
    outerDiameter: takes.outerDiameter ? outerDiameter : null,
    material,
  } as PictureDrawing;
  const checked = checkPictureChoice({ source: "drawing", drawing });
  if (!checked.ok) {
    const field = checked.path[1];
    const named: SheetField =
      field === "thread" || field === "length" || field === "outerDiameter"
        ? field
        : "length";
    return {
      ok: false,
      errors: { [type === "plunger" ? "size" : named]: checked.message },
    };
  }
  if (checked.choice.source !== "drawing") {
    return { ok: false, errors: { length: words.LIST_ERROR } };
  }
  return { ok: true, drawing: checked.choice.drawing };
}

// --- Where the sheet starts ---------------------------------------------------

// A comma between digits is a decimal comma (M2,5 is the thread M2.5), as the rule reads it.
const THREAD_IN_TEXT = /(?<![A-Za-z0-9])[Mm](\d+(?:[.,]\d+)?)/;
const BT_IN_TEXT = /(?<![A-Za-z0-9])[Bb][Tt](\d+(?:[.,]\d+)?)/;

function numbersAfter(spec: string, start: number): number[] {
  return [...spec.slice(start).matchAll(/\d+(?:[.,]\d+)?/g)].map((m) =>
    Number(m[0].replace(",", ".")),
  );
}

/** A spec's number rounded to the step, when it lies inside the limits; else the type's usual one. */
function within(
  value: number | undefined,
  limits: Limits,
  usual: number,
): number {
  if (value === undefined) return usual;
  const rounded = roundTo(value, limits.step);
  return rounded >= limits.min && rounded <= limits.max ? rounded : usual;
}

function valuesOfDrawing(drawing: PictureDrawing): SheetValues {
  const out: SheetValues = {};
  if (drawing.thread !== null) out.thread = drawing.thread;
  switch (drawing.type) {
    case "plunger":
      out.size = plungerKey(drawing.outerDiameter, drawing.length);
      break;
    case "dowel":
    case "btbhcs":
    case "btshcs":
      out.outerDiameter = String(drawing.outerDiameter);
      out.length = String(drawing.length);
      break;
    default:
      if (drawing.length !== null) out.length = String(drawing.length);
      if (drawing.outerDiameter !== null) {
        out.outerDiameter = String(drawing.outerDiameter);
      }
  }
  return out;
}

function valuesFromSpec(type: PictureType, spec: string): SheetValues {
  const out: SheetValues = {};
  const takes = FIELDS_OF[type];
  const tokenM = THREAD_IN_TEXT.exec(spec);
  const tokenBt = BT_IN_TEXT.exec(spec);
  const isBt = type === "btbhcs" || type === "btshcs";

  let thread: ThreadSize = "M3";
  if (takes.thread) {
    const found = tokenM ? `M${(tokenM[1] as string).replace(",", ".")}` : "";
    if (isThreadOf(type, found)) thread = found as ThreadSize;
    out.thread = thread;
  }
  let start = 0;
  if (takes.thread && tokenM) start = tokenM.index + tokenM[0].length;
  if (isBt && tokenBt) start = tokenBt.index + tokenBt[0].length;
  const nums = numbersAfter(spec, start);

  switch (type) {
    case "shcs":
    case "bhcs":
    case "fhcs": {
      const limits = numberLimits(type, "length", { thread }) as Limits;
      const usual = Math.max(
        typicalScrewLength(thread),
        type === "fhcs" ? fhcsMinLength(thread) : 0,
      );
      out.length = String(within(nums[0], limits, usual));
      break;
    }
    case "insert": {
      const od = within(
        nums[0],
        numberLimits(type, "outerDiameter", { thread }) as Limits,
        INSERT_TYPICAL[thread].od,
      );
      const length = within(
        nums[1],
        numberLimits(type, "length", { thread }) as Limits,
        INSERT_TYPICAL[thread].length,
      );
      out.outerDiameter = String(od);
      out.length = String(length);
      break;
    }
    case "washerdim": {
      out.outerDiameter = String(
        within(
          nums[0],
          numberLimits(type, "outerDiameter", { thread }) as Limits,
          WASHER_BODY[thread].d2,
        ),
      );
      out.length = String(
        within(
          nums[1],
          numberLimits(type, "length", { thread }) as Limits,
          WASHER_BODY[thread].h,
        ),
      );
      break;
    }
    case "dowel": {
      const typed = nums[0] === undefined ? undefined : roundTo(nums[0], 0.1);
      const diameter =
        typed !== undefined && isDowelDiameter(typed) ? typed : 3;
      const range = dowelLengthRange(diameter);
      out.outerDiameter = String(diameter);
      out.length = String(
        within(
          nums[1],
          limitsOf(range.min, range.max, 0.5),
          Math.max(5 * diameter, range.min),
        ),
      );
      break;
    }
    case "magnet": {
      const diameter = within(
        nums[0],
        limitsOf(MAGNET_RANGE.diameter.min, MAGNET_RANGE.diameter.max, 0.1),
        10,
      );
      const range = magnetThicknessRange(diameter);
      out.outerDiameter = String(diameter);
      out.length = String(
        within(
          nums[1],
          limitsOf(range.min, range.max, 0.1),
          Math.min(3, diameter),
        ),
      );
      break;
    }
    case "plunger": {
      const key =
        nums[0] !== undefined && nums[1] !== undefined
          ? plungerKey(nums[0], nums[1])
          : "";
      out.size = PLUNGER_KEYS.includes(key) ? key : "3x4";
      break;
    }
    case "btbhcs":
    case "btshcs": {
      const typed = tokenBt
        ? Number((tokenBt[1] as string).replace(",", "."))
        : Number.NaN;
      out.outerDiameter = String(isBtDiameter(typed) ? typed : 3);
      out.length = String(
        within(
          nums[0],
          limitsOf(BT_LENGTH_RANGE.min, BT_LENGTH_RANGE.max, 0.5),
          8,
        ),
      );
      break;
    }
    default:
      break;
  }
  return out;
}

function isThreadOf(type: PictureType, value: string): boolean {
  return threadOptions(type).includes(value);
}

/** The finish a sheet starts on: the drawing's, else brass or black when the name or material says so, else steel. */
function startingFinish(type: PictureType, from: SheetStart): PartMaterial {
  const allowed = finishOptions(type);
  if (from.drawing && allowed.includes(from.drawing.material)) {
    return from.drawing.material;
  }
  const text = `${from.name} ${from.material}`;
  const found = /\bbrass\b/i.test(text)
    ? "brass"
    : /\bblack\b/i.test(text)
      ? "black"
      : "steel";
  return allowed.includes(found) ? found : "steel";
}

export type SheetStart = {
  /** What `sheetGuide` gives: the chosen drawing, else Bindex's own, else the first suggestion's, else null. */
  drawing: PictureDrawing | null;
  spec: string;
  name: string;
  material: string;
};

/**
 * What a sheet opens on for a picture: the guide drawing's sizes when it is of
 * this type, else the typed spec's numbers (a number outside its limits takes
 * the type's usual one), else the type's usual sizes. Every number is already
 * rounded to its step. Values are text, as the fields hold them.
 */
export function startingValues(
  type: PictureType,
  from: SheetStart,
): SheetValues {
  const sizes =
    from.drawing && from.drawing.type === type
      ? valuesOfDrawing(from.drawing)
      : valuesFromSpec(type, specAsStored(from.spec));
  return { ...sizes, finish: startingFinish(type, from) };
}

/**
 * The best guide to a sheet's sizes: the chosen drawing; else the drawing
 * Bindex itself decides for the typed text (also while "no picture" is
 * chosen); else the first suggestion's; else null.
 */
export function sheetGuide(
  typed: PartInput,
  choice: PictureChoice | null,
): PictureDrawing | null {
  if (choice?.source === "drawing") return choice.drawing;
  const stored = { ...typed, spec: specAsStored(typed.spec ?? "") };
  return (
    itemDrawing({ ...stored, pictureChoice: null }) ??
    suggestSpecs(stored)[0]?.drawing ??
    null
  );
}

export type MarkedRow = { type: PictureType; why: "shown" | "nearest" };

/**
 * The row of the list that is marked, at most one: the picture the field shows;
 * else the one Bindex would draw (while "no picture" is chosen); else the type
 * the name, spec or material nearly draws; else none.
 */
export function markedRow(
  typed: PartInput,
  choice: PictureChoice | null,
): MarkedRow | null {
  const stored = { ...typed, spec: specAsStored(typed.spec ?? "") };
  const shown = itemDrawing({ ...stored, pictureChoice: choice });
  if (shown) return { type: shown.type, why: "shown" };
  const own = itemDrawing({ ...stored, pictureChoice: null });
  if (own) return { type: own.type, why: "nearest" };
  const reason = noPictureReason(stored);
  if (reason && reason.reason !== "name") {
    return { type: reason.type, why: "nearest" };
  }
  return null;
}
