import { describe, expect, it } from "vitest";
import {
  archiveWouldWork,
  gridRefusal,
  listNames,
  mergeRefusal,
  removalRefusal,
  rereadsBox,
  resizeRefusal,
  sentence,
  splitSheetRefusal,
  undoRefusal,
} from "./refusals";

const cell = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  stock: true,
  history: true,
  check: false,
  ...over,
});

describe("refusal copy", () => {
  it("lists names in words", () => {
    expect(listNames(["A1"])).toBe("A1");
    expect(listNames(["A1", "B1"])).toBe("A1 and B1");
    expect(listNames(["A1", "B1", "C2"])).toBe("A1, B1 and C2");
  });

  it("names the check that is open and links to it", () => {
    const line = gridRefusal({
      message:
        "A stock check of Shelf A is open and covers Box 01. Finish or abandon it, then merge.",
      code: "conflict",
      details: { reason: "open-check", checkId: "c0c0-1234" },
    });
    expect(line.text).toBe(
      "A stock check of Shelf A is open and covers Box 01. Finish or abandon it, then merge.",
    );
    expect(line.link).toEqual({
      href: "/check/c0c0-1234",
      label: "Open the check",
    });
  });

  it("says to choose all of a merged compartment the choice cuts, or split it first", () => {
    expect(
      gridRefusal({
        message: "C3-D4 reaches outside A1-D4. Include all of it",
        details: { reason: "straddles", names: ["C3-D4"] },
      }).text,
    ).toBe(
      "C3-D4 reaches outside your choice. Choose all of it, or split it first.",
    );
    expect(
      gridRefusal({
        message: "x",
        details: { reason: "straddles", names: ["C3-D4", "E1-E2"] },
      }).text,
    ).toBe(
      "C3-D4 and E1-E2 reach outside your choice. Choose all of them, or split them first.",
    );
  });

  it("says how to add the cell with no compartment, or to add several first", () => {
    expect(
      gridRefusal({
        message: "x",
        details: { reason: "uncovered", names: ["A3"], range: "A3-B3" },
      }).text,
    ).toBe(
      "A3 has no compartment. Choose it alone and press Add compartment A3.",
    );
    expect(
      gridRefusal({
        message: "x",
        details: { reason: "uncovered", names: ["A3", "B3"], range: "A3-B4" },
      }).text,
    ).toBe(
      "A3-B4 has cells with no compartment. Add them first, or choose others.",
    );
  });

  it("words a name clash with a hidden cell in the service's own sentence", () => {
    expect(
      mergeRefusal({
        message:
          "Cannot merge A1-B2: B2, hidden in A1-C2, is called A1-B2. Rename it first.",
        details: { reason: "name-hidden" },
      }),
    ).toBe(
      "Cannot merge A1-B2: B2, hidden in A1-C2, is called A1-B2. Rename it first.",
    );
  });

  it("refuses an undo whose part changed, naming the part and the compartment", () => {
    expect(
      undoRefusal({
        message: "The placements do not match what B1-B2 holds",
        code: "validation_error",
        details: {
          reason: "placements",
          itemName: "Heat-set insert M3×5×4",
          compartment: "B1-B2",
        },
      }).text,
    ).toBe(
      "Cannot undo: Heat-set insert M3×5×4 changed in B1-B2 since the merge. Split B1-B2 to choose where each part goes.",
    );
  });

  it("tells a split sheet that its compartment changed meanwhile", () => {
    expect(
      splitSheetRefusal({
        message: "x",
        details: { reason: "placements", compartment: "B1-B2" },
      }).text,
    ).toBe("B1-B2 changed while the sheet was open. Close it and try again.");
  });

  it("ends any other refusal with a full stop", () => {
    expect(
      mergeRefusal({ message: "Choose at least two cells to merge" }),
    ).toBe("Choose at least two cells to merge.");
    expect(sentence("Done.")).toBe("Done.");
  });

  it("explains a refused shrink by the cells in the way", () => {
    expect(
      resizeRefusal({
        message: "Cannot shrink",
        details: { compartments: [cell("D4")] },
      }),
    ).toBe(
      "D4 has been used, so it cannot be removed. Keep the grid big enough to hold it.",
    );
  });

  it("shows a refused archive or delete in the service's own words", () => {
    expect(
      removalRefusal({
        message:
          'Cannot delete "Shelf": it has a stock check. Archive it instead',
        code: "conflict",
      }),
    ).toBe('Cannot delete "Shelf": it has a stock check. Archive it instead.');
    // Never turned into a claim the service did not make.
    expect(
      removalRefusal({
        message: "Office / Shelf is a stock check",
        code: "conflict",
      }),
    ).not.toMatch(/history|still holds/);
  });

  it("offers Archive instead only when the service says archiving would work", () => {
    expect(archiveWouldWork({ message: "x", details: { archive: true } })).toBe(
      true,
    );
    expect(
      archiveWouldWork({ message: "x", details: { archive: false } }),
    ).toBe(false);
    expect(archiveWouldWork({ message: "x" })).toBe(false);
  });
});

describe("rereadsBox", () => {
  it("is true for a refusal that names compartments as they are now", () => {
    expect(
      rereadsBox({
        message: "Cannot undo",
        details: { reason: "placements", compartment: "B1-B2" },
      }),
    ).toBe(true);
    expect(
      rereadsBox({
        message: "C4 and D4 have both held stock",
        details: { compartments: [cell("C4"), cell("D4")] },
      }),
    ).toBe(true);
  });

  it("is false for every other refusal", () => {
    expect(
      rereadsBox({
        message: "changed",
        details: { reason: "resize-changed" },
      }),
    ).toBe(false);
    expect(
      rereadsBox({
        message: "reaches outside",
        details: { reason: "straddles", names: ["C3-D4"] },
      }),
    ).toBe(false);
    expect(
      rereadsBox({
        message: "no compartment",
        details: { reason: "uncovered", names: ["C3"] },
      }),
    ).toBe(false);
    expect(
      rereadsBox({
        message: "open",
        details: { reason: "open-check", checkId: "c0c0-1234" },
      }),
    ).toBe(false);
    expect(
      rereadsBox({ message: "Rows must be at least 1", code: "validation" }),
    ).toBe(false);
    expect(
      rereadsBox({ message: "empty list", details: { compartments: [] } }),
    ).toBe(false);
  });
});
