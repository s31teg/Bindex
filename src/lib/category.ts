import { KIND_IDS, KIND_LABELS, type KindId } from "@/lib/part-kind/kinds";
import { readPartMemo } from "@/lib/part-kind/read";

/**
 * An item's category is the one typed in its Category field. When the field
 * is empty, Bindex reads one from the item's name and size each time it shows
 * the item, and saves nothing. So renaming an item re-reads it, typing a
 * category replaces the reading, and clearing the field brings the reading
 * back.
 */

/** The key of "No category" in an address and in the chips. */
export const NO_CATEGORY = "_none";

/**
 * What a typed category is compared by: case, spacing, hyphens and a final
 * plural "s" do not matter. "Machine screws" and "machine-screw" are one key.
 * Null when nothing is left. Used only in TypeScript, never in SQL.
 */
export function categoryKey(text: string | null | undefined): string | null {
  if (!text) return null;
  const folded = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  if (folded === "") return null;
  const cut = folded.lastIndexOf("-") + 1;
  const last = folded.slice(cut);
  const key =
    last.length > 3 && last.endsWith("s") && !last.endsWith("ss")
      ? `${folded.slice(0, cut)}${last.slice(0, -1)}`
      : folded;
  const result = key.slice(0, 200).replace(/-+$/g, "");
  return result === "" ? null : result;
}

export type ShownCategory = {
  key: string;
  label: string;
  source: "typed" | "read";
};

const isKindId = (key: string): key is KindId =>
  (KIND_IDS as readonly string[]).includes(key);

/**
 * The category an item is shown under, or null. A typed category wins (and
 * joins a built-in one when its key is a kind's). Otherwise a part gets the
 * built-in category of the kind `readPart` reads. A tool has one only when it
 * is typed.
 */
export function shownCategory(item: {
  kind: string;
  name: string;
  spec: string | null;
  material: string | null;
  category: string | null;
}): ShownCategory | null {
  const typed = item.category?.trim() ?? "";
  if (typed !== "") {
    const key = categoryKey(typed);
    if (key !== null) {
      return {
        key,
        label: isKindId(key) ? KIND_LABELS[key] : typed,
        source: "typed",
      };
    }
  }
  if (item.kind === "part") {
    const reading = readPartMemo(item);
    if (reading) {
      return {
        key: reading.kind,
        label: KIND_LABELS[reading.kind],
        source: "read",
      };
    }
  }
  return null;
}

/** The category chosen in an address: "_none" stays, anything else is folded to a key; null when empty. */
export function parseCategoryParam(
  value: string | null | undefined,
): string | null {
  if (value === null || value === undefined) return null;
  if (value === NO_CATEGORY) return NO_CATEGORY;
  return categoryKey(value.slice(0, 200));
}
