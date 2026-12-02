import { GRADE } from "@/lib/part-kind/words";
import {
  type PartInput,
  type PictureDrawing,
  type PictureType,
  partDrawing,
} from "@/lib/part-picture";
import { formatSpec, specAsStored } from "@/lib/spec";

/**
 * The suggestion (design-spec amendment 48): when Bindex draws nothing for a
 * typed spec, a small repair of the text may make it draw. The only place the
 * form proposes a change to typed text, and only ever as a button the owner
 * taps. Pure; shared by the server and the browser.
 *
 * It asks `partDrawing` about a text, not about an item (it is the one
 * caller outside the engine and `choice.ts` that the contract allows).
 *
 * The limits: never a change to a digit (but one 0 before a leading point), to
 * the thread, or to the order of the sizes. A comma between digits is a
 * decimal comma. A number with one point is one number. A strength grade
 * never becomes a screw's length. One reading gives one button, two give two,
 * three or more give none.
 */

export type SpecRepair =
  | "sign-for-separators"
  | "sign-for-separator"
  | "point-for-comma"
  | "drop-sign"
  | "drop-unit"
  | "join-thread"
  | "zero-before-point"
  | "sign-for-point"
  | "missing-sign";

export type SpecSuggestion = {
  spec: string;
  repair: SpecRepair;
  drawing: PictureDrawing;
};

/** The longest spec the service stores; a longer one is refused, and the search grows with its length. */
const MAX_SPEC = 200;
const DIGIT = /[0-9]/;
const isDigit = (c: string | undefined) => c !== undefined && DIGIT.test(c);
const SIGNS = new Set(["×", "x", "X", "*"]);
const SEPARATORS = [" ", "-", ";", ":", "_", "~"];
const SCREWS = new Set(["shcs", "bhcs", "fhcs", "btbhcs", "btshcs"]);
const LEADING_ZERO = /(?<![\d.])0\d/;

type Candidate = {
  text: string;
  repair: SpecRepair;
  /** Where the repair put a ×, for the strength-grade rule. */
  made?: number[];
  /** Where the repair put a 0 (the index in the text before it), for the digit rule. */
  zeroAt?: number;
};

/** How long the thread token at the start of a spec is (M2, M2.5, M2,5, BT3, BT2.5), 0 when there is none. */
function threadTokenEnd(f: string): number {
  return /^(?:[Mm]|[Bb][Tt])\d+(?:[.,]\d+)?/.exec(f)?.[0].length ?? 0;
}

/**
 * Every thread token in a spec, wherever it stands (a junk prefix such as "(M38)"
 * or "Ø M38" does not hide it): [start, end) of M2, M2.5, M2,5, BT3, BT2.5.
 */
function threadTokens(f: string): [number, number][] {
  return [
    ...f.matchAll(/(?<![A-Za-z0-9])(?:[Mm]|[Bb][Tt])\d+(?:[.,]\d+)?/g),
  ].map((m) => [m.index, m.index + m[0].length]);
}

