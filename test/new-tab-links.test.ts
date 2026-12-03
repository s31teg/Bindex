import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * A link that opens a new tab says so to a screen reader: " (opens in a new
 * tab)", from `NEW_TAB_WORDS` in src/components/ui/pressable.tsx. `Button`,
 * `IconButton` and `Pressable` add the words themselves; a link drawn by hand
 * adds them itself, so its file names `NEW_TAB_WORDS`. This test finds every
 * `target="_blank"` in src (outside the development gallery, which is not part
 * of the product) and fails for one that does neither, so a new such link
 * cannot be added without the words.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(ROOT, "src");
const THROUGH_PRESSABLE = new Set(["Button", "IconButton", "Pressable"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return entry.name === "dev" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [path]
      : [];
  });
}

/** The tag a `target="_blank"` at `index` is an attribute of: the nearest `<` before it, and the name after it. */
export function tagAround(text: string, index: number): string {
  const open = text.lastIndexOf("<", index);
  return /^<([A-Za-z][A-Za-z0-9.]*)/.exec(text.slice(open))?.[1] ?? "";
}

/** The `target="_blank"` links of one file that carry no words: those drawn by hand in a file that never names the words. */
export function silentNewTabLinks(text: string): string[] {
  if (text.includes("NEW_TAB_WORDS")) return [];
  const found: string[] = [];
  for (const match of text.matchAll(/target=(?:"_blank"|\{"_blank"\})/g)) {
    const tag = tagAround(text, match.index ?? 0);
    if (!THROUGH_PRESSABLE.has(tag)) found.push(tag || "(unknown)");
  }
  return found;
}

describe("links that open a new tab", () => {
  it("the check sees a hand-made link without the words, and lets the three components and a file with the words through", () => {
    expect(
      silentNewTabLinks(
        '<a href={url} target="_blank" rel="noopener noreferrer">Open</a>',
      ),
    ).toEqual(["a"]);
    expect(
      silentNewTabLinks('<Link href={url} target={"_blank"}>Open</Link>'),
    ).toEqual(["Link"]);
    expect(
      silentNewTabLinks('<Button href={url} target="_blank">Open</Button>'),
    ).toEqual([]);
    expect(
      silentNewTabLinks(
        '<a href={u} target="_blank">Open<span>{NEW_TAB_WORDS}</span></a>',
      ),
    ).toEqual([]);
  });

  it("every target=_blank in src goes through Button, IconButton or Pressable, or its file adds NEW_TAB_WORDS", () => {
    const files = sourceFiles(SRC);
    expect(files.length).toBeGreaterThan(100);
    const silent = files.flatMap((file) =>
      silentNewTabLinks(readFileSync(file, "utf8")).map(
        (tag) => `${relative(ROOT, file)}: <${tag}>`,
      ),
    );
    expect(silent).toEqual([]);
  });

  it("finds the links the product has (a walk that matched nothing would pass for nothing)", () => {
    const withTarget = sourceFiles(SRC).filter((file) =>
      readFileSync(file, "utf8").includes('target="_blank"'),
    );
    expect(withTarget.map((file) => relative(ROOT, file)).sort()).toEqual(
      expect.arrayContaining([
        "src/app/i/[code]/page.tsx",
        "src/components/inventory/item-sections.tsx",
        "src/components/places/loose-photo-sheet.tsx",
        "src/components/intake/supplier-card.tsx",
      ]),
    );
  });
});
