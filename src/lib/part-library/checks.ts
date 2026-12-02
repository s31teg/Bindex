import { isGtin } from "@/lib/barcode";
import { type KindId, LEVER_NUMBERS } from "@/lib/part-kind/kinds";
import { readPart } from "@/lib/part-kind/read";
import { FASTENER_THREADS, SCREW_LENGTHS } from "@/lib/part-kind/sizes";
import {
  materialsOf,
  PICTURE_SIZES,
  type PictureDrawing,
  type PictureType,
  parsePictureQuery,
  partPictureUrl,
} from "@/lib/part-picture";
import { itemDrawing } from "@/lib/picture-choice/choice";
import {
  finishOptions,
  readSheet,
  type SheetField,
} from "@/lib/picture-choice/sheet";
import { PROBE_MATERIALS } from "@/lib/picture-choice/suggest";
import { FINISH_NAMES, TYPE_NOUN } from "@/lib/picture-choice/words";
import { extractProductCode } from "@/lib/product-code";
import { foldText } from "@/lib/spec";
import { DENIED_NAMES } from "./denied";
import {
  type DrawnSize,
  normaliseDescription,
  type PartDescription,
  type PlainSize,
  partDescriptionSchema,
} from "./family";
import { type Namer, pathText, shapeProblems } from "./issues";
import { materialByName } from "./materials";
import {
  fieldWords,
  hasAllFields,
  sheetFieldWord,
  sheetValuesOf,
  sizeFieldsOf,
  sizeLabel,
  sizeStepProblem,
} from "./sizes";
import {
  firstOutsideClass,
  normaliseLine,
  normaliseLines,
  sentenceCase,
} from "./text";

/**
 * The checks a part goes through, in their order and with their words.
 * A check has a code, a level and the field it is about:
 * "blocking" stops a proposal being sent, "eye" is something for a person to
 * look at. Checks 1 to 15 and 17 are pure and run in the browser while a
 * person types; check 16 needs the live parts the site reads from its index
 * and so runs on the server only (never against waiting proposals).
 */

export type Finding = {
  code: string;
  level: "blocking" | "eye";
  /** A path such as `title`, `names.1`, `sizes.3`, `materials.0`, or `summary`. */
  field: string;
  text: string;
  /** The live part a finding is about: set by check 16 only. The site draws its own link from it. */
  slug?: string;
};

/** A part already in the library, as the site's index holds it. */
export type LivePart = {
  slug: string;
  title: string;
  names: readonly string[];
  pictureType: PictureType | null;
  sizeLabels: readonly string[];
};

export type CheckContext = {
  liveParts: readonly LivePart[];
  /** The part being changed, so that it is not its own duplicate. */
  ownSlug?: string;
};

export function isBlocking(findings: readonly Finding[]): boolean {
  return findings.some((finding) => finding.level === "blocking");
}

// --- Words ---------------------------------------------------------------------

const NAME_CLASS_HELP = "Use letters, digits, spaces and - . , ( ) / ×.";
const SOURCES_CLASS_HELP =
  "Use letters, digits, spaces and - . , ( ) / × and : ; ' \" ! ? % + = * & and new lines.";

/** What a person calls the field at a path of a description. */
const descriptionFieldName: Namer = (path) => {
  const [head, index, tail] = path;
  const n = typeof index === "number" ? index + 1 : null;
  switch (head) {
    case undefined:
      return "Description";
    case "format":
      return "Format";
    case "title":
      return "Title";
    case "names":
      return n === null ? "Names" : `Name ${n}`;
    case "category":
      return "Category";
    case "picture":
      return "Picture";
    case "standard":
      return "Standard";
    case "sizes":
      if (n === null) return "Sizes";
      return tail === undefined || tail === "label"
        ? `Size ${n}`
        : `Size ${n}, ${String(tail)}`;
    case "materials":
      return n === null ? "Materials" : `Material ${n}`;
    case "packs":
      return n === null ? "Packet sizes" : `Packet size ${n}`;
    case "sources":
      return "Sources";
    default:
      return String(head);
  }
};

