/**
 * "The same barcode" (design-spec amendment 45). One pure function, `barcodeKey`,
 * decides whether two readings are one barcode: a retail number with a correct
 * check digit (GTIN, 8, 12, 13 or 14 digits, also inside a GS1 code or a GS1
 * Digital Link) is padded to 14 digits; any other code is upper-cased with its
 * whitespace removed. The key is computed here, in TypeScript only, never in SQL.
 *
 * Shared by server and client: no Node built-ins.
 */

import { extractCode } from "./codes";

export const BARCODE_KEY_MIN = 4;
export const BARCODE_KEY_MAX = 64;
export const BARCODE_TEXT_MAX = 200;
export const ITEM_BARCODES_MAX = 20;

export type BarcodeRefusal =
  | "empty"
  | "short"
  | "long"
  | "label"
  | "web"
  | "words"
  | "characters";

export type BarcodeKey =
  | {
      ok: true;
      key: string;
      gtin: boolean;
      /** What is stored and shown: the reading, cleaned (see `barcodeKey`). */
      text: string;
    }
  | { ok: false; reason: BarcodeRefusal };

const GTIN_LENGTHS = new Set([8, 12, 13, 14]);

/** 8, 12, 13 or 14 digits with a correct GS1 check digit. */
export function isGtin(digits: string): boolean {
  if (!/^[0-9]+$/.test(digits) || !GTIN_LENGTHS.has(digits.length)) {
    return false;
  }
  let sum = 0;
  // Weights 3, 1, 3, 1 ... from the digit next to the check digit.
  for (let i = digits.length - 2, weight = 3; i >= 0; i--) {
    sum += Number(digits[i]) * weight;
    weight = weight === 3 ? 1 : 3;
  }
  return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
}

/** The text of a retail number found inside a bigger code, as a finished answer. */
function retail(digits: string): BarcodeKey {
  return { ok: true, key: digits.padStart(14, "0"), gtin: true, text: digits };
}

