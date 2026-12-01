import { describe, expect, it } from "vitest";
import { holdingOptions } from "./holding-options";

const options = [
  { id: "shelf", kind: "shelf" as const },
  { id: "box7", kind: "storage_box" as const },
  { id: "bag1", kind: "bag" as const },
  { id: "tray", kind: "other" as const },
];

describe("holdingOptions", () => {
  it("never offers a bag as a place to put something", () => {
    expect(holdingOptions(options).map((o) => o.id)).toEqual([
      "shelf",
      "box7",
      "tray",
    ]);
    expect(holdingOptions(options, "bag").map((o) => o.id)).toEqual([
      "shelf",
      "box7",
      "tray",
    ]);
  });

  it("leaves out storage boxes too when a storage box is the one being put", () => {
    expect(holdingOptions(options, "storage_box").map((o) => o.id)).toEqual([
      "shelf",
      "tray",
    ]);
  });
});
