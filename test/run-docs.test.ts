import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("adding a run: what the documents say is what the code does", () => {
  it("has its amendment, its screens, the box page's action and the architecture notes", () => {
    expect(read("design/design-spec.md")).toMatch(/^\d+\. \*\*Adding a run\./m);
    const screens = read("design/screens.md");
    expect(screens).toContain("### M12");
    expect(screens).toContain("### M13");
    const m5 = screens.slice(
      screens.indexOf("### M5 "),
      screens.indexOf("### M6 "),
    );
    expect(m5).toContain("Add a run");
    const architecture = read("docs/architecture.md");
    expect(architecture).toContain("/inventory/run");
    expect(architecture).toContain("loadRunGrid");
    expect(existsSync(join(root, "src/components/run/run-builder.tsx"))).toBe(
      true,
    );
  });

  it("says in the README that each size is its own item and that nothing prints or is added twice", () => {
    const readme = read("README.md");
    expect(readme).toContain(
      "Adds a run of sizes in one go: tick the sizes, then tap the compartments in order.",
    );
    const section = readme.slice(
      readme.indexOf("\n## Categories and tables of sizes\n"),
      readme.indexOf("\n## Using it on an iPhone\n"),
    );
    expect(section).toContain("### Adding a run");
    expect(section).toContain("Each size becomes its own item");
    expect(section).toContain("Pressing Add twice adds nothing twice");
    expect(section).toContain("Labels print from each item's page");
  });

  it("holds the sentences the run's screens show, word for word", async () => {
    const spec = read("design/design-spec.md");
    const { FIELD_NOTE, NO_ANSWER, REFUSED_NOTE, RETRIED_NOTE } = await import(
      "@/components/run/run-model"
    );
    for (const words of [
      NO_ANSWER,
      REFUSED_NOTE,
      FIELD_NOTE,
      RETRIED_NOTE,
      "This name is longer than 200 characters. Shorten it.",
      "What are you adding?",
      "Tick the sizes to add. A number shows one already in Bindex, with its count.",
      "Tick at least one size.",
      "Fill the empty ones in order",
      "Tap the compartments in order.",
      "Labels are not printed here. Open an item afterwards to print its label.",
      "Labels are not printed here. Open an item to print its label.",
      "Your first press got through. Nothing was added twice.",
      "These were already there, so they were not added again.",
      "A run of sizes",
      "Add a run",
    ]) {
      expect(spec, words).toContain(words);
    }
  });

  it("no longer says the run does not exist: the pages are there", () => {
    for (const page of ["page.tsx", "done/page.tsx"]) {
      expect(existsSync(join(root, "src/app/(app)/inventory/run", page))).toBe(
        true,
      );
    }
  });
});
