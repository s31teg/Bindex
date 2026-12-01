import { describe, expect, it } from "vitest";
import {
  ADD_BAGS_MAX,
  bagNames,
  bagNumber,
  bagsAddedWords,
  cleanDescription,
  DESCRIPTION_MAX,
  isBagOrBox,
  type LabelState,
  labelLineCut,
  labelStateWords,
  nextBagNumber,
} from "./bags";

describe("the limits", () => {
  it("are 30 bags at a time and a 60-character description", () => {
    expect(ADD_BAGS_MAX).toBe(30);
    expect(DESCRIPTION_MAX).toBe(60);
  });
});

describe("isBagOrBox", () => {
  it("is true for a storage box and a bag only", () => {
    expect(isBagOrBox("storage_box")).toBe(true);
    expect(isBagOrBox("bag")).toBe(true);
    for (const kind of ["room", "cabinet", "drawer", "shelf", "box", "other"]) {
      expect(isBagOrBox(kind)).toBe(false);
    }
    expect(isBagOrBox("")).toBe(false);
  });
});

describe("bagNumber", () => {
  it("reads the n of Bag n, in any case and spacing", () => {
    expect(bagNumber("Bag 3")).toBe(3);
    expect(bagNumber("bag  7")).toBe(7);
    expect(bagNumber("  BAG 10  ")).toBe(10);
    expect(bagNumber("Bag 07")).toBe(7);
  });

  it("ignores every other name", () => {
    for (const name of [
      "Bag 3a",
      "Bags 4",
      "Bag",
      "Bag -1",
      "Big bag 2",
      "3",
    ]) {
      expect(bagNumber(name), name).toBeNull();
    }
  });
});

describe("nextBagNumber", () => {
  it("is 1 with no names and one more than the highest otherwise", () => {
    expect(nextBagNumber([])).toBe(1);
    expect(nextBagNumber(["USB cables", "Bag"])).toBe(1);
    expect(nextBagNumber(["Bag 3", "bag  7", "Bag 10"])).toBe(11);
    expect(nextBagNumber(["Bag 3a", "Bags 4", "Bag"])).toBe(1);
    expect(nextBagNumber(["Bag 07"])).toBe(8);
  });

  it("takes any iterable", () => {
    expect(nextBagNumber(new Set(["Bag 2", "Bag 5"]))).toBe(6);
  });
});

describe("bagNames", () => {
  it("counts on from the first number", () => {
    expect(bagNames(9, 3)).toEqual(["Bag 9", "Bag 10", "Bag 11"]);
    expect(bagNames(1, 1)).toEqual(["Bag 1"]);
    expect(bagNames(1, 0)).toEqual([]);
  });
});

describe("bagsAddedWords", () => {
  it("names one bag", () => {
    expect(bagsAddedWords(["Bag 9"], "Box 07")).toBe("Added Bag 9 to Box 07.");
  });

  it("gives a range for consecutive Bag n names", () => {
    expect(bagsAddedWords(bagNames(9, 8), "Box 07")).toBe(
      "Added Bags 9 to 16 to Box 07.",
    );
  });

  it("counts any other set of names", () => {
    expect(bagsAddedWords(["Bag 9", "Spare", "Bag 11"], "Box 07")).toBe(
      "Added 3 bags to Box 07.",
    );
    expect(bagsAddedWords(["Bag 9", "Bag 11"], "Box 07")).toBe(
      "Added 2 bags to Box 07.",
    );
    expect(bagsAddedWords(["Bag 09", "Bag 10"], "Box 07")).toBe(
      "Added 2 bags to Box 07.",
    );
  });
});

describe("cleanDescription", () => {
  it("cleans one line and turns empty into null", () => {
    expect(cleanDescription("  USB \t cables ")).toBe("USB cables");
    expect(cleanDescription("USB\ncables")).toBe("USB cables");
    expect(cleanDescription("   ")).toBeNull();
    expect(cleanDescription("")).toBeNull();
    expect(cleanDescription("​")).toBeNull();
  });
});

describe("labelLineCut", () => {
  it("gives the printed text when the line is cut", () => {
    expect(labelLineCut("USB cables and adapters", 18)).toBe(
      "USB CABLES AND A..",
    );
    expect(labelLineCut("USB cables and adapters", 17)).toBe(
      "USB CABLES AND..",
    );
  });

  it("is null when the line fits", () => {
    expect(labelLineCut("USB cables", 18)).toBeNull();
    expect(labelLineCut("123456789012345678", 18)).toBeNull();
  });
});

describe("labelStateWords", () => {
  const state = (s: LabelState["state"], on: string | null = null) => ({
    state: s,
    on,
  });

  it("says each of the five states, ticks only a label that does not exist", () => {
    expect(labelStateWords(state("none"))).toEqual({
      word: "No label yet",
      ticked: true,
      tickable: true,
    });
    expect(labelStateWords(state("sent", "30 Nov 2026"))).toEqual({
      word: "Sent 30 Nov 2026",
      ticked: false,
      tickable: true,
    });
    expect(labelStateWords(state("browser", "30 Nov 2026"))).toEqual({
      word: "Printed from the browser 30 Nov 2026",
      ticked: false,
      tickable: true,
    });
    expect(labelStateWords(state("failed"))).toEqual({
      word: "Not sent: waiting in Labels",
      ticked: false,
      tickable: false,
    });
    expect(labelStateWords(state("pending"))).toEqual({
      word: "Not confirmed: waiting in Labels",
      ticked: false,
      tickable: false,
    });
  });

  it("is untickable exactly for failed and pending", () => {
    const all: LabelState["state"][] = [
      "none",
      "sent",
      "browser",
      "failed",
      "pending",
    ];
    expect(
      all.filter((s) => !labelStateWords(state(s, "1 Jan 2026")).tickable),
    ).toEqual(["failed", "pending"]);
  });
});
