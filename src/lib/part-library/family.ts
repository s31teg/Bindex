import { z } from "zod";
import { KIND_IDS, KIND_LABELS } from "@/lib/part-kind/kinds";
import {
  PICTURE_TYPES,
  type PictureType,
  THREAD_SIZES,
} from "@/lib/part-picture";
import { TYPE_GROUPS } from "@/lib/picture-choice/words";
import { MATERIALS } from "./materials";
import { normaliseLine, normaliseLines, sentenceCase } from "./text";

/**
 * The description format of the parts library (format 1): what
 * one part is, as a document. The library site stores, checks and shows
 * nothing else, and the site draws every picture from it with a copy of
 * Bindex's own engine, so no picture is ever uploaded.
 *
 * The schema checks shapes, types and caps only, and is strict at every depth:
 * a field it does not know is refused. Everything with words of its own (the
 * characters, the standard's form, the materials, the sizes) is a check in
 * checks.ts, so each problem gets a sentence of its own.
 */

export const PART_FORMAT = 1;

/**
 * The ten categories a library part may have: the built-in kinds Bindex
 * reads, in `KIND_IDS` order, without "Lever connectors", which the library
 * does not list (check 8). family.test.ts pins this list against `KIND_IDS`
 * and `KIND_LABELS`.
 */
export const CATEGORY_LABELS = [
  "Machine screws",
  "Nuts",
  "Washers",
  "Inserts",
  "Ferrules",
  "Crimp terminals",
  "Self-tapping screws",
  "Dowel pins",
  "Magnets",
  "Spring plungers",
] as const;
export type CategoryLabel = (typeof CATEGORY_LABELS)[number];

/** A size of a drawn part: exactly the fields its picture takes (`sizeFieldsOf`). */
export type DrawnSize = {
  thread?: string;
  length?: number;
  outerDiameter?: number;
};
/** A size of a part with no picture yet: a label as written on the packet. */
export type PlainSize = { label: string };

export type PartDescription = {
  format: 1;
  title: string;
  names: string[];
  category?: CategoryLabel;
  picture: { type: PictureType } | null;
  standard?: string;
  sizes: DrawnSize[] | PlainSize[];
  materials: string[];
  packs?: number[];
  sources?: string;
};

const NAME_LENGTH = { min: 2, max: 80 } as const;

const drawnSizeSchema = z.strictObject({
  thread: z.string().min(1).max(10).optional(),
  length: z.number().optional(),
  outerDiameter: z.number().optional(),
});
const plainSizeSchema = z.strictObject({
  label: z.string().min(1).max(24),
});

const schema = z.strictObject({
  format: z.literal(PART_FORMAT),
  title: z.string().min(NAME_LENGTH.min).max(NAME_LENGTH.max),
  names: z
    .array(z.string().min(NAME_LENGTH.min).max(NAME_LENGTH.max))
    .min(1)
    .max(8),
  category: z.enum(CATEGORY_LABELS).optional(),
  picture: z.strictObject({ type: z.enum(PICTURE_TYPES) }).nullable(),
  standard: z.string().min(5).max(40).optional(),
  sizes: z.union([
    z.array(drawnSizeSchema).min(1).max(40),
    z.array(plainSizeSchema).min(1).max(40),
  ]),
  materials: z.array(z.string().min(1).max(30)).max(6),
  packs: z.array(z.int().min(1).max(100_000)).min(1).max(6).optional(),
  sources: z.string().min(1).max(500).optional(),
});

/** Strict at every depth: an unknown field anywhere is refused. Shapes, types and caps only. */
export const partDescriptionSchema: z.ZodType<PartDescription> = schema;

/** The schema as JSON Schema (draft 2020-12), so that other programs can read the format. */
export function partDescriptionJsonSchema(): object {
  return z.toJSONSchema(partDescriptionSchema);
}

/** The category of a picture's kind ("Machine screws" for a socket head cap screw). */
export function categoryOfType(type: PictureType): CategoryLabel {
  const group = TYPE_GROUPS.find((g) =>
    (g.types as readonly string[]).includes(type),
  );
  return (group ? KIND_LABELS[group.kind] : "") as CategoryLabel;
}

