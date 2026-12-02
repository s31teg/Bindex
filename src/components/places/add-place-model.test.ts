import { describe, expect, it } from "vitest";
import { DEFAULT_KIND, KIND_HELP, namePlaceholder } from "./add-place-model";
import { kindLabel, PLACE_KINDS } from "./model";

describe("the Add place sheet's kinds", () => {
  it("offers Room, Cabinet, Drawer, Shelf, Storage box, Bag and Place, in that order", () => {
    expect(PLACE_KINDS.map(kindLabel)).toEqual([
      "Room",
      "Cabinet",
      "Drawer",
      "Shelf",
      "Storage box",
      "Bag",
      "Place",
    ]);
  });

  it("starts a place inside a storage box on Bag and one inside a bag on Place; every old default is unchanged", () => {
    expect(DEFAULT_KIND.storage_box).toBe("bag");
    expect(DEFAULT_KIND.bag).toBe("other");
    expect(DEFAULT_KIND).toMatchObject({
      room: "shelf",
      cabinet: "drawer",
      drawer: "other",
      shelf: "other",
      box: "other",
      other: "other",
    });
  });

  it("helps only the two new kinds, in the manual's words", () => {
    expect(Object.keys(KIND_HELP).sort()).toEqual(["bag", "storage_box"]);
    expect(KIND_HELP.storage_box).toBe(
      "A box with no compartments, for bags of mixed things. A box with compartments is an organiser box: use Add organiser box.",
    );
    expect(KIND_HELP.bag).toBe(
      "A bag of mixed things, with its own label, photo and list. Several bags at once: open their storage box and use Add here, then Bags. A part kept in its own bag is set on the part instead.",
    );
  });

  it("names no button that a place page no longer has (amendment 50)", () => {
    for (const help of Object.values(KIND_HELP)) {
      expect(help).not.toContain("Add bags");
      expect(help).not.toContain("Add a grid");
    }
  });

  it("gives the name a placeholder by kind", () => {
    expect(namePlaceholder("room")).toBe("Garage, Tool cabinet, Drawer 5");
    expect(namePlaceholder("storage_box")).toBe("Box 07");
    expect(namePlaceholder("bag")).toBe("Bag 1");
  });
});