function tierOne(f: string): Candidate[] {
  const out: Candidate[] = [];
  const singles: Candidate[] = [];
  const p = threadTokenEnd(f);
  const at: Record<string, number[]> = {};
  for (let i = Math.max(p, 1); i < f.length - 1; i++) {
    const c = f[i] as string;
    if (SEPARATORS.includes(c) && isDigit(f[i - 1]) && isDigit(f[i + 1])) {
      singles.push({
        text: `${f.slice(0, i)}×${f.slice(i + 1)}`,
        repair: "sign-for-separator",
        made: [i],
      });
      const list = at[c] ?? [];
      list.push(i);
      at[c] = list;
    }
  }
  for (const positions of Object.values(at)) {
    if (positions.length < 2) continue;
    let text = f;
    for (const i of positions)
      text = `${text.slice(0, i)}×${text.slice(i + 1)}`;
    out.push({ text, repair: "sign-for-separators", made: positions });
  }
  out.push(...singles);
  for (let i = 1; i < f.length - 1; i++) {
    if (f[i] === "," && isDigit(f[i - 1]) && isDigit(f[i + 1])) {
      out.push({
        text: `${f.slice(0, i)}.${f.slice(i + 1)}`,
        repair: "point-for-comma",
      });
    }
  }
  if (f.length > 1 && SIGNS.has(f[0] as string)) {
    out.push({ text: f.slice(1), repair: "drop-sign" });
  }
  const last = f.length - 1;
  if (
    f.length > 1 &&
    SIGNS.has(f[last] as string) &&
    (isDigit(f[last - 1]) || f[last - 1] === " ")
  ) {
    out.push({ text: f.slice(0, last).trimEnd(), repair: "drop-sign" });
  }
  for (let i = 0; i < f.length - 1; i++) {
    if (f[i] === "×" && f[i + 1] === "×") {
      out.push({ text: f.slice(0, i) + f.slice(i + 1), repair: "drop-sign" });
    }
  }
  for (const m of f.matchAll(/(?<=[0-9]) ?mm(?= ?[×xX*])/gi)) {
    out.push({
      text: f.slice(0, m.index) + f.slice(m.index + m[0].length),
      repair: "drop-unit",
    });
  }
  const joined = /^([Mm]|[Bb][Tt])[ -](?=[0-9])/.exec(f);
  if (joined) {
    out.push({
      text: (joined[1] as string) + f.slice(joined[0].length),
      repair: "join-thread",
    });
  }
  for (let i = 1; i < f.length - 1; i++) {
    if (
      f[i] === "." &&
      isDigit(f[i + 1]) &&
      (SIGNS.has(f[i - 1] as string) || f[i - 1] === " ")
    ) {
      out.push({
        text: `${f.slice(0, i)}0${f.slice(i)}`,
        repair: "zero-before-point",
        zeroAt: i,
      });
    }
  }
  return out;
}

function tierTwo(f: string): Candidate[] {
  const out: Candidate[] = [];
  const threads = threadTokens(f);
  // A sign put here would cut a thread in two.
  const insideThread = (i: number) => threads.some(([s, e]) => s < i && i < e);
  // A run of digits with two points or more cannot be one number.
  for (const m of f.matchAll(/\d+(?:\.\d+){2,}/g)) {
    const start = m.index;
    if (threads.some(([s, e]) => s <= start && start < e)) continue;
    const end = start + m[0].length;
    for (let i = start + 1; i < end; i++) {
      if (f[i] === ".") {
        out.push({
          text: `${f.slice(0, i)}×${f.slice(i + 1)}`,
          repair: "sign-for-point",
          made: [i],
        });
      }
    }
    for (let i = start + 1; i < end; i++) {
      if (isDigit(f[i - 1]) && isDigit(f[i])) {
        out.push({
          text: `${f.slice(0, i)}×${f.slice(i)}`,
          repair: "missing-sign",
          made: [i],
        });
      }
    }
  }
  // A whole number of two digits or more, after the thread, may have lost its sign.
  for (const m of f.matchAll(/(?<![\d.,])\d{2,}(?![\d.,])/g)) {
    for (let i = m.index + 1; i < m.index + m[0].length; i++) {
      if (insideThread(i)) continue;
      out.push({
        text: `${f.slice(0, i)}×${f.slice(i)}`,
        repair: "missing-sign",
        made: [i],
      });
    }
  }
  return out;
}

/** Rule 5: a grade (12.9) that a × made by the repair would turn into a screw's length. */
function gradeAsLength(c: Candidate, type: string): boolean {
  if (!SCREWS.has(type) || !c.made) return false;
  const m = /(\d+(?:\.\d+)?)\D*$/.exec(c.text);
  return (
    m !== null && GRADE.test(m[1] as string) && c.made.includes(m.index - 1)
  );
}

const digitsOf = (text: string) => text.replace(/\D/g, "");

