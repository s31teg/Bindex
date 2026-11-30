import { describe, expect, it } from "vitest";
import {
  allMetalMark,
  inchMark,
  metalLockMark,
  newKindOf,
  nylocMark,
  readBtSize,
  readPlainSize,
  selfLockingMark,
  smoothMark,
  splitStandards,
  threadedMark,
  wordsOf,
} from "./words";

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

describe("the words of the newer kinds", () => {
  const plain = (name: string, spec: string | null) =>
    readPlainSize(wordsOf(name), spec);

  it("readPlainSize reads the Size field whole, or one size from the name", () => {
    expect(plain("D3 Dowel Pin", "3×6 mm")).toEqual([3, 6]);
    expect(plain("Dowel Pin", "3x20mm")).toEqual([3, 20]);
    expect(plain("Disc Magnet", "D10x3")).toEqual([10, 3]);
    expect(plain("Dowel Pin", "10*3mm")).toEqual([10, 3]);
    expect(plain("Dowel Pin", "3×10×2")).toEqual([3, 10, 2]);
    expect(plain("Dowel Pin", "Ø3×10")).toEqual([3, 10]);
    // the Size field must be one size and nothing else
    expect(plain("Dowel Pin", "3×6 mm long")).toBeNull();
    expect(plain("Dowel Pin", "3×6 and 5×10")).toBeNull();
    // the name, when the field is blank: "d3" is not followed by "x"
    expect(plain("D3 Dowel Pin 3x16", "")).toEqual([3, 16]);
    expect(plain("D3 Dowel Pin 3x16", null)).toEqual([3, 16]);
    expect(plain("Round Magnet 10x3 20 pcs", null)).toEqual([10, 3]);
    expect(plain("Round Magnet D10x3", null)).toEqual([10, 3]);
    // two sizes in the name, or none, give no size
    expect(plain("Dowel Pin 3x16 and 5x20", null)).toBeNull();
    expect(plain("Dowel Pin", null)).toBeNull();
    expect(plain("Dowel Pin 3", null)).toBeNull();
  });

  it("readBtSize", () => {
    const bt = (name: string, spec: string | null) =>
      readBtSize(wordsOf(name), spec);
    expect(bt("Self Tapping Screw", "BT3×8")).toEqual({ d: 3, length: 8 });
    expect(bt("Self Tapping Screw", "BT3 x 8 mm")).toEqual({ d: 3, length: 8 });
    expect(bt("Self Tapping Screw", "BT2.5×6")).toEqual({
      d: 2.5,
      length: 6,
    });
    expect(bt("Self Tapping Screw", "M3×8")).toBeNull();
    expect(bt("Self Tapping Screw", "BT3×8 black")).toBeNull();
    expect(bt("BT3x8 BHCS Self Tapping Screw", "")).toEqual({
      d: 3,
      length: 8,
    });
    // two bt words in the name give no size
    expect(bt("BT3x8 BT3x10 Self Tapping Screw", null)).toBeNull();
    expect(bt("Self Tapping Screw", null)).toBeNull();
  });

  it("inchMark", () => {
    expect(inchMark("Dowel Pin", '1/2"')).toBe(true);
    expect(inchMark("Dowel Pin 1/8 x 1", null)).toBe(true);
    expect(inchMark("Dowel Pin 3″", null)).toBe(true);
    expect(inchMark("Dowel Pin 3”", null)).toBe(true);
    expect(inchMark("Dowel Pin 2 inch", null)).toBe(true);
    expect(inchMark("Dowel Pin 2 in", null)).toBe(true);
    expect(inchMark("Dowel Pin", "2 inches")).toBe(true);
    expect(inchMark("Dowel Pin", "3×6 mm")).toBe(false);
    expect(inchMark("Dowel Pin", null)).toBe(false);
  });

  it("smoothMark and threadedMark", () => {
    const smooth = (text: string) => smoothMark(wordsOf(text));
    const threaded = (text: string) => threadedMark(wordsOf(text));
    expect(smooth("Non-threaded ball plunger")).toBe(true);
    expect(smooth("Press fit ball plunger")).toBe(true);
    expect(smooth("Push-fit ball plunger")).toBe(true);
    expect(smooth("Smooth ball plunger")).toBe(true);
    expect(smooth("Unthreaded ball plunger")).toBe(true);
    expect(smooth("Without thread ball plunger")).toBe(true);
    expect(smooth("Ball plunger")).toBe(false);
    expect(smooth("Press ball plunger fit")).toBe(false);
    expect(threaded("Non-threaded ball plunger")).toBe(false);
    expect(threaded("Without thread ball plunger")).toBe(false);
    expect(threaded("Smooth threaded ball plunger")).toBe(true);
    expect(threaded("Ball plunger thread")).toBe(true);
    expect(threaded("Ball plunger M5")).toBe(true);
    expect(threaded("Smooth ball plunger")).toBe(false);
  });

  it("newKindOf", () => {
    const kind = (name: string) => newKindOf(wordsOf(name));
    expect(kind("Self Tapping Screw")).toBe("self-tapping");
    expect(kind("Selftapping Screw")).toBe("self-tapping");
    expect(kind("Dowel Pin")).toBe("dowel");
    expect(kind("Parallel Pins")).toBe("dowel");
    expect(kind("Round Magnet")).toBe("magnet");
    expect(kind("Magnets")).toBe("magnet");
    expect(kind("Ball Plunger")).toBe("plunger");
    expect(kind("Plungers")).toBe("plunger");
    // a dowel needs a pin, and the other way round
    expect(kind("Dowel Screw")).toBeNull();
    expect(kind("Spring Pin")).toBeNull();
    expect(kind("Hex Nut")).toBeNull();
    // two kinds at once
    expect(kind("Dowel Pin Magnet")).toBe("conflict");
    expect(kind("Self Tapping Plunger")).toBe("conflict");
  });
});