const KIND_WORDS: Readonly<Record<KindId, string>> = {
  "machine-screw": "a machine screw",
  nut: "a nut",
  washer: "a washer",
  insert: "an insert",
  "lever-connector": "a lever connector",
  ferrule: "a ferrule",
  "crimp-terminal": "a crimp terminal",
  "self-tapping-screw": "a self-tapping screw",
  "dowel-pin": "a dowel pin",
  magnet: "a magnet",
  "spring-plunger": "a spring plunger",
};

// --- What the text must not carry (check 5) -------------------------------------

const WEB_TLDS = "com|net|org|io|co|uk|de|fr|eu|shop|store";
const WEB_ADDRESS = new RegExp(
  `://|www\\.|(?<=[A-Za-z0-9-])\\.(?:${WEB_TLDS})(?![A-Za-z0-9])`,
  "i",
);
const DIGIT_RUN = /(?<![0-9])[0-9]{8,14}(?![0-9])/g;
const GTIN_LENGTHS = new Set([8, 12, 13, 14]);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The denied names, longest first, each as a whole-word pattern over folded text. */
const DENIED_PATTERNS = [...DENIED_NAMES]
  .sort((a, b) => b.length - a.length)
  .map((name) => ({
    name,
    pattern: new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(foldText(name))}(?![\\p{L}\\p{N}])`,
      "gu",
    ),
  }));

/** The denied names that appear as whole words in `text`; a name inside a longer one that was found is not found again. */
function deniedIn(text: string): string[] {
  const folded = foldText(text);
  const taken: [number, number][] = [];
  const found: string[] = [];
  for (const { name, pattern } of DENIED_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of folded.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      if (taken.some(([a, b]) => start < b && end > a)) continue;
      taken.push([start, end]);
      if (!found.includes(name)) found.push(name);
    }
  }
  return found;
}

/**
 * What check 5 finds in one text, as sentences, in this order: a web address,
 * ® or ™, a barcode, a shop's product code, a shop or maker name. `raw` is the
 * text as typed, because NFKC turns ™ into "TM" before the text is checked.
 */
function bannedSentences(text: string, raw: string): string[] {
  const sentences: string[] = [];
  const forms = [text, raw];
  if (forms.some((form) => WEB_ADDRESS.test(form))) {
    sentences.push("No web addresses in a part.");
  }
  if (forms.some((form) => /[®™]/.test(form))) {
    sentences.push("No ® or ™ in a part.");
  }
  const seen = new Set<string>();
  for (const match of text.matchAll(DIGIT_RUN)) {
    const digits = match[0];
    if (seen.has(digits)) continue;
    seen.add(digits);
    if (GTIN_LENGTHS.has(digits.length) && isGtin(digits)) {
      sentences.push(
        `"${digits}" looks like a barcode. Barcodes are added on their own, later.`,
      );
    }
  }
  const code = extractProductCode(text);
  if (code !== null) {
    sentences.push(
      `"${code}" looks like a shop's product code. Parts name no shop.`,
    );
  }
  for (const name of deniedIn(text)) {
    sentences.push(
      `"${name}" is a shop or maker name. Parts name no shop or maker.`,
    );
  }
  return sentences;
}

/**
 * A change summary made plain the way `normaliseDescription` makes `sources`
 * plain (it is the same function): NFKC, every \r\n and lone \r a \n, each
 * line trimmed with its runs of spaces collapsed, runs of empty lines one,
 * none at either end. A browser posts a text area's new lines as \r\n, so a
 * service calls this first, checks the result with
 * `checkSummary(text, typed)` (which checks the text exactly as given, and
 * reads the text as typed for the signs NFKC would hide) and stores `text`.
 */
export function normaliseSummary(text: string): string {
  return normaliseLines(text);
}

/**
 * A change summary is checked like a sources text: steps 2 and 5, field
 * "summary". `raw` is the text as typed: give it when `text` is the result of
 * `normaliseSummary(raw)`, so that what check 5 reads in the raw input of a
 * description (a ™, which NFKC turns into "TM", a web address) is read in the
 * summary too, as `checkPart` does. With one argument, the text is its own raw
 * form.
 */
