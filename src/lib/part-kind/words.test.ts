import { describe, expect, it } from "vitest";
import { splitStandards, wordsOf } from "./words";

describe("the shared word rules", () => {
  it("reads words as partDrawing always has", () => {
    expect(wordsOf("M3×12")).toEqual(["m3", "x", "12"]);
    expect(wordsOf("3x12")).toEqual(["3", "x", "12"]);
    expect(wordsOf("Heat-Insert")).toEqual(["heat", "insert"]);
    expect(wordsOf("Screws")).toEqual(["screw"]);
    expect(wordsOf("1.5mm")).toEqual(["1.5mm"]);
    expect(wordsOf("a.b")).toEqual(["a", "b"]);

    expect(splitStandards(wordsOf("DIN912"))).toEqual({
      words: [],
      numbers: [912],
    });
    expect(splitStandards(wordsOf("ISO 7380-1"))).toEqual({
      words: [],
      numbers: [7380],
    });
    expect(splitStandards(wordsOf("ISO 7380-2"))).toBeNull();
  });
});
