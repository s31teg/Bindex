import { describe, expect, it } from "vitest";
import {
  applyChange,
  changeMessage,
  countedQuantities,
  countMessage,
  lastSteps,
  type PlaceStock,
  quickAmounts,
  shortPlace,
  totalQuantity,
} from "./stock-model";

const place = (locationId: string, quantity: number): PlaceStock => ({
  locationId,
  path: `Office / Shelf A / Box 01 / ${locationId}`,
  label: `Box 01 / ${locationId}`,
  quantity,
  crumbs: [],
});

describe("shortPlace", () => {
  it("shows a part's box and compartment", () => {
    expect(shortPlace("Office / Shelf A / Box 01 / B2", "part")).toBe(
      "Box 01 / B2",
    );
  });

  it("keeps a tool's whole path", () => {
    expect(shortPlace("Garage / Tool cabinet / Drawer 2", "tool")).toBe(
      "Garage / Tool cabinet / Drawer 2",
    );
  });

  it("copes with a short path and with none", () => {
    expect(shortPlace("Wall rack", "part")).toBe("Wall rack");
    expect(shortPlace(null, "part")).toBeNull();
    expect(lastSteps("Garage / Tool cabinet / Drawer 2")).toBe(
      "Tool cabinet / Drawer 2",
    );
  });
});

describe("applyChange", () => {
  const places = [place("A1", 10), place("B2", 4)];

  it("adds to one place and leaves the others", () => {
    const next = applyChange(places, { locationId: "A1", delta: 5 });
    expect(next.map((p) => p.quantity)).toEqual([15, 4]);
  });

  it("sets an exact count", () => {
    const next = applyChange(places, { locationId: "B2", set: 0 });
    expect(next.map((p) => p.quantity)).toEqual([10, 0]);
  });

  it("changes nothing for a removal that would overdraw", () => {
    const next = applyChange(places, { locationId: "B2", delta: -5 });
    expect(next).toEqual(places);
  });

  it("does not touch the list it was given", () => {
    applyChange(places, { locationId: "A1", delta: 1 });
    expect(places[0]?.quantity).toBe(10);
  });

  it("adds up the places", () => {
    expect(totalQuantity(places)).toBe(14);
    expect(totalQuantity([])).toBe(0);
  });
});

describe("quickAmounts", () => {
  it("gives a part -1, -5, -10 and the pack size", () => {
    expect(quickAmounts("part", 20)).toEqual([-1, -5, -10, 20]);
  });

  it("falls back to +1 when the pack size is not known", () => {
    expect(quickAmounts("part", null)).toEqual([-1, -5, -10, 1]);
    expect(quickAmounts("part", 0)).toEqual([-1, -5, -10, 1]);
  });

  it("gives a tool -1 and +1", () => {
    expect(quickAmounts("tool", 20)).toEqual([-1, 1]);
  });
});

describe("toast wording", () => {
  it("says what was removed and what is left", () => {
    expect(changeMessage({ delta: -5, remaining: 127 })).toBe(
      "Removed 5. 127 left.",
    );
  });

  it("says what was added", () => {
    expect(changeMessage({ delta: 20, remaining: 152 })).toBe(
      "Added 20. 152 in stock.",
    );
  });

  it("names the place when the item lives in several", () => {
    expect(
      changeMessage({ delta: -1, remaining: 3, place: "Box 01 / B2" }),
    ).toBe("Removed 1 from Box 01 / B2. 3 left there.");
    expect(
      changeMessage({ delta: 4, remaining: 9, place: "Box 01 / B2" }),
    ).toBe("Added 4 to Box 01 / B2. 9 there now.");
  });

  it("reports a count and what it replaced", () => {
    expect(countMessage({ quantity: 128, difference: -4 })).toBe(
      "Counted 128. Was 132.",
    );
    expect(countMessage({ quantity: 7, difference: 0 })).toBe(
      "Already 7. Nothing changed.",
    );
  });
});

describe("countedQuantities", () => {
  it("works back from today's quantity through the newer movements", () => {
    // Newest first: -4 used (now 112), a count that found 116, then +20 received.
    const result = countedQuantities(
      [
        { id: 3, locationId: "B2", delta: -4 },
        { id: 2, locationId: "B2", delta: -4 },
        { id: 1, locationId: "B2", delta: 20 },
      ],
      new Map([["B2", 108]]),
    );
    expect(result.get(3)).toBe(108);
    expect(result.get(2)).toBe(112);
    expect(result.get(1)).toBe(116);
  });

  it("keeps each place apart", () => {
    const result = countedQuantities(
      [
        { id: 2, locationId: "A1", delta: 1 },
        { id: 1, locationId: "B2", delta: 5 },
      ],
      new Map([
        ["A1", 3],
        ["B2", 9],
      ]),
    );
    expect(result.get(2)).toBe(3);
    expect(result.get(1)).toBe(9);
  });
});

describe("one order of quick amounts on every screen", () => {
  it("the scan sheet's default is the item page's order for a part, smallest take-out first", () => {
    const amounts = quickAmounts("part", 20);
    expect(amounts).toEqual([-1, -5, -10, 20]);
    // Take-outs first and growing; the one addition last.
    expect(amounts.slice(0, 3)).toEqual(
      [...amounts.slice(0, 3)].sort((a, b) => b - a),
    );
    expect(amounts.at(-1)).toBeGreaterThan(0);
  });
});