export function checkSummary(text: string, raw: string = text): Finding[] {
  const findings: Finding[] = [];
  const name = "What changed and why";
  const outside = firstOutsideClass(text, "sources");
  if (outside !== null) {
    findings.push({
      code: "characters",
      level: "blocking",
      field: "summary",
      text: `${name}: ${outside} cannot be used. ${SOURCES_CLASS_HELP}`,
    });
  }
  for (const sentence of bannedSentences(text.normalize("NFKC"), raw)) {
    findings.push({
      code: "banned",
      level: "blocking",
      field: "summary",
      text: sentence,
    });
  }
  return findings;
}

// --- The input: text made plain before it is read -------------------------------

function valueAt(input: unknown, path: readonly PropertyKey[]): unknown {
  let value: unknown = input;
  for (const key of path) {
    if (typeof value !== "object" || value === null) return undefined;
    value = (value as Record<PropertyKey, unknown>)[key];
  }
  return value;
}

const MAX_DEPTH = 8;

/** Every text of the input NFKC, in one-space whitespace and trimmed (the sources keep their lines); the keys and the shape are not touched. */
function plainTexts(value: unknown, key: string | null, depth = 0): unknown {
  if (typeof value === "string") {
    return key === "sources" ? normaliseLines(value) : normaliseLine(value);
  }
  if (depth >= MAX_DEPTH || typeof value !== "object" || value === null) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => plainTexts(item, key, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [name, item] of Object.entries(value)) {
    out[name] = plainTexts(item, name, depth + 1);
  }
  return out;
}

// --- Sizes ------------------------------------------------------------------------

function isPlain(size: DrawnSize | PlainSize): size is PlainSize {
  return "label" in size;
}

/** The list of fields of a size, as it is written in the finding: "sizes.3". */
const sizePath = (index: number) => `sizes.${index}`;

function finishWords(type: PictureType): string {
  const names = materialsOf(type).map((m) => FINISH_NAMES[m].toLowerCase());
  return names.join(" or ");
}

/** The address of a drawing as the route would parse it; its refusal, or null. */
export function addressRefusal(
  drawing: PictureDrawing,
): { field: string; message: string } | null {
  const url = partPictureUrl(drawing, {
    size: PICTURE_SIZES[2],
    ratio: 2,
    scheme: "light",
  });
  const query = Object.fromEntries(
    new URL(url, "http://localhost").searchParams,
  );
  const parsed = parsePictureQuery(query);
  return parsed.ok ? null : { field: parsed.field, message: parsed.message };
}

/** The finishes to try each size with: those of the part's materials the picture is drawn in; if none, the picture's first (a size is wrong whatever the material). */
function finishesFor(
  type: PictureType,
  materials: readonly string[],
): ("steel" | "black" | "brass")[] {
  const allowed = materialsOf(type);
  const finishes: ("steel" | "black" | "brass")[] = [];
  for (const name of materials) {
    const finish = materialByName(name)?.finish ?? null;
    if (
      finish !== null &&
      allowed.includes(finish) &&
      !finishes.includes(finish)
    ) {
      finishes.push(finish);
    }
  }
  if (finishes.length === 0) {
    const first = finishOptions(type)[0];
    if (first) finishes.push(first);
  }
  return finishes;
}

// --- checkPart ---------------------------------------------------------------------

type TextField = {
  field: string;
  name: string;
  kind: "name" | "sources";
  text: string;
  raw: string;
};

/** The most "already in the library" findings one part gets: three are enough to look at. */
const MAX_DUPLICATES = 3;

/**
 * The part's checks, in order. Step 1 (the shape) stops the
 * rest: `description` is then null. Otherwise it is the normalised
 * description, whatever the findings, and `findings` lists every check in the
 * order of the table of checks. Check 16 compares with `context.liveParts`;
 * without a context it finds nothing.
 *
 * A finding's `field` points into the description as it was sent (the order
 * of its sizes, names and materials), not into the sorted one that is saved,
 * so the form that sent it can show the finding where the person typed.
 */
