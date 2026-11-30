import { NO_CATEGORY, type ShownCategory, shownCategory } from "@/lib/category";
import { KIND_IDS, KIND_LABELS, type KindId } from "@/lib/part-kind/kinds";
import { readPartMemo } from "@/lib/part-kind/read";

/**
 * The facts every category view starts from: one per active item that matches
 * the search, light enough to hold 5,000 of them. The chips, the members, the
 * totals and the size counts are all worked out from them in TypeScript.
 */
export type CategoryFact = {
  id: string;
  code: string | null;
  kind: "part" | "tool";
  name: string;
  spec: string | null;
  material: string | null;
  category: string | null;
  quantity: number;
  minQty: number | null;
  /** 'M' plus the thread of the Size field (the size chips' own rule), or null. */
  size: string | null;
  state: "ok" | "low" | "out";
};

export type CategoryIndex = {
  shown(id: string): ShownCategory | null;
  /** The ids that are shown under this category, in facts order. `members("_none")` is every fact with none. */
  members(key: string): string[];
  /** The built-in label, else the most common typed spelling among the members (a tie goes to the capitalised one), else null. */
  label(key: string): string | null;
  sources(key: string): { typed: number; read: number };
};

const isKindId = (key: string): key is KindId =>
  (KIND_IDS as readonly string[]).includes(key);

/** The value of a key in a map, made and kept the first time it is asked for. */
function entry<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  const found = map.get(key);
  if (found !== undefined) return found;
  const made = make();
  map.set(key, made);
  return made;
}

export function categoryIndex(facts: readonly CategoryFact[]): CategoryIndex {
  const shownById = new Map<string, ShownCategory | null>();
  const membersByKey = new Map<string, string[]>();
  const sourcesByKey = new Map<string, { typed: number; read: number }>();
  const spellings = new Map<string, Map<string, number>>();
  for (const fact of facts) {
    const shown = shownCategory(fact);
    shownById.set(fact.id, shown);
    const key = shown?.key ?? NO_CATEGORY;
    entry(membersByKey, key, () => []).push(fact.id);
    if (!shown) continue;
    entry(sourcesByKey, key, () => ({ typed: 0, read: 0 }))[shown.source]++;
    if (shown.source === "typed") {
      const counts = entry(spellings, key, () => new Map<string, number>());
      counts.set(shown.label, (counts.get(shown.label) ?? 0) + 1);
    }
  }
  return {
    shown: (id) => shownById.get(id) ?? null,
    members: (key) => membersByKey.get(key) ?? [],
    label(key) {
      if (isKindId(key)) return KIND_LABELS[key];
      const counts = spellings.get(key);
      if (!counts) return null;
      // The most common spelling; on a tie the capitalised one, then the first by localeCompare.
      const capitalised = (text: string) =>
        text !== text.toLowerCase() && text[0] === text[0]?.toUpperCase();
      const best = [...counts].sort(
        (a, b) =>
          b[1] - a[1] ||
          Number(capitalised(b[0])) - Number(capitalised(a[0])) ||
          a[0].localeCompare(b[0], "en"),
      )[0];
      return best?.[0] ?? null;
    },
    sources: (key) => ({ ...(sourcesByKey.get(key) ?? { typed: 0, read: 0 }) }),
  };
}

export type Choice = {
  filter: "all" | "parts" | "tools" | "low" | "out";
  size: string | null;
};

/** The tab (all, parts, tools, low, out) and the size, applied to the facts. */
export function applyChoice(
  facts: readonly CategoryFact[],
  choice: Choice,
): CategoryFact[] {
  return facts.filter((fact) => {
    if (choice.filter === "parts" && fact.kind !== "part") return false;
    if (choice.filter === "tools" && fact.kind !== "tool") return false;
    if (choice.filter === "low" && fact.state !== "low") return false;
    if (choice.filter === "out" && fact.state !== "out") return false;
    if (choice.size !== null && fact.size !== choice.size) return false;
    return true;
  });
}

export function stateCounts(facts: readonly CategoryFact[]): {
  low: number;
  out: number;
} {
  let low = 0;
  let out = 0;
  for (const fact of facts) {
    if (fact.state === "low") low++;
    else if (fact.state === "out") out++;
  }
  return { low, out };
}