describe("selfLockingMark, allMetalMark and nylocMark", () => {
  const w = wordsOf;

  it("selfLockingMark reads self locking, self-locking and self lock", () => {
    expect(selfLockingMark(w("Self Locking Nut"))).toBe(true);
    expect(selfLockingMark(w("Self-Locking Nut"))).toBe(true);
    expect(selfLockingMark(w("Self Lock Nut"))).toBe(true);
    expect(selfLockingMark(w("Selflocking Nut"))).toBe(false);
    expect(selfLockingMark(w("Locking Self Nut"))).toBe(false);
  });

  it("allMetalMark reads metal in the name and all metal in the name or the material", () => {
    expect(allMetalMark(w("Metal Self Locking Nut"), [])).toBe(true);
    expect(allMetalMark(w("Self Locking Nut"), w("All metal"))).toBe(true);
    expect(allMetalMark(w("Self Locking Nut"), w("All-metal"))).toBe(true);
    expect(allMetalMark(w("Self Locking Nut"), w("Metal"))).toBe(false);
    expect(allMetalMark(w("Self Locking Nut"), w("Carbon Steel"))).toBe(false);
  });

  it("nylocMark is true for a nylon-insert name and for self locking unless it says all metal", () => {
    expect(nylocMark(w("Self Locking Nut"), w("Carbon Steel"))).toBe(true);
    expect(nylocMark(w("Nylon Insert Lock Nut"), [])).toBe(true);
    expect(nylocMark(w("Nylon Lock Nut"), [])).toBe(true);
    expect(nylocMark(w("Metal Self Locking Nut"), [])).toBe(false);
    expect(nylocMark(w("Nylon Nut"), [])).toBe(false);
    expect(nylocMark(w("Lock Nut"), [])).toBe(false);
    // the standard number is the caller's to read
    expect(nylocMark(w("Nut DIN 985"), [])).toBe(false);
  });

  it("metalLockMark is true for an all-metal lock nut, unless the name says nylon", () => {
    expect(metalLockMark(w("Metal Lock Nut"), [])).toBe(true);
    expect(metalLockMark(w("Metallic Locknut"), [])).toBe(true);
    expect(metalLockMark(w("Metal Self Locking Nut"), [])).toBe(true);
    expect(metalLockMark(w("Lock Nut"), w("All metal"))).toBe(true);
    expect(metalLockMark(w("Nut"), w("All-metal"))).toBe(true);
    expect(metalLockMark(w("Metal Nut"), [])).toBe(false);
    expect(metalLockMark(w("Lock Nut"), w("Metal"))).toBe(false);
    expect(metalLockMark(w("Metal Nylon Lock Nut"), [])).toBe(false);
    expect(metalLockMark(w("Self Locking Nut"), [])).toBe(false);
  });

  it("metalLockMark: a Material field that says all metal wins over a name that says nylon", () => {
    for (const name of [
      "Nyloc Nut DIN 985",
      "Nyloc Nut",
      "Nylon Insert Lock Nut",
    ]) {
      expect(metalLockMark(w(name), w("All metal"))).toBe(true);
      expect(metalLockMark(w(name), w("All-metal"))).toBe(true);
    }
    // Plain "Metal" in the material is not "all metal": the name's nylon stands.
    expect(metalLockMark(w("Nyloc Nut DIN 985"), w("Metal"))).toBe(false);
    // The name alone saying nylon and metal is still not this.
    expect(metalLockMark(w("Metal Nylon Lock Nut"), [])).toBe(false);
  });
});
