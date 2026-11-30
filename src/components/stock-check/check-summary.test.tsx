import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CheckSummary } from "./check-summary";
import type { CheckView } from "./types";

const committed = (adjusted: number): CheckView => ({
  id: "chk",
  status: "committed",
  scopePath: "Office / Box 01",
  scopeName: "Box 01",
  scopeLocationId: "box",
  startedAt: "2026-11-27T15:00:00.000Z",
  committedAt: "2026-11-27T15:10:00.000Z",
  lines: [],
  boxes: [],
  boxOfCell: {},
  result: { adjusted, totalAdded: 0, totalRemoved: adjusted * 2 },
  changes: [],
});

const NOW = new Date("2026-11-27T16:00:00");

describe("CheckSummary", () => {
  it("counts the lines a check changed, not items: one part in two compartments is two lines", () => {
    const two = renderToStaticMarkup(
      <CheckSummary view={committed(2)} now={NOW} />,
    );
    expect(two).toContain("2 lines changed: −4 in total.");
    expect(two).not.toContain("items changed");
    const one = renderToStaticMarkup(
      <CheckSummary view={committed(1)} now={NOW} />,
    );
    expect(one).toContain("1 line changed: −2 in total.");
  });
});