/** The ten categories again, derived from Bindex's own tables (family.test.ts compares them with the list above). */
export function categoryLabelsFromKinds(): string[] {
  return KIND_IDS.filter((id) => id !== "lever-connector").map(
    (id) => KIND_LABELS[id],
  );
}

const THREAD_RANK = new Map<string, number>(
  THREAD_SIZES.map((thread, index) => [thread, index]),
);
const MATERIAL_RANK = new Map<string, number>(
  MATERIALS.map((entry, index) => [entry.name, index]),
);

function numberFirst(a: number | undefined, b: number | undefined): number {
  if (a === b) return 0;
  if (a === undefined) return 1;
  if (b === undefined) return -1;
  return a - b;
}

/** Text in English order with its numbers read as numbers: "2 mm" before "10 mm". */
function compareText(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true });
}

function compareDrawn(a: DrawnSize, b: DrawnSize): number {
  const rankA = a.thread === undefined ? undefined : THREAD_RANK.get(a.thread);
  const rankB = b.thread === undefined ? undefined : THREAD_RANK.get(b.thread);
  return (
    numberFirst(rankA, rankB) ||
    compareText(a.thread ?? "", b.thread ?? "") ||
    numberFirst(a.outerDiameter, b.outerDiameter) ||
    numberFirst(a.length, b.length)
  );
}

function isPlainSize(size: DrawnSize | PlainSize): size is PlainSize {
  return "label" in size;
}

function normaliseSizes(
  sizes: DrawnSize[] | PlainSize[],
): DrawnSize[] | PlainSize[] {
  const list: (DrawnSize | PlainSize)[] = sizes;
  if (list.length > 0 && list.every(isPlainSize)) {
    return (list as PlainSize[])
      .map((size) => ({ label: normaliseLine(size.label) }))
      .sort((a, b) => compareText(a.label, b.label));
  }
  return (list as DrawnSize[])
    .map((size) => {
      const copy: DrawnSize = {};
      if (size.thread !== undefined) copy.thread = normaliseLine(size.thread);
      if (size.length !== undefined) copy.length = size.length;
      if (size.outerDiameter !== undefined)
        copy.outerDiameter = size.outerDiameter;
      return copy;
    })
    .sort(compareDrawn);
}

/**
 * What is saved (run at every save, in the browser for display and on the
 * server for truth): text fields NFKC, whitespace collapsed (the sources keep
 * their new lines), trimmed; `title` and `names` in sentence case; `names[0]`
 * set to `title`; `category` set from the picture's kind for a drawn part
 * (it cannot be chosen); sizes sorted (thread in `THREAD_SIZES` order, then
 * outside diameter, then length; plain labels in English order, their numbers read as numbers);
 * materials in the list's order and each once; packs ascending and each once.
 * A new object: the argument is not changed. Running it twice changes nothing.
 */
export function normaliseDescription(d: PartDescription): PartDescription {
  const title = sentenceCase(normaliseLine(d.title));
  const names = d.names.map((name) => sentenceCase(normaliseLine(name)));
  names[0] = title;
  const category =
    d.picture === null ? d.category : categoryOfType(d.picture.type);
  const rank = (name: string) =>
    MATERIAL_RANK.get(name) ?? Number.MAX_SAFE_INTEGER;
  return {
    format: PART_FORMAT,
    title,
    names,
    ...(category === undefined ? {} : { category }),
    picture: d.picture === null ? null : { type: d.picture.type },
    ...(d.standard === undefined
      ? {}
      : { standard: normaliseLine(d.standard) }),
    sizes: normaliseSizes(d.sizes),
    materials: [...new Set(d.materials.map(normaliseLine))].sort(
      (a, b) => rank(a) - rank(b) || a.localeCompare(b, "en"),
    ),
    ...(d.packs === undefined
      ? {}
      : { packs: [...new Set(d.packs)].sort((a, b) => a - b) }),
    ...(d.sources === undefined ? {} : { sources: normaliseLines(d.sources) }),
  };
}
