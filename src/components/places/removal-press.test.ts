import { describe, expect, it } from "vitest";
import { openingFor } from "./removal-press";

/**
 * What a press opens is decided from the removal state the server gave at the
 * press. The four states of a place that is not archived, and the one of an
 * archived place (Archive is not shown there, Delete is).
 */
describe("openingFor", () => {
  const both = { canArchive: true, canDelete: true };
  const archiveOnly = { canArchive: true, canDelete: false };
  const deleteOnly = { canArchive: false, canDelete: true };
  const neither = { canArchive: false, canDelete: false };

  it("Archive archives straight away when it can happen", () => {
    expect(openingFor("archive", both)).toEqual({ kind: "archive-now" });
    expect(openingFor("archive", archiveOnly)).toEqual({
      kind: "archive-now",
    });
  });

  it("Archive opens its warning when it cannot happen", () => {
    expect(openingFor("archive", deleteOnly)).toEqual({
      kind: "warning",
      which: "archive",
    });
    expect(openingFor("archive", neither)).toEqual({
      kind: "warning",
      which: "archive",
    });
  });

  it("Delete opens the confirmation when it can happen", () => {
    expect(openingFor("delete", both)).toEqual({ kind: "confirm-delete" });
    expect(openingFor("delete", deleteOnly)).toEqual({
      kind: "confirm-delete",
    });
  });

  it("Delete opens its warning when it cannot happen", () => {
    expect(openingFor("delete", archiveOnly)).toEqual({
      kind: "warning",
      which: "delete",
    });
    expect(openingFor("delete", neither)).toEqual({
      kind: "warning",
      which: "delete",
    });
  });

  it("follows the state it is given, not an earlier one", () => {
    // A bin the page loaded as deletable, whose label was printed since.
    expect(openingFor("delete", both).kind).toBe("confirm-delete");
    expect(openingFor("delete", archiveOnly).kind).toBe("warning");
  });
});
