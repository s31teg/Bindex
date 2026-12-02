import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The session talks to the server and the router; a static render needs neither.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {} }),
}));
vi.mock("@/app/(app)/check/actions", () => ({
  clearCountAction: async () => ({ ok: true }),
  countLineAction: async () => ({ ok: true }),
  markMatchesAction: async () => ({ ok: true }),
}));
vi.mock("@/components/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/ui")>()),
  useToast: () => ({ show: () => 0, dismiss: () => {} }),
}));
vi.mock("./found-item", () => ({ FoundItemSheet: () => null }));
vi.mock("./abandon-dialog", () => ({ AbandonDialog: () => null }));

import { CheckSession } from "./check-session";
import type { CheckLineView, CheckView } from "./types";

function line(
  key: string,
  expectedQty: number,
  countedQty: number | null,
  currentQty = expectedQty,
  movedSinceCount = 0,
): CheckLineView {
  return {
    key: `B2.${key}`,
    itemId: key,
    locationId: "B2",
    itemName: `Item ${key}`,
    itemSpec: null,
    itemCode: null,
    unit: "pcs",
    place: "Box 01 / B2",
    placeName: "B2",
    expectedQty,
    countedQty,
    currentQty,
    movedSinceCount,
    commitQty:
      countedQty === null ? null : Math.max(0, countedQty + movedSinceCount),
    photoSrc: null,
    itemPictureChoice: null,
  };
}

const view = (lines: CheckLineView[]): CheckView => ({
  id: "chk",
  status: "open",
  scopePath: "Office / Box 01",
  scopeName: "Box 01",
  scopeLocationId: "box",
  startedAt: "2026-11-27T15:00:00.000Z",
  committedAt: null,
  lines,
  boxes: [],
  boxOfCell: {},
  result: { adjusted: 0, totalAdded: 0, totalRemoved: 0 },
  changes: [],
});

const render = (v: CheckView, initialKey: string) =>
  renderToStaticMarkup(<CheckSession view={v} initialKey={initialKey} />);

describe("CheckSession", () => {
  it("the card draws a chosen picture, and shows the photo thumbnail for a chosen none (amendment 48)", () => {
    const coupling: CheckLineView = {
      ...line("c", 10, null),
      itemName: "Coupling nut",
      itemSpec: "M4",
      itemPictureChoice: {
        source: "drawing",
        drawing: {
          type: "nut",
          thread: "M4",
          length: null,
          outerDiameter: null,
          material: "steel",
        },
      },
    };
    const drawn = render(view([coupling]), "B2.c");
    expect(drawn).toContain("<picture");
    expect(drawn).toContain("type=nut&amp;thread=M4");
    const hexNut: CheckLineView = {
      ...line("h", 10, null),
      itemName: "Hex nut",
      itemSpec: "M3",
    };
    expect(render(view([hexNut]), "B2.h")).toContain("<picture");
    const none = render(
      view([{ ...hexNut, itemPictureChoice: { source: "none" } }]),
      "B2.h",
    );
    expect(none).not.toContain("<picture");
  });

  it("shows the snapshot and what the stock is now when they differ, and compares the count with now", () => {
    const html = render(view([line("w", 150, null, 145)]), "B2.w");
    expect(html).toContain("Expected");
    expect(html).toContain(">150<");
    expect(html).toMatch(/now\s*<strong[^>]*>145</);
    // The stepper starts at the number in stock now, so it "matches what was expected".
    expect(html).toContain("Matches what was expected");
    expect(html).toContain('aria-label="Matches the 145 in stock now"');
  });

  it("says nothing extra when stock has not moved", () => {
    const html = render(view([line("w", 150, null)]), "B2.w");
    expect(html).not.toMatch(/now\s*<strong/);
    expect(html).not.toContain("in stock now");
  });

  it("counts the review link's differences the way the review lists them: lines Finish would change", () => {
    // Counted 125 at 129 with 2 taken out since: Finish writes 123, so it is a difference.
    const moved = render(
      view([line("a", 129, 125, 127, -2), line("b", 5, 5)]),
      "B2.b",
    );
    expect(moved).toContain("Review 1 difference");
    // Marked as matching at 132 with stock moved afterwards: Finish changes nothing.
    const matched = render(
      view([line("a", 132, 132, 129, -3), line("b", 5, 5)]),
      "B2.b",
    );
    expect(matched).toContain("Review and finish");
    expect(matched).not.toContain("Review 1 difference");
  });

  it("draws the progress squares in counting order: a skipped line stays remaining and the accent square is the current line", () => {
    const html = render(
      view([
        line("a", 5, 5),
        line("b", 5, null), // skipped
        line("c", 5, null), // current
        line("d", 5, null),
      ]),
      "B2.c",
    );
    const squares = [...html.matchAll(/data-step="(\w+)"/g)].map((m) => m[1]);
    expect(squares).toEqual(["counted", "todo", "current", "todo"]);
    expect(html).toContain("3 of 4");
  });

  it("counts lines left to count: one part in two compartments of the box is two lines", () => {
    // The same part kept in B2 and B3 of the box being checked: one item, two lines.
    const twoPlaces = (qty: number | null): CheckLineView[] => [
      { ...line("w", 40, qty), key: "B2.w", placeName: "B2" },
      {
        ...line("w", 12, null),
        key: "B3.w",
        locationId: "B3",
        placeName: "B3",
        place: "Box 01 / B3",
      },
    ];
    const none = render(view(twoPlaces(null)), "B2.w");
    expect(none).toContain("2 lines left to count.");
    expect(none).not.toMatch(/\d items? left to count/);
    const one = render(view(twoPlaces(40)), "B3.w");
    expect(one).toContain("1 line left to count.");
    expect(one).not.toContain("1 item left");
  });
});
