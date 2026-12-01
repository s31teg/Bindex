import { describe, expect, it } from "vitest";
import {
  addBagsButtonLabel,
  bagFieldLabels,
  clampBagCount,
  descriptionsToSend,
  enterGoesTo,
  fieldName,
  withDescription,
} from "./add-bags-model";

describe("the Add bags sheet's model", () => {
  it("keeps the count from 1 to 30", () => {
    expect(clampBagCount(0)).toBe(1);
    expect(clampBagCount(-3)).toBe(1);
    expect(clampBagCount(31)).toBe(30);
    expect(clampBagCount(8)).toBe(8);
    expect(clampBagCount(Number.NaN)).toBe(1);
  });

  it("labels the fields with the names they will get, from the number the server read", () => {
    expect(bagFieldLabels(1, 3)).toEqual(["Bag 1", "Bag 2", "Bag 3"]);
    expect(bagFieldLabels(5, 4)).toEqual(["Bag 5", "Bag 6", "Bag 7", "Bag 8"]);
    expect(bagFieldLabels(9, 0)).toEqual(["Bag 9"]);
  });

  it("keeps what was typed in a hidden field and sends only the fields shown", () => {
    let typed: string[] = [];
    typed = withDescription(typed, 0, "USB cables");
    typed = withDescription(typed, 2, "SD cards");
    // Three fields: Bag 2 is blank.
    expect(descriptionsToSend(typed, 3)).toEqual([
      "USB cables",
      null,
      "SD cards",
    ]);
    // Lowered to two: the third is not sent, but still remembered...
    expect(descriptionsToSend(typed, 2)).toEqual(["USB cables", null]);
    expect(typed[2]).toBe("SD cards");
    // ...and raised again it is back.
    expect(descriptionsToSend(typed, 3)).toEqual([
      "USB cables",
      null,
      "SD cards",
    ]);
  });

  it("sends a blank or white-space field as null and pads a count above what was typed", () => {
    expect(descriptionsToSend(["  ", "x"], 4)).toEqual([null, "x", null, null]);
  });

  it("words the primary button for one and for several", () => {
    expect(addBagsButtonLabel(1)).toBe("Add 1 bag");
    expect(addBagsButtonLabel(8)).toBe("Add 8 bags");
    expect(addBagsButtonLabel(0)).toBe("Add 1 bag");
  });
});

describe("Enter in a description field", () => {
  it("moves to the next field in every field but the last, and never sends the sheet from there", () => {
    expect(enterGoesTo("Enter", false, 0, 3)).toEqual({
      next: fieldName(1),
    });
    expect(enterGoesTo("Enter", false, 1, 3)).toEqual({
      next: fieldName(2),
    });
    expect(fieldName(2)).toBe("description-2");
  });

  it("leaves the last field's Enter to send the sheet, one field's Enter alone, other keys and composing", () => {
    expect(enterGoesTo("Enter", false, 2, 3)).toBeNull();
    expect(enterGoesTo("Enter", false, 0, 1)).toBeNull();
    expect(enterGoesTo("a", false, 0, 3)).toBeNull();
    expect(enterGoesTo("Enter", true, 0, 3)).toBeNull();
    // The count the sheet keeps is 1 to 30.
    expect(enterGoesTo("Enter", false, 28, 99)).toEqual({
      next: fieldName(29),
    });
    expect(enterGoesTo("Enter", false, 29, 99)).toBeNull();
  });
});
