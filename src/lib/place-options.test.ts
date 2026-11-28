import { describe, expect, it } from "vitest";
import { firstNoteLine, flattenPlaces } from "./place-options";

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
