import { describe, expect, it } from "vitest";
import type { PlaceOption } from "@/lib/place-options";
import { moveLabel } from "./move-sheet";

const option = (extra: Partial<PlaceOption>): PlaceOption => ({
  id: "x",
  code: null,
  kind: "box",
  name: "Bin 4",
  description: null,
  path: "Garage / Drawer 2 / Bin 4",
  boxId: null,
  gridKind: null,
  depth: 2,
  ...extra,
});

describe("moveLabel", () => {
  it("names a bin chosen on a drawer's map on the primary", () => {
    expect(moveLabel(option({ boxId: "d2" }))).toBe("Move to Bin 4");
  });

  it("says Move for a compartment, a plain place, a bin off the grid and no choice", () => {
    expect(
      moveLabel(option({ kind: "compartment", name: "B2", boxId: "b" })),
    ).toBe("Move");
    expect(moveLabel(option({ kind: "shelf", name: "Shelf A" }))).toBe("Move");
    expect(moveLabel(option({ boxId: null }))).toBe("Move");
    expect(moveLabel(undefined)).toBe("Move");
  });
});
