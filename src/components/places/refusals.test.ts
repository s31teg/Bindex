import { describe, expect, it } from "vitest";
import {
  archiveWouldWork,
  listNames,
  mergeRefusal,
  removalRefusal,
  resizeRefusal,
  sentence,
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

  it("says which cells block a merge, in one short sentence and one action", () => {
    const text = mergeRefusal({
      message:
        "Cannot merge A1-B1: A1 holds stock and has stock history, B1 holds stock and has stock history. A merge keeps at most one cell that has been used; move the stock out of the others, but note that a cell with stock history cannot be removed, because its history stays in the ledger",
      code: "conflict",
      details: { compartments: [cell("A1"), cell("B1")] },
    });
    expect(text).toBe(
      "A1 and B1 have both held stock, so they cannot be merged. Merge only one of them.",
    );
    expect(text).not.toMatch(/ledger|move the stock/i);
  });

  it("says 'all' for three cells and 'used' when no stock was ever held", () => {
    expect(
      mergeRefusal({
        message: "x",
        details: {
          compartments: [cell("A1"), cell("B1"), cell("C1")],
        },
      }),
    ).toContain("have all held stock");
    expect(
      mergeRefusal({
        message: "x",
        details: {
          compartments: [
            cell("A1", { stock: false, history: false, check: true }),
            cell("B1", { stock: false, history: false, check: true }),
          ],
        },
      }),
    ).toContain("have both been used");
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
