import { describe, expect, it } from "vitest";
import { addHref, byHandHref, draftHref } from "./place-links";

const id = "0b0d6f5e-6c53-4c5e-9a55-7d1b1f1c2a3b";

describe("place links", () => {
  it("carry the place's short code", () => {
    const place = { id, code: "7K2Q9X" };
    expect(addHref(place)).toBe("/add?place=7K2Q9X");
    expect(draftHref("d1", place)).toBe("/add/d1?place=7K2Q9X");
    expect(byHandHref(place)).toBe("/inventory/new?place=7K2Q9X");
  });

  it("fall back to the id for a place with no code", () => {
    const place = { id, code: null };
    expect(addHref(place)).toBe(`/add?place=${id}`);
    expect(draftHref("d1", place)).toBe(`/add/d1?place=${id}`);
  });

  it("are the plain addresses without a place", () => {
    for (const place of [undefined, null]) {
      expect(addHref(place)).toBe("/add");
      expect(draftHref("d1", place)).toBe("/add/d1");
      expect(byHandHref(place)).toBe("/inventory/new");
    }
  });

  it("escape a code that is not plain", () => {
    expect(addHref({ id, code: "A B&C" })).toBe("/add?place=A%20B%26C");
  });
});
