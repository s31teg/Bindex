import { describe, expect, it } from "vitest";
import {
  isDefaultMinimum,
  isLowByDefault,
  minimumInForce,
  minimumPhrase,
  stockState,
} from "./stock-state";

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

describe("minimumInForce", () => {
  it.each([
    ["part", 5, 10, 5],
    ["part", 0, 10, 0],
    ["part", null, 10, 10],
    ["part", null, null, null],
    ["tool", null, 10, null],
    ["tool", 3, 10, 3],
  ] as const)("a %s with own minimum %s and default %s is judged on %s", (kind, minQty, defaultMinQty, expected) => {
    expect(minimumInForce({ kind, minQty }, defaultMinQty)).toBe(expected);
  });
});

describe("the default minimum, named", () => {
  it("isDefaultMinimum: no own minimum, yet one in force", () => {
    expect(isDefaultMinimum({ minQty: null, minQtyInForce: 10 })).toBe(true);
    expect(isDefaultMinimum({ minQty: null, minQtyInForce: null })).toBe(false);
    expect(isDefaultMinimum({ minQty: 20, minQtyInForce: 20 })).toBe(false);
    expect(isDefaultMinimum({ minQty: 0, minQtyInForce: 0 })).toBe(false);
  });

  it("isLowByDefault is true only for a low item that follows the default", () => {
    const base = { minQty: null, minQtyInForce: 10 };
    expect(isLowByDefault({ ...base, state: "low" })).toBe(true);
    expect(isLowByDefault({ ...base, state: "out" })).toBe(false);
    expect(isLowByDefault({ ...base, state: "ok" })).toBe(false);
    expect(
      isLowByDefault({ minQty: 20, minQtyInForce: 20, state: "low" }),
    ).toBe(false);
    expect(
      isLowByDefault({ minQty: null, minQtyInForce: null, state: "low" }),
    ).toBe(false);
  });

  it("minimumPhrase says where the minimum comes from", () => {
    expect(minimumPhrase({ minQty: 20, minQtyInForce: 20 })).toBe("minimum 20");
    expect(minimumPhrase({ minQty: null, minQtyInForce: 10 })).toBe(
      "default minimum 10",
    );
    expect(minimumPhrase({ minQty: null, minQtyInForce: null })).toBeNull();
  });
});