/** The thread sizes of the facts with how many items each has, smallest thread first (the size chips' order). */
export function sizeCounts(
  facts: readonly CategoryFact[],
): { size: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const fact of facts) {
    if (fact.size !== null) {
      counts.set(fact.size, (counts.get(fact.size) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([size, count]) => ({ size, count }))
    .sort((a, b) => Number(a.size.slice(1)) - Number(b.size.slice(1)));
}

export type CategoryChip = { key: string; label: string; count: number };

/**
 * The chips of the Category row, without "All categories": the seven built-in
 * ones in `KIND_IDS` order, then typed ones by label, then "No category". The
 * counts follow the tab and the size, not the category. A chip with 0 is left
 * out unless it is the chosen one (it then shows 0, and an unknown key is its
 * own label). The list is empty when nothing matched has a category and none
 * is chosen: the row is not shown then.
 */
export function categoryChips(
  index: CategoryIndex,
  facts: readonly CategoryFact[],
  choice: Choice & {
    chosen: string | null;
    /** The chosen typed category's own spelling, when the facts given do not hold it (a search hid all its items). */
    chosenLabel?: string | null;
  },
): CategoryChip[] {
  const counts = new Map<string, number>();
  for (const fact of applyChoice(facts, choice)) {
    const key = index.shown(fact.id)?.key ?? NO_CATEGORY;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const keys = [...counts.keys()].filter((key) => key !== NO_CATEGORY);
  if (keys.length === 0 && choice.chosen === null) return [];

  const present = new Set([...keys, NO_CATEGORY]);
  if (choice.chosen !== null) present.add(choice.chosen);
  const labelOf = (key: string): string =>
    key === NO_CATEGORY
      ? "No category"
      : (index.label(key) ??
        (key === choice.chosen ? choice.chosenLabel : null) ??
        key);
  const typed = [...present]
    .filter((key) => key !== NO_CATEGORY && !isKindId(key))
    .map((key) => ({ key, label: labelOf(key) }))
    .sort(
      (a, b) =>
        a.label.localeCompare(b.label, "en") ||
        a.key.localeCompare(b.key, "en"),
    );
  const ordered = [
    ...KIND_IDS.filter((key) => present.has(key)).map((key) => ({
      key: key as string,
      label: KIND_LABELS[key],
    })),
    ...typed,
    ...(present.has(NO_CATEGORY)
      ? [{ key: NO_CATEGORY, label: "No category" }]
      : []),
  ];
  return ordered
    .map(({ key, label }) => ({ key, label, count: counts.get(key) ?? 0 }))
    .filter((chip) => chip.count > 0 || chip.key === choice.chosen);
}

/** A label of more than 24 characters is cut to 23 and an ellipsis, in the string and not with CSS. */
export function chipText(label: string): string {
  const chars = [...label];
  return chars.length > 24 ? `${chars.slice(0, 23).join("")}…` : label;
}

/** The facts that read as this kind, whatever category is typed. */
export function factsOfKind(
  facts: readonly CategoryFact[],
  kind: KindId,
): CategoryFact[] {
  return facts.filter(
    (fact) => fact.kind === "part" && readPartMemo(fact)?.kind === kind,
  );
}

/** How many of these facts are shown under a typed category and how many under a read one. */
export function sourcesOf(
  index: CategoryIndex,
  facts: readonly CategoryFact[],
): { typed: number; read: number } {
  const sources = { typed: 0, read: 0 };
  for (const fact of facts) {
    const shown = index.shown(fact.id);
    if (shown) sources[shown.source]++;
  }
  return sources;
}

/**
 * The count line at the end of a category view: "19 items in Machine screws,
 * grouped by their names and sizes." `sources` are those of the items in the
 * view (see `sourcesOf`) and `n` is the size of the view.
 */
export function countLine(
  label: string,
  key: string,
  sources: { typed: number; read: number },
  n: number,
): string {
  if (key === NO_CATEGORY) {
    return `${n} ${n === 1 ? "item" : "items"} with no category. Bindex cannot group these by their names. Type a category on an item to group it.`;
  }
  if (n === 1) {
    return sources.typed > 0
      ? `1 item in ${label}, typed on it.`
      : `1 item in ${label}, grouped by its name and size.`;
  }
  if (sources.typed > 0 && sources.read > 0) {
    return `${n} items in ${label}: ${sources.typed} typed, ${sources.read} read from their names and sizes.`;
  }
  if (sources.typed > 0) {
    return `${n} items in ${label}, typed on each item.`;
  }
  return `${n} items in ${label}, grouped by their names and sizes.`;
}
