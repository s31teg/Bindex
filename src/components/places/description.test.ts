import { describe, expect, it } from "vitest";
import {
  cutHint,
  DEFAULT_DESCRIPTION_CHARS,
  descriptionChars,
  descriptionHelp,
  firstLineOf,
  notesHelp,
} from "./description";

describe("descriptionChars", () => {
  it("is 17 at the spec's glyph ratio and 18 at a new printer's", () => {
    expect(descriptionChars(0.6)).toBe(17);
    expect(descriptionChars(0.56)).toBe(18);
    expect(DEFAULT_DESCRIPTION_CHARS).toBe(18);
  });
});

describe("the words under the fields", () => {
  it("says how many characters fit", () => {
    expect(descriptionHelp(18)).toBe(
      "Printed on its label under the name. 18 characters fit on a 35 × 15 mm label.",
    );
    expect(notesHelp("storage_box", 18)).toBe(
      "The first line is its description, for example Cables and cards: it shows beside the name and prints on its labels. 18 characters fit on a 35 × 15 mm label. Later lines are notes for you.",
    );
    expect(notesHelp("bag", 17)).toBe(
      "The first line is its description, for example USB cables: it shows beside the name and prints on its label. 17 characters fit on a 35 × 15 mm label. Later lines are notes for you.",
    );
  });

  it("shows the cut before anything is saved, and nothing while it fits", () => {
    expect(cutHint("USB cables and adapters", 18)).toBe(
      "Its 35 × 15 mm label prints “USB CABLES AND A..”.",
    );
    expect(cutHint("USB cables and adapters", 17)).toBe(
      "Its 35 × 15 mm label prints “USB CABLES AND..”.",
    );
    expect(cutHint("USB cables", 18)).toBeNull();
    expect(cutHint("", 18)).toBeNull();
  });

  it("reads the first line of the notes", () => {
    expect(firstLineOf("USB cables and adapters\nmore")).toBe(
      "USB cables and adapters",
    );
    expect(firstLineOf("")).toBe("");
  });
});
