import { describe, expect, it } from "vitest";
import { flattenPlaces } from "./place-options";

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
