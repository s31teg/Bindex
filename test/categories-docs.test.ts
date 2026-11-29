import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

/** The sentence every screen and document uses for where a category comes from. */
const SENTENCE =
  "An item's category is the one typed in its Category field. When the field is empty, Bindex reads one from the item's name and size each time it shows the item, and saves nothing. So renaming an item re-reads it, typing a category replaces the reading, and clearing the field brings the reading back.";

describe("categories and tables of variants: what the documents say is what the code does", () => {
  it("is on the design side, in screens.md, the README and the architecture page", () => {
    const spec = read("design/design-spec.md");
    expect(spec).toMatch(/^\d+\. \*\*Categories and tables of variants\./m);
    const screens = read("design/screens.md");
    expect(screens).toContain("### M11");
    expect(screens).toContain("### D5");
    expect(screens).toContain("## Categories");
    const readme = read("README.md");
    const heading = readme.indexOf("\n## Categories and tables of sizes\n");
    expect(heading).toBeGreaterThan(-1);
    expect(readme.indexOf("\n## Labels and the printer\n")).toBeLessThan(
      heading,
    );
    expect(heading).toBeLessThan(
      readme.indexOf("\n## Using it on an iPhone\n"),
    );
    expect(read("docs/architecture.md")).toContain("### Categories");
    expect(existsSync(join(root, "src/lib/part-kind/read.ts"))).toBe(true);
  });

  it("says in one sentence where a category comes from, in the design spec, the screens, the README and the architecture page", () => {
    for (const page of [
      "design/design-spec.md",
      "design/screens.md",
      "README.md",
      "docs/architecture.md",
    ]) {
      expect(read(page), page).toContain(SENTENCE);
    }
  });

  it("lists the eleven built-in categories by the labels the code gives them", async () => {
    const { KIND_IDS, KIND_LABELS } = await import("@/lib/part-kind/kinds");
    expect(KIND_IDS).toHaveLength(11);
    const readme = read("README.md");
    const section = readme.slice(
      readme.indexOf("\n## Categories and tables of sizes\n"),
      readme.indexOf("\n## Using it on an iPhone\n"),
    );
    for (const id of KIND_IDS) {
      expect(section, id).toContain(`- ${KIND_LABELS[id]}\n`);
    }
    expect(section).toContain("Bindex reads eleven categories:");
    // The four newer ones are bullets, in the order of the code.
    for (const label of [
      "Self-tapping screws",
      "Dowel pins",
      "Magnets",
      "Spring plungers",
    ]) {
      expect(section).toContain(`- ${label}\n`);
    }
    // "Add a run" offers only the first seven.
    expect(section).toContain(
      "it does not offer self-tapping screws, dowel pins, magnets or spring plungers",
    );
    // Plain bullets: no backticked ids and no table.
    expect(section).not.toMatch(
      /`(machine-screw|lever-connector|crimp-terminal)`/,
    );
    expect(section).not.toContain("|---");
  });

  it("holds the facts the README states: search finds typed words only, nothing is stored, a dash and a dot", () => {
    const readme = read("README.md");
    expect(readme).toContain(
      "Groups parts by category, read from their names and sizes, and shows each kind as a table of sizes.",
    );
    expect(readme).toContain("Search finds only what is typed");
    expect(readme).toContain("Nothing is stored.");
    expect(readme).toContain(
      'A dash "–" in a table means no item in that table is that variant.',
    );
    // A dot under a search or the Low or Out tab is "none among these results",
    // never "you have it": the view cannot tell (verifier findings R-R3, S-S1, G-F1).
    expect(readme).toContain(
      "every empty cell is a dot and it means none among these results",
    );
    expect(readme).not.toContain(
      "means you have it but it is not in this view",
    );
    const spec = read("design/design-spec.md");
    expect(spec).toContain(
      "every empty crossing is a dot, whether or not the variant exists anywhere",
    );
    expect(spec).not.toContain(
      'a dot "·" when something does but it is not in this view',
    );
  });

  it("gives the words the screen shows, in the amendment and in screens.md", async () => {
    const spec = read("design/design-spec.md");
    const screens = read("design/screens.md");
    const { countLine } = await import("@/lib/category-chips");
    const { narrowingLine } = await import("@/app/(app)/inventory/view");
    const { parseInventoryQuery } = await import("@/app/(app)/inventory/query");
    // The count lines and the narrowing lines are the code's own.
    const sources = { typed: 0, read: 19 };
    expect(spec).toContain(
      countLine("Machine screws", "machine-screw", sources, 19),
    );
    expect(spec).toContain(
      countLine("X", "_none", sources, 40).replace("40", "N").replace("X", "X"),
    );
    expect(screens).toContain(
      countLine("Machine screws", "machine-screw", { typed: 0, read: 2 }, 2),
    );
    expect(spec).toContain(
      narrowingLine(parseInventoryQuery({ q: "m3 12" })) as string,
    );
    expect(spec).toContain(
      narrowingLine(parseInventoryQuery({ filter: "low" })) as string,
    );
    expect(spec).toContain(
      narrowingLine(parseInventoryQuery({ filter: "out" })) as string,
    );
    for (const words of [
      "read from its name and size",
      "Show the whole category",
      "Also in <category>",
      "Swipe sideways for more columns.",
      "– means none in this table.",
      "· means none among these results.",
      "· means you have it, under another category.",
      "too many to show as tables",
      "Not in a table: Bindex could not read their size or type, or there is only one of their kind.",
    ]) {
      expect(spec, words).toContain(words);
    }
  });

  it("states the amendment's changes to 7.4, 7.27 and 29(c), and the new rows of section 8", () => {
    const spec = read("design/design-spec.md");
    expect(spec).toContain("`q`, `filter`, `category`, `pages` and `item`");
    expect(spec).toContain("Inventory by category (M11)");
    expect(spec).toContain("Inventory by category (D5)");
    const row = spec.slice(
      spec.indexOf("### 7.4 Filter chips"),
      spec.indexOf("### 7.5 "),
    );
    expect(row).toContain("Category row");
    const table = spec.slice(
      spec.indexOf("### 7.27 "),
      spec.indexOf("### 7.28 "),
    );
    expect(table).toContain("amendment 31");
  });
});
