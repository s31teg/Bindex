import { describe, expect, it } from "vitest";
import { MONTHS_SHORT } from "./months";

describe("MONTHS_SHORT", () => {
  it("names the twelve months, January first, September as Sep", () => {
    expect([...MONTHS_SHORT]).toEqual([
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ]);
  });
});