function sameDrawing(a: PictureDrawing, b: PictureDrawing): boolean {
  return (
    a.type === b.type &&
    a.thread === b.thread &&
    a.length === b.length &&
    a.outerDiameter === b.outerDiameter &&
    a.material === b.material
  );
}

function isTool(input: PartInput): boolean {
  return input.kind === "tool";
}

function blankName(input: PartInput): boolean {
  return (input.name ?? "").trim() === "";
}

/** The suggestions of one tier: the drawings its candidates keep, each once (first candidate wins). */
function keep(
  candidates: Candidate[],
  f: string,
  input: PartInput,
): SpecSuggestion[] {
  const kept: SpecSuggestion[] = [];
  for (const c of candidates) {
    const spec = formatSpec(c.text);
    if (spec === "" || spec === f) continue;
    const expected =
      c.zeroAt === undefined
        ? digitsOf(f)
        : `${digitsOf(f.slice(0, c.zeroAt))}0${digitsOf(f.slice(c.zeroAt))}`;
    if (digitsOf(spec) !== expected) continue;
    if (LEADING_ZERO.test(spec)) continue;
    const drawing = partDrawing({ ...input, spec });
    if (!drawing) continue;
    if (gradeAsLength(c, drawing.type)) continue;
    if (kept.some((k) => sameDrawing(k.drawing, drawing))) continue;
    kept.push({ spec, repair: c.repair, drawing });
  }
  return kept;
}

/**
 * Zero, one or two corrected specs for a part Bindex draws nothing for. `[]`
 * for a tool, a blank name, a blank spec, a spec Bindex already draws, a spec
 * no repair makes draw, and a spec three or more repairs make draw.
 */
export function suggestSpecs(input: PartInput): SpecSuggestion[] {
  if (isTool(input) || blankName(input)) return [];
  const f = specAsStored(input.spec ?? "");
  if (f === "" || f.length > MAX_SPEC) return [];
  if (partDrawing({ ...input, spec: f })) return [];
  const first = keep(tierOne(f), f, input);
  if (first.length > 0) return first.length <= 2 ? first : [];
  const second = keep(tierTwo(f), f, input);
  return second.length <= 2 ? second : [];
}

// --- Why there is no picture ---------------------------------------------------

export type NoPictureReason =
  /** The name and material would draw with another spec. */
  | { reason: "spec"; type: PictureType }
  /** The same, and the spec is empty. */
  | { reason: "no-spec"; type: PictureType }
  /** A material would make it draw; `metal` is null when one is typed. */
  | {
      reason: "material";
      metal: "Steel" | "Neodymium" | null;
      type: PictureType;
    }
  | { reason: "name" };

export const PROBE_SPECS = [
  "M3",
  "M3×12",
  "M3×5×4",
  "M3×6×0.5",
  "3×16",
  "10×3",
  "3×4",
  "BT3×8",
] as const;
export const PROBE_MATERIALS = ["Steel", "Neodymium"] as const;

/**
 * What stops Bindex drawing this part, found by asking `partDrawing` with
 * probe sizes and materials (at most 24 calls). Null for a tool, a blank
 * name, or a part Bindex draws. Its `type` is the type the sheet marks as the
 * nearest.
 */
export function noPictureReason(input: PartInput): NoPictureReason | null {
  if (isTool(input) || blankName(input)) return null;
  const f = specAsStored(input.spec ?? "");
  if (partDrawing({ ...input, spec: f })) return null;
  for (const probe of PROBE_SPECS) {
    const drawing = partDrawing({ ...input, spec: probe });
    if (drawing) {
      return { reason: f === "" ? "no-spec" : "spec", type: drawing.type };
    }
  }
  const typedMaterial = (input.material ?? "").trim() !== "";
  for (const material of PROBE_MATERIALS) {
    for (const spec of [f, ...PROBE_SPECS]) {
      const drawing = partDrawing({ ...input, material, spec });
      if (drawing) {
        return {
          reason: "material",
          metal: typedMaterial ? null : material,
          type: drawing.type,
        };
      }
    }
  }
  return { reason: "name" };
}
