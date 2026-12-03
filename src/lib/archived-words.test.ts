import { describe, expect, it } from "vitest";
import { archivedWords } from "./archived-words";

describe("archivedWords", () => {
  it("says why nothing can be added, word for word", () => {
    expect(archivedWords("Spare box", "add")).toBe(
      "Spare box is archived, so nothing can be added here. Unarchive it first.",
    );
  });

  it("says why the stock cannot be checked, word for word", () => {
    expect(archivedWords("Spare box", "count")).toBe(
      "Spare box is archived, so its stock cannot be checked. Unarchive it first.",
    );
  });

  it("uses the name as written", () => {
    expect(archivedWords("Drawer 1 / old", "count")).toContain(
      "Drawer 1 / old",
    );
  });
});
