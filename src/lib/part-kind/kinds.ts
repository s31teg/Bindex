/**
 * The kinds of part Bindex reads, and the words and numbers each one is
 * described with. Pure and browser-safe. `read.ts` gives a part its kind and
 * attributes; `@/lib/category` and `@/lib/variant-table` use them.
 */

export const KIND_IDS = [
  "machine-screw",
  "nut",
  "washer",
  "insert",
  "lever-connector",
  "ferrule",
  "crimp-terminal",
  "self-tapping-screw",
  "dowel-pin",
  "magnet",
  "spring-plunger",
] as const;
export type KindId = (typeof KIND_IDS)[number];

/** The built-in category of each kind. categoryKey(KIND_LABELS[k]) === k (a test holds it). */
export const KIND_LABELS: Readonly<Record<KindId, string>> = {
  "machine-screw": "Machine screws",
  nut: "Nuts",
  washer: "Washers",
  insert: "Inserts",
  "lever-connector": "Lever connectors",
  ferrule: "Ferrules",
  "crimp-terminal": "Crimp terminals",
  "self-tapping-screw": "Self-tapping screws",
  "dowel-pin": "Dowel pins",
  magnet: "Magnets",
  "spring-plunger": "Spring plungers",
};

export type Head = "bhcs" | "shcs" | "fhcs";
export type NutStyle =
  | "hex"
  | "nyloc"
  | "square"
  | "flange"
  | "thin"
  | "wing"
  | "dome";
export type WasherStyle = "flat" | "spring" | "large" | "serrated";
export type LeverLine = "221-4" | "221-6" | "222" | "221";
export type CrimpType = "ring" | "fork" | "butt" | "female" | "male";
export type CrimpColour = "red" | "blue" | "yellow";
/** The head of a self-tapping screw: "bhcs" also when the name states no head; "other" is a head that is not drawn (pan, countersunk, hex ...) or another screw (sheet metal, wood). */
export type TappingHead = "bhcs" | "shcs" | "other";
export const FERRULE_COLOURS = [
  "white",
  "grey",
  "red",
  "black",
  "blue",
  "yellow",
  "orange",
  "green",
  "brown",
  "ivory",
  "turquoise",
  "purple",
  "beige",
  "olive",
  "light blue",
] as const;
export type FerruleColour = (typeof FERRULE_COLOURS)[number];
/** Cross-sections sold, mm² (research-parts 4.2, two sources). */
export const FERRULE_MM2 = [
  0.14, 0.25, 0.34, 0.5, 0.75, 1, 1.5, 2.5, 4, 6, 10, 16, 25, 35, 50,
] as const;
/** Finish of a fastener: "plain", "black", "brass", "nylon", or another material as written, lower case. */
export type Finish = string;

/**
 * The part numbers of the lever connectors Bindex knows, by line and number of
 * conductors. Only these nine are confirmed by two sources (research-parts
 * 3.1 to 3.3).
 */
export const LEVER_NUMBERS: Readonly<
  Record<"221-4" | "221-6" | "222", Readonly<Record<number, string>>>
> = {
  "221-4": { 2: "221-412", 3: "221-413", 5: "221-415" },
  "221-6": { 2: "221-612", 3: "221-613", 5: "221-615" },
  "222": { 2: "222-412", 3: "222-413", 5: "222-415" },
};
