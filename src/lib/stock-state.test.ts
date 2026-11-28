import { describe, expect, it } from "vitest";
import { stockState } from "./stock-state";

describe("stockState", () => {
  it.each([
    [0, null, "out"],
    [0, undefined, "out"],
    [0, 0, "out"],
    [0, 5, "out"],
    [1, null, "ok"],
    [1, undefined, "ok"],
    [1, 0, "ok"],
    [1, 1, "low"],
    [5, 5, "low"],
    [3, 5, "low"],
    [6, 5, "ok"],
    [100, 5, "ok"],
  ] as const)("quantity %s with minimum %s is %s", (quantity, min, expected) => {
    expect(stockState(quantity, min)).toBe(expected);
  });
});