export function checkPart(
  input: unknown,
  context: CheckContext = { liveParts: [] },
): { description: PartDescription | null; findings: Finding[] } {
  const findings: Finding[] = [];
  const add = (
    code: string,
    level: Finding["level"],
    field: string,
    text: string,
    slug?: string,
  ) => {
    findings.push(
      slug ? { code, level, field, text, slug } : { code, level, field, text },
    );
  };

  // 1. shape
  const prepared = plainTexts(input, null);
  const parsed = partDescriptionSchema.safeParse(prepared);
  if (!parsed.success) {
    for (const problem of shapeProblems(
      parsed.error,
      prepared,
      descriptionFieldName,
    )) {
      add("shape", "blocking", problem.field, problem.text);
    }
    return { description: null, findings };
  }
  const data = parsed.data;
  const description = normaliseDescription(data);
  const type = description.picture?.type ?? null;
  const sizes = data.sizes as (DrawnSize | PlainSize)[];
  const materials = data.materials;

  // The texts, in field order. names.0 is the title again unless a person wrote another.
  const texts: TextField[] = [];
  const addText = (
    path: (string | number)[],
    kind: TextField["kind"],
    text: string | undefined,
  ) => {
    if (text === undefined) return;
    const raw = valueAt(input, path);
    texts.push({
      field: pathText(path),
      name: descriptionFieldName(path),
      kind,
      text,
      raw: typeof raw === "string" ? raw : text,
    });
  };
  addText(["title"], "name", data.title);
  data.names.forEach((name, i) => {
    if (i > 0 || name !== data.title) addText(["names", i], "name", name);
  });
  addText(["standard"], "name", data.standard);
  sizes.forEach((size, i) => {
    if (isPlain(size)) addText(["sizes", i, "label"], "name", size.label);
  });
  addText(["sources"], "sources", data.sources);

  // 2. characters
  for (const t of texts) {
    const outside = firstOutsideClass(t.text, t.kind);
    if (outside === null) continue;
    const help = t.kind === "sources" ? SOURCES_CLASS_HELP : NAME_CLASS_HELP;
    add(
      "characters",
      "blocking",
      t.field,
      `${t.name}: ${outside} cannot be used. ${help}`,
    );
  }

  // 3. sentence: the first name is the title; no name twice
  if (sentenceCase(data.names[0] ?? "") !== sentenceCase(data.title)) {
    add("sentence", "blocking", "names.0", "The first name must be the title.");
  }
  const foldedNames = new Set<string>();
  data.names.forEach((typed, i) => {
    const name = sentenceCase(typed);
    const key = foldText(name);
    if (foldedNames.has(key)) {
      add("sentence", "blocking", `names.${i}`, `"${name}" is listed twice.`);
    }
    foldedNames.add(key);
  });

  // 4. standard
  if (
    data.standard !== undefined &&
    !/^(?:ISO|DIN|EN|ASME|BS|JIS) [0-9]/.test(data.standard)
  ) {
    add(
      "standard",
      "blocking",
      "standard",
      "Write the standard as ISO, DIN, EN, ASME, BS or JIS, a space and its number, like ISO 4762.",
    );
  }

  // 5. banned
  const bannable: TextField[] = [...texts];
  materials.forEach((material, i) => {
    const raw = valueAt(input, ["materials", i]);
    bannable.push({
      field: `materials.${i}`,
      name: `Material ${i + 1}`,
      kind: "name",
      text: material,
      raw: typeof raw === "string" ? raw : material,
    });
  });
  for (const t of bannable) {
    for (const sentence of bannedSentences(t.text, t.raw)) {
      add("banned", "blocking", t.field, sentence);
    }
  }

  // 6. material_unknown
  const known = materials.map((name) => materialByName(name));
  materials.forEach((name, i) => {
    if (known[i] === undefined) {
      add(
        "material_unknown",
        "blocking",
        `materials.${i}`,
        `"${name}" is not on the material list. Choose one from the list, or ask for it to be added.`,
      );
    }
  });

  // 7. material_finish
  if (type !== null) {
    const allowed = materialsOf(type);
    materials.forEach((name, i) => {
      const finish = known[i]?.finish ?? null;
      if (finish !== null && !allowed.includes(finish)) {
        const finishes = finishWords(type);
        add(
          "material_finish",
          "blocking",
          `materials.${i}`,
          `Bindex draws a ${TYPE_NOUN[type]} in ${finishes} only, so "${name}" cannot be shown. Remove it, or choose a material drawn in ${finishes}.`,
        );
      }
    });
  }

  // 8. lever
  const leverNumbers = Object.values(LEVER_NUMBERS).flatMap((line) =>
    Object.values(line),
  );
  sizes.forEach((size, i) => {
    const label = isPlain(size)
      ? size.label
      : type !== null
        ? sizeLabel(type, size)
        : "";
    const leverNumber = leverNumbers.some((n) =>
      new RegExp(`(?<![0-9])${escapeRegExp(n)}(?![0-9])`).test(label),
    );
    if (leverNumber) {
      add(
        "lever",
        "blocking",
        sizePath(i),
        "Lever connector sizes are a maker's catalogue numbers, which the library does not list.",
      );
    }
  });

  // 9. size_fields, 10. size_draws
  const unsound = new Set<number>();
  if (type === null) {
    sizes.forEach((size, i) => {
      if (isPlain(size)) return;
      unsound.add(i);
      add(
        "size_fields",
        "blocking",
        sizePath(i),
        `Size ${i + 1}: a part with no picture needs a label.`,
      );
    });
  } else {
    const takes = new Set<string>(sizeFieldsOf(type));
    sizes.forEach((size, i) => {
      const keys = Object.keys(size);
      const complete = [...takes].every((field) => keys.includes(field));
      const extra = keys.some((key) => !takes.has(key));
      if (complete && !extra) return;
      unsound.add(i);
      const label = complete
        ? sizeLabel(type, size as DrawnSize)
        : `Size ${i + 1}`;
      add(
        "size_fields",
        "blocking",
        sizePath(i),
        `${label}: a ${TYPE_NOUN[type]} needs ${fieldWords(type)}.`,
      );
    });
    const finishes = finishesFor(type, materials);
    sizes.forEach((size, i) => {
      if (unsound.has(i) || isPlain(size)) return;
      const label = sizeLabel(type, size);
      const problem = sizeStepProblem(type, size);
      if (problem) {
        unsound.add(i);
        add(
          "size_draws",
          "blocking",
          `${sizePath(i)}.${problem.field}`,
          `${label}, ${sheetFieldWord(type, problem.field)}: Bindex draws this in steps of ${problem.step} mm. Use ${problem.rounded}.`,
        );
        return;
      }
      const said = new Set<string>();
      const refuse = (field: string, text: string) => {
        if (said.has(text)) return;
        said.add(text);
        unsound.add(i);
        add("size_draws", "blocking", field, text);
      };
      for (const finish of finishes) {
        const reading = readSheet(type, sheetValuesOf(type, size, finish));
        if (!reading.ok) {
          for (const [field, words] of Object.entries(reading.errors)) {
            refuse(
              field === "size" || field === "finish"
                ? sizePath(i)
                : `${sizePath(i)}.${field}`,
              `${label}, ${sheetFieldWord(type, field as SheetField)}: ${words}`,
            );
          }
          continue;
        }
        const refused = addressRefusal(reading.drawing);
        if (refused) {
          const field =
            refused.field === "od" ? "outerDiameter" : refused.field;
          refuse(
            sizePath(i),
            `${label}, ${sheetFieldWord(type, field as SheetField)}: ${refused.message}`,
          );
        }
      }
    });
  }

  // 11. size_twice
  const labelsSeen = new Set<string>();
  sizes.forEach((size, i) => {
    let key: string;
    let shown: string;
    if (isPlain(size)) {
      key = foldText(size.label);
      shown = size.label;
    } else if (type !== null && hasAllFields(type, size)) {
      shown = sizeLabel(type, size);
      key = shown;
    } else {
      return;
    }
    if (labelsSeen.has(key)) {
      add("size_twice", "blocking", sizePath(i), `${shown} is listed twice.`);
    }
    labelsSeen.add(key);
  });

  if (type !== null) {
    // 12. no_finish
    if (!known.some((entry) => entry !== undefined && entry.finish !== null)) {
      add(
        "no_finish",
        "eye",
        "materials",
        "No material of this part has a finish Bindex draws, so it will show no picture.",
      );
    }

    // 13, 14. what Bindex makes of each name, asked with the first size of the saved part
    const first = (description.sizes as (DrawnSize | PlainSize)[])[0];
    const spec =
      first && !isPlain(first) && hasAllFields(type, first)
        ? sizeLabel(type, first)
        : "";
    const firstMaterial = description.materials[0];
    const probes = [
      ...new Set(
        [firstMaterial, ...PROBE_MATERIALS].filter(
          (m): m is string => m !== undefined,
        ),
      ),
    ];
    // Each name is drawn once; all of check 13's findings come first, then all of check 14's.
    const drawn = description.names.map((name, i) => ({
      name,
      field: i === 0 ? "title" : `names.${i}`,
      drawing: probes
        .map((material) =>
          itemDrawing({ name, spec, material, pictureChoice: null }),
        )
        .find((d) => d !== null),
    }));
    for (const { name, field, drawing } of drawn) {
      if (drawing) continue;
      const reading = readPart({
        name,
        spec,
        material: firstMaterial ?? null,
      });
      add(
        "name_draws_nothing",
        "eye",
        field,
        reading
          ? `Bindex reads "${name}" as ${KIND_WORDS[reading.kind]} but draws no picture from that name. People who call their item this in Bindex get no picture.`
          : `Bindex does not recognise "${name}", so it draws no picture from that name.`,
      );
    }
    for (const { name, field, drawing } of drawn) {
      if (!drawing || drawing.type === type) continue;
      add(
        "name_other_picture",
        "eye",
        field,
        `In Bindex, "${name}" draws a ${TYPE_NOUN[drawing.type]}, not a ${TYPE_NOUN[type]}.`,
      );
    }

    // 15. size_unusual
    sizes.forEach((size, i) => {
      if (unsound.has(i) || isPlain(size)) return;
      const thread = size.thread;
      const threadOdd =
        thread !== undefined &&
        !(FASTENER_THREADS as readonly string[]).includes(thread);
      const screw = type === "shcs" || type === "bhcs" || type === "fhcs";
      const lengthOdd =
        screw &&
        thread !== undefined &&
        size.length !== undefined &&
        !(SCREW_LENGTHS[thread] ?? []).includes(size.length);
      if (threadOdd || lengthOdd) {
        add(
          "size_unusual",
          "eye",
          sizePath(i),
          `${sizeLabel(type, size)} is not an everyday size. Check it against the standard's table.`,
        );
      }
    });
  }

  // 16. duplicate_live
  const ownLabels = new Set<string>();
  sizes.forEach((size) => {
    if (isPlain(size)) ownLabels.add(size.label);
    else if (type !== null && hasAllFields(type, size)) {
      ownLabels.add(sizeLabel(type, size));
    }
  });
  const ownNames = new Set(description.names.map(foldText));
  let duplicates = 0;
  for (const live of context.liveParts) {
    if (live.slug === context.ownSlug || duplicates >= MAX_DUPLICATES) continue;
    const sameName = ownNames.has(foldText(live.title));
    const sameKind =
      type !== null &&
      live.pictureType === type &&
      live.sizeLabels.some((label) => ownLabels.has(label));
    if (!sameName && !sameKind) continue;
    duplicates += 1;
    add(
      "duplicate_live",
      "eye",
      sameName ? "title" : "sizes",
      `Looks like "${live.title}" (already in the library). Propose a change there instead?`,
      live.slug,
    );
  }

  // 17. no_picture_yet
  if (type === null) {
    add(
      "no_picture_yet",
      "eye",
      "picture",
      'No picture yet: Bindex draws no picture for this kind of part. It is listed with "No picture yet".',
    );
  }

  return { description, findings };
}
