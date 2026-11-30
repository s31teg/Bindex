import { describe, expect, it } from "vitest";
import {
  firstNoteLine,
  flattenPlaces,
  isMapSpace,
  withoutBins,
} from "./place-options";

const tree = [
  {
    id: "office",
    code: "AAAAAA",
    kind: "room" as const,
    name: "Office",
    children: [
      {
        id: "box1",
        code: "BBBBBB",
        kind: "box" as const,
        name: "Box 01",
        children: [
          {
            id: "b2",
            code: "CCCCCC",
            kind: "compartment" as const,
            name: "B2",
            children: [],
          },
        ],
      },
    ],
  },
  {
    id: "garage",
    code: null,
    kind: "room" as const,
    name: "Garage",
    children: [],
  },
];

describe("flattenPlaces", () => {
  it("lists every place depth-first with its full path", () => {
    expect(flattenPlaces(tree).map((p) => [p.id, p.path, p.depth])).toEqual([
      ["office", "Office", 0],
      ["box1", "Office / Box 01", 1],
      ["b2", "Office / Box 01 / B2", 2],
      ["garage", "Garage", 0],
    ]);
  });

  it("marks a compartment with its box and nothing else", () => {
    const byId = Object.fromEntries(
      flattenPlaces(tree).map((p) => [p.id, p.boxId]),
    );
    expect(byId).toEqual({
      office: null,
      box1: null,
      b2: "box1",
      garage: null,
    });
  });
});

describe("flattenPlaces descriptions", () => {
  const leaf = (id: string, notes?: string | null) => ({
    id,
    code: null,
    kind: "box" as const,
    name: id,
    notes,
    children: [],
  });

  it("takes the description from the first line of the notes; a node without notes gets null", () => {
    const flat = flattenPlaces([
      leaf("a", "Screws & Nuts\nmore text"),
      leaf("b", null),
      leaf("c"),
      leaf("d", "  \nSecond"),
    ]);
    expect(flat.map((p) => p.description)).toEqual([
      "Screws & Nuts",
      null,
      null,
      null,
    ]);
  });
});

describe("firstNoteLine", () => {
  it("is the first line, trimmed, or null", () => {
    expect(firstNoteLine(" Hex & Torx \nx")).toBe("Hex & Torx");
    expect(firstNoteLine("")).toBeNull();
    expect(firstNoteLine(undefined)).toBeNull();
  });
});

describe("flattenPlaces with a drawer's grid", () => {
  const bin = (id: string, name: string, rowIdx: number | null) => ({
    id,
    code: null,
    kind: "box" as const,
    name,
    gridRows: null,
    gridCols: null,
    rowIdx,
    children: [],
  });
  const drawer = {
    id: "d2",
    code: "DDDDDD",
    kind: "drawer" as const,
    name: "Drawer 2",
    gridRows: 12,
    gridCols: 18,
    rowIdx: null,
    children: [bin("b1", "Bin 1", 0), bin("b2", "Bin 2", null)],
  };
  const plainBox = {
    id: "box",
    code: null,
    kind: "box" as const,
    name: "Box 02",
    gridRows: null,
    gridCols: null,
    rowIdx: 0,
    children: [],
  };
  const shelf = {
    id: "shelf",
    code: null,
    kind: "shelf" as const,
    name: "Shelf A",
    gridRows: null,
    gridCols: null,
    rowIdx: null,
    children: [plainBox],
  };

  it("groups a bin that has a spot under its drawer, and says which places have a grid", () => {
    const options = Object.fromEntries(
      flattenPlaces([drawer, shelf]).map((p) => [p.id, p]),
    );
    expect(options.b1?.boxId).toBe("d2");
    expect(options.d2?.gridKind).toBe("bins");
    expect(options.d2?.boxId).toBeNull();
    expect(options.shelf?.gridKind).toBeNull();
  });

  it("marks a bin, on the grid or off it, and no other place; withoutBins drops bins and what is in them", () => {
    const inner = {
      id: "inner",
      code: null,
      kind: "other" as const,
      name: "Inner",
      gridRows: null,
      gridCols: null,
      rowIdx: null,
      children: [],
    };
    const withInner = {
      ...drawer,
      children: [
        { ...(drawer.children[0] as (typeof drawer.children)[number]) },
        {
          ...(drawer.children[1] as (typeof drawer.children)[number]),
          children: [inner],
        },
      ],
    };
    const options = flattenPlaces([withInner, shelf]);
    expect(options.filter((o) => o.bin).map((o) => o.id)).toEqual(["b1", "b2"]);
    // An organiser box in a plain place, and the drawer itself, are not bins.
    expect(options.find((o) => o.id === "box")?.bin).toBeUndefined();
    expect(options.find((o) => o.id === "d2")).not.toHaveProperty("bin");
    expect(withoutBins(options).map((o) => o.id)).toEqual([
      "d2",
      "shelf",
      "box",
    ]);
  });

  it("leaves a bin off the grid, and a box in a plain place, as plain places", () => {
    const options = Object.fromEntries(
      flattenPlaces([drawer, shelf]).map((p) => [p.id, p]),
    );
    expect(options.b2?.boxId).toBeNull();
    // even with a position, a box on a shelf is not a space on a map
    expect(options.box?.boxId).toBeNull();
    expect(isMapSpace(options.b1 as never)).toBe(true);
    expect(isMapSpace(options.b2 as never)).toBe(false);
    expect(isMapSpace(options.box as never)).toBe(false);
  });

  it("calls an organiser box's grid organiser, and its compartments map spaces", () => {
    const organiser = {
      id: "o",
      code: null,
      kind: "box" as const,
      name: "Box 01",
      gridRows: 2,
      gridCols: 2,
      rowIdx: null,
      children: [
        {
          id: "c",
          code: null,
          kind: "compartment" as const,
          name: "A1",
          children: [],
        },
      ],
    };
    const options = Object.fromEntries(
      flattenPlaces([organiser]).map((p) => [p.id, p]),
    );
    expect(options.o?.gridKind).toBe("organiser");
    expect(options.c).toMatchObject({ boxId: "o", gridKind: null });
    expect(isMapSpace(options.c as never)).toBe(true);
  });
});
