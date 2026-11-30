import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { MapCompartment } from "@/components/compartment-map";
import { DRAWER_BINS } from "@/components/places/bin-fixtures";
import { toBinMap } from "@/components/places/bin-model";
import { type RunLine, startPlacing } from "@/lib/item-run";
import type { PlaceOption } from "@/lib/place-options";
import { lineWhere } from "./run-check";
import {
  countLine,
  markRun,
  RunWhere,
  stripText,
  toRunCompartments,
} from "./run-where";

vi.mock("@/app/(app)/places/actions", () => ({
  loadBoxMap: async () => ({ ok: false }),
}));

const lines: RunLine[] = [
  {
    key: "a",
    kind: "part",
    name: "SHCS Machine Screw",
    spec: "M4×10",
    material: null,
    label: "SHCS M4×10",
    short: "M4×10",
  },
  {
    key: "b",
    kind: "part",
    name: "SHCS Machine Screw",
    spec: "M4×12",
    material: null,
    label: "SHCS M4×12",
    short: "M4×12",
  },
];

const option = (
  extra: Partial<PlaceOption> & Pick<PlaceOption, "id" | "name" | "kind">,
): PlaceOption => ({
  code: null,
  description: null,
  path: extra.name,
  boxId: null,
  gridKind: null,
  depth: 0,
  ...extra,
});
const drawer = option({
  id: "d2",
  name: "Drawer 2",
  kind: "drawer",
  gridKind: "bins",
});
const organiser = option({
  id: "o",
  name: "Box 06",
  kind: "box",
  gridKind: "organiser",
});
const shelf = option({ id: "s", name: "Shelf A", kind: "shelf" });

describe("the run's words for bins", () => {
  const placing = startPlacing(["a", "b"]);

  it("asks for a bin where it asked for a compartment", () => {
    expect(stripText(lines, placing, "bin")).toBe(
      "Tap a bin for SHCS Machine Screw M4×10 (1 of 2).",
    );
    expect(stripText(lines, placing)).toBe(
      "Tap a compartment for SHCS Machine Screw M4×10 (1 of 2).",
    );
  });

  it("counts empty bins and says when none is left", () => {
    expect(countLine(7, 2, 3, "bin")).toBe("7 empty bins · 2 placed");
    expect(countLine(1, 0, 3, "bin")).toBe("1 empty bin");
    expect(countLine(0, 2, 1, "bin")).toBe(
      "No empty bin left. Tap one that holds something to share it, or Skip.",
    );
    expect(countLine(0, 2, 1)).toBe(
      "No empty compartment left. Tap one that holds something to share it, or Skip.",
    );
    expect(countLine(3, 1, 0)).toBe("3 empty compartments · 1 placed");
  });

  it("names a bin by its name, not by a range of cells", () => {
    const cells = toBinMap(DRAWER_BINS);
    const compartments = toRunCompartments(cells);
    expect(compartments.map((c) => c.name).slice(0, 2)).toEqual([
      "Bin 1",
      "Bin 2",
    ]);
    // empty bins are the ones a run can fill in order; a bin holding a tool is used
    expect(compartments.find((c) => c.name === "Bin 4")?.used).toBe(false);
    expect(compartments.find((c) => c.name === "Bin 1")?.used).toBe(true);
    expect(compartments[0]?.holds).toContain("2.5 mm hex driver");
  });

  it("marks the bins a line is placed in", () => {
    const cells: MapCompartment[] = toBinMap(DRAWER_BINS);
    const placed = {
      ...startPlacing(["a", "b"]),
      placed: { a: { locationId: "b4", share: false, order: 1 } },
    };
    const marked = markRun(cells, placed, lines);
    expect(marked.find((c) => c.id === "b4")?.run).toMatchObject({
      order: 1,
      size: "M4×10",
    });
    expect(marked.find((c) => c.id === "b5")?.run).toBeUndefined();
  });

  it("says a bin on the check step, a compartment for a box and the place for a plain place", () => {
    const placing = {
      ...startPlacing(["a", "b"]),
      placed: { a: { locationId: "x", share: false, order: 1 } },
    };
    expect(lineWhere(lines[0] as RunLine, placing, drawer, {})).toEqual({
      text: "a bin",
      placed: true,
    });
    expect(
      lineWhere(lines[0] as RunLine, placing, drawer, { x: "Bin 4" }).text,
    ).toBe("Bin 4");
    expect(lineWhere(lines[0] as RunLine, placing, organiser, {}).text).toBe(
      "a compartment",
    );
    expect(lineWhere(lines[0] as RunLine, placing, shelf, {}).text).toBe(
      "Shelf A",
    );
    expect(lineWhere(lines[1] as RunLine, placing, drawer, {}).placed).toBe(
      false,
    );
  });
});

describe("RunWhere with a drawer", () => {
  const html = (place: PlaceOption) =>
    renderToStaticMarkup(
      <RunWhere
        lines={lines}
        places={[drawer, organiser, shelf]}
        place={place}
        placing={startPlacing(["a", "b"])}
        dispatch={() => {}}
        onBack={() => {}}
        onCheck={() => {}}
      />,
    );

  it("waits for the drawer's map and offers the placing buttons, not the plain place's line", () => {
    const out = html(drawer);
    expect(out).toContain("data-skeleton");
    expect(out).toContain("Check: 2 without a place");
    expect(out).not.toContain("All 2 go in Drawer 2.");
  });

  it("keeps a plain place's line for a shelf", () => {
    expect(html(shelf)).toContain("All 2 go in Shelf A.");
  });
});
