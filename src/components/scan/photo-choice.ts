import { extractCode } from "@/lib/codes";
import type { CodeName } from "./types";

/** How many different codes the sheet lists; a photo with more asks for a closer one. */
export const MAX_PHOTO_CHOICES = 8;

export type PhotoOption = {
  /** Identity: the short code of a label, else the text. */
  key: string;
  /** The text to look up. */
  value: string;
  /** The short code when it is a Bindex label. */
  label: string | null;
};

export type PhotoChoice =
  | { kind: "none" }
  /** One code (a label before any other kind): it is taken as it is. */
  | { kind: "one"; value: string }
  /** Several different codes: not guessed; the person chooses. */
  | { kind: "several"; options: PhotoOption[]; more: number };

/**
 * What a photo's codes mean. One Bindex label is taken. Several different ones
 * are listed for the person to choose, never guessed: the photo already holds
 * what they want, so listing it costs one tap, whereas "take a closer photo"
 * costs a retake that may not help (the labels are small however near they are
 * held). The same code twice (two stickers of one label) counts once. A
 * product barcode is considered only when the photo holds no label.
 */
export function choosePhotoCode(values: readonly string[]): PhotoChoice {
  const byKey = new Map<string, PhotoOption>();
  for (const value of values) {
    const text = value.trim();
    if (!text) continue;
    const label = extractCode(text);
    const key = label ?? text;
    if (!byKey.has(key)) byKey.set(key, { key, value: text, label });
  }
  const all = [...byKey.values()];
  const labels = all.filter((option) => option.label !== null);
  const pool = labels.length > 0 ? labels : all;
  const [first] = pool;
  if (!first) return { kind: "none" };
  if (pool.length === 1) return { kind: "one", value: first.value };
  return {
    kind: "several",
    options: pool.slice(0, MAX_PHOTO_CHOICES),
    more: Math.max(0, pool.length - MAX_PHOTO_CHOICES),
  };
}

/** What the sheet knows about the names of the codes it lists. */
export type NamesState = {
  /** What the lookup called each code, by the text; empty until it answers. */
  names: Record<string, CodeName>;
  /** The lookup has answered or failed: a code without a name is no longer "still loading". */
  named: boolean;
  /** The lookup itself failed (no answer, or an error): nothing is known about any code. */
  failed: boolean;
};

/**
 * What a row says about its code. "Not in this inventory" only when the lookup
 * answered and nothing carries the code; a lookup that failed says the name is
 * not available, and a barcode several parts carry says how many.
 */
export function nameLine(option: PhotoOption, state: NamesState): string {
  if (!state.named) return "Looking it up";
  if (state.failed) return "Name not available";
  const entry = state.names[option.value];
  if (!entry) return "Name not available";
  if (entry.name) return entry.name;
  if (entry.matches > 1) return `${entry.matches} parts match`;
  return "Not in this inventory";
}
