import { describe, expect, it } from "vitest";
import { DENIED_NAMES } from "./denied";

describe("the denied names", () => {
  it("is the list of 21 names of shops and makers, without wish", () => {
    expect([...DENIED_NAMES]).toEqual([
      "amazon",
      "ebay",
      "aliexpress",
      "alibaba",
      "temu",
      "bambu",
      "bambu lab",
      "prusa",
      "misumi",
      "screwfix",
      "toolstation",
      "rs components",
      "farnell",
      "mouser",
      "digi-key",
      "accu",
      "wurth",
      "würth",
      "wago",
      "ruthex",
      "cnc kitchen",
    ]);
    expect(DENIED_NAMES).not.toContain("wish");
  });

  it("is lower case, with no duplicate", () => {
    expect(new Set(DENIED_NAMES).size).toBe(DENIED_NAMES.length);
    for (const name of DENIED_NAMES) expect(name).toBe(name.toLowerCase());
  });
});
