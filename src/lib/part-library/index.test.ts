import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as library from "./index";

describe("the folder's interface", () => {
  it("exports exactly the names the library site uses, and nothing else", () => {
    expect(Object.keys(library).sort()).toEqual(
      [
        "CATEGORY_LABELS",
        "CLAIM_FORMAT",
        "DENIED_NAMES",
        "MATERIALS",
        "PART_FORMAT",
        "checkClaimShape",
        "checkPart",
        "checkSummary",
        "claimSchema",
        "hasHiddenCharacter",
        "inNameClass",
        "inSourcesClass",
        "isBlocking",
        "materialByName",
        "normaliseDescription",
        "normaliseSummary",
        "partDescriptionJsonSchema",
        "partDescriptionSchema",
        "sheetValuesOf",
        "sizeFieldsOf",
        "sizeGrammar",
        "sizeLabel",
        "sizeStepProblem",
        "starterParts",
      ].sort(),
    );
  });

  it("has the kinds of value the format lists", () => {
    expect(library.PART_FORMAT).toBe(1);
    expect(library.CLAIM_FORMAT).toBe(1);
    expect(library.CATEGORY_LABELS).toHaveLength(10);
    expect(library.MATERIALS).toHaveLength(8);
    expect(library.DENIED_NAMES).toHaveLength(21);
    const functions = {
      checkClaimShape: library.checkClaimShape,
      checkPart: library.checkPart,
      checkSummary: library.checkSummary,
      hasHiddenCharacter: library.hasHiddenCharacter,
      inNameClass: library.inNameClass,
      inSourcesClass: library.inSourcesClass,
      isBlocking: library.isBlocking,
      materialByName: library.materialByName,
      normaliseDescription: library.normaliseDescription,
      normaliseSummary: library.normaliseSummary,
      partDescriptionJsonSchema: library.partDescriptionJsonSchema,
      sheetValuesOf: library.sheetValuesOf,
      sizeFieldsOf: library.sizeFieldsOf,
      sizeGrammar: library.sizeGrammar,
      sizeLabel: library.sizeLabel,
      sizeStepProblem: library.sizeStepProblem,
      starterParts: library.starterParts,
    };
    for (const [name, value] of Object.entries(functions)) {
      expect(typeof value, name).toBe("function");
    }
    expect(typeof library.partDescriptionSchema.safeParse).toBe("function");
    expect(typeof library.claimSchema.safeParse).toBe("function");
  });

  it("works from the index alone: a part goes in and comes back checked", () => {
    const result = library.checkPart({
      format: 1,
      title: "Hex nut",
      names: ["Hex nut"],
      picture: { type: "nut" },
      sizes: [{ thread: "M3" }],
      materials: ["Stainless A2"],
    });
    expect(result.findings).toEqual([]);
    expect(library.sizeLabel("nut", { thread: "M3" })).toBe("M3");
  });

  it("names no address of the site: a finding names a part by its slug", () => {
    const folder = fileURLToPath(new URL(".", import.meta.url));
    for (const file of readdirSync(folder)) {
      if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
      const text = readFileSync(join(folder, file), "utf8");
      expect(text.includes("/parts/"), file).toBe(false);
      expect(/\bhref\b/.test(text), file).toBe(false);
    }
  });
});