/** The GTIN of a GS1 Digital Link: a path step `01` followed by a step that is a retail number. */
function digitalLinkGtin(address: string): string | null {
  const afterScheme = address.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
  const path = afterScheme.split(/[?#]/, 1)[0] ?? "";
  const steps = path.split("/");
  // steps[0] is the host.
  for (let i = 1; i < steps.length - 1; i++) {
    const next = steps[i + 1] ?? "";
    if (steps[i] === "01" && isGtin(next)) return next;
  }
  return null;
}

const SYMBOLOGY_IDENTIFIER = /^\][A-Za-z][0-9]/;
const WEB_ADDRESS = /^(?:[a-z][a-z0-9+.-]*:\/\/|www\.)/i;

/**
 * The key of a barcode reading, or why it is refused. The first step that
 * decides wins:
 *
 * 1. NFKC, trim, a leading symbology identifier (`]C1`) removed.
 * 2. A Bindex code (a label link, or six characters `extractCode` reads as a
 *    code) is refused: a scan must never take a barcode for a label.
 * 3. A web address: a GS1 Digital Link gives its GTIN; any other is refused.
 * 4. A GS1 element string: the GTIN after `(01)` or after a leading `01`;
 *    every other element (batch, date, serial) is ignored.
 * 5. Compact: whitespace removed; words, characters outside printable ASCII
 *    and lengths outside 4 to 64 are refused.
 * 6. Digits that are a retail number: padded to 14.
 * 7. Anything else: upper-cased.
 *
 * `text` is the reading as kept: the digits alone for a code of digits, the 14
 * digits found in a GS1 code or Digital Link, else the cleaned code. Reading
 * `text` again gives the same key.
 */
export function barcodeKey(input: string): BarcodeKey {
  const text = input
    .normalize("NFKC")
    .trim()
    .replace(SYMBOLOGY_IDENTIFIER, "")
    .trim();
  if (text === "") return { ok: false, reason: "empty" };
  if (text.length > BARCODE_TEXT_MAX) return { ok: false, reason: "long" };

  if (extractCode(text) !== null) return { ok: false, reason: "label" };

  if (WEB_ADDRESS.test(text)) {
    const gtin = digitalLinkGtin(text);
    return gtin === null ? { ok: false, reason: "web" } : retail(gtin);
  }

  const element = /^\(01\)([0-9]{14})/.exec(text);
  if (element?.[1] && isGtin(element[1])) return retail(element[1]);
  if (text.length >= 16 && text.startsWith("01")) {
    const digits = text.slice(2, 16);
    if (isGtin(digits)) return retail(digits);
  }

  const compact = text.replace(/\s/g, "");
  const hadSpace = compact !== text;
  if ((hadSpace && !/^[0-9]*$/.test(compact)) || !/[0-9]/.test(compact)) {
    return { ok: false, reason: "words" };
  }
  if (/[^!-~]/.test(compact)) {
    return { ok: false, reason: "characters" };
  }
  if (compact.length < BARCODE_KEY_MIN) return { ok: false, reason: "short" };
  if (compact.length > BARCODE_KEY_MAX) return { ok: false, reason: "long" };

  if (isGtin(compact)) return retail(compact);
  // JavaScript's upper-casing, after NFKC: never SQL upper().
  return { ok: true, key: compact.toUpperCase(), gtin: false, text: compact };
}

const REFUSAL_TEXT: Record<BarcodeRefusal, string> = {
  empty: "Type or scan the barcode.",
  short: "A barcode has at least 4 characters.",
  long: "Bindex keeps barcodes of up to 64 characters.",
  label:
    "That reads as a Bindex code, so a scan would take it for a label. Bindex cannot remember it as a barcode.",
  web: "That is a web address, not a barcode.",
  words:
    "That reads as words, not a barcode. Type the digits under the bars, or scan them.",
  characters: "That has characters no barcode uses.",
};

/** The sentence every screen and the API show for a refused barcode. */
export function barcodeRefusalText(reason: BarcodeRefusal): string {
  return REFUSAL_TEXT[reason];
}

export type BarcodeChoice = {
  text: string;
  key: string;
  gtin: boolean;
  ticked: boolean;
};

/**
 * The decoded codes of a photo that may be remembered, one per key in the
 * order found. A retail number is ticked by default; any other code (a Code
 * 128 is often a batch or a shop's number that changes with each delivery) is
 * not. A web address and a Bindex label are left out by `barcodeKey` itself.
 */
export function photoBarcodeChoices(
  decoded: readonly { format: string; text: string }[],
): BarcodeChoice[] {
  const seen = new Set<string>();
  const choices: BarcodeChoice[] = [];
  for (const code of decoded) {
    const result = barcodeKey(code.text);
    if (!result.ok || seen.has(result.key)) continue;
    seen.add(result.key);
    choices.push({
      text: result.text,
      key: result.key,
      gtin: result.gtin,
      ticked: result.gtin,
    });
  }
  return choices;
}

export type BarcodeTick = BarcodeChoice & { carried: boolean };

/**
 * The rows of the draft's tick list and what a commit remembers: the carried
 * barcodes first, then the photos' choices, one row per key. `ticked` is the
 * owner's own tick for that key when `choices` has one (under any written form
 * of the barcode), else the default: true for a carried barcode and a retail
 * number, false for any other code. A choice for a key not offered is ignored.
 */
export function barcodeTicks(
  carried: readonly string[],
  decoded: readonly { format: string; text: string }[],
  choices: Readonly<Record<string, boolean>>,
): BarcodeTick[] {
  const own = new Map<string, boolean>();
  for (const [written, ticked] of Object.entries(choices)) {
    const result = barcodeKey(written);
    if (result.ok) own.set(result.key, ticked);
  }
  const rows: BarcodeTick[] = [];
  const seen = new Set<string>();
  for (const written of carried) {
    const result = barcodeKey(written);
    if (!result.ok || seen.has(result.key)) continue;
    seen.add(result.key);
    rows.push({
      text: result.text,
      key: result.key,
      gtin: result.gtin,
      carried: true,
      ticked: own.get(result.key) ?? true,
    });
  }
  for (const choice of photoBarcodeChoices(decoded)) {
    if (seen.has(choice.key)) continue;
    seen.add(choice.key);
    rows.push({
      ...choice,
      carried: false,
      ticked: own.get(choice.key) ?? choice.ticked,
    });
  }
  return rows;
}
