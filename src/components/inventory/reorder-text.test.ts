import { describe, expect, it } from "vitest";
import { buyText, type ReorderEntry, shoppingList } from "./reorder-text";

const entry = (overrides: Partial<ReorderEntry> = {}): ReorderEntry => ({
  itemId: "1",
  code: "7K2Q9X",
  name: "Socket cap screw",
  spec: "M3×23",
  unit: "pcs",
  quantity: 6,
  minQty: 10,
  minQtyInForce: 10,
  state: "low",
  supplier: {
    supplier: "Bambu Lab",
    productName: "Socket cap screw M3×23 (10PCS) - AA003",
    productCode: "AA003",
    url: "https://store.example.com/products/aa003",
    packQty: 10,
  },
  packQty: 10,
  packsToBuy: 1,
  ...overrides,
});

describe("buyText", () => {
  it("counts packs and pieces", () => {
    expect(buyText(entry({ packsToBuy: 2 }))).toBe(
      "Buy 2 packs of 10 (20 pcs)",
    );
    expect(buyText(entry())).toBe("Buy 1 pack of 10 (10 pcs)");
  });

  it("says nothing is needed above the minimum", () => {
    expect(buyText(entry({ packsToBuy: 0 }))).toBe("Not needed now");
  });

  it("is null when the pack size is unknown", () => {
    expect(buyText(entry({ packsToBuy: null, packQty: null }))).toBeNull();
  });
});

describe("shoppingList", () => {
  it("is empty for nothing to buy", () => {
    expect(shoppingList([])).toBe("");
  });

  it("groups lines by supplier with the code, pack and address", () => {
    const text = shoppingList([entry()]);
    expect(text).toBe(
      [
        "Shopping list",
        "",
        "Bambu Lab",
        "- 1 × Socket cap screw M3×23 (10PCS) - AA003 (AA003), pack of 10 — Socket cap screw M3×23",
        "  https://store.example.com/products/aa003",
        "",
      ].join("\n"),
    );
  });

  it("tells a line with no store link how low it is: own minimum, default minimum, or none", () => {
    const bare = (over: Partial<ReorderEntry>) =>
      shoppingList([
        entry({
          name: "FHCS Machine Screw",
          spec: "M3×30",
          quantity: 9,
          supplier: null,
          packQty: null,
          packsToBuy: null,
          ...over,
        }),
      ]);
    expect(bare({ minQty: 20, minQtyInForce: 20 })).toContain(
      "- FHCS Machine Screw M3×30: 9 left, minimum 20\n",
    );
    expect(bare({ minQty: null, minQtyInForce: 10 })).toContain(
      "- FHCS Machine Screw M3×30: 9 left, default minimum 10\n",
    );
    expect(bare({ minQty: null, minQtyInForce: null })).toContain(
      "- FHCS Machine Screw M3×30: 9 left\n",
    );
  });

  it("names the item when the product name does not", () => {
    const text = shoppingList([
      entry({
        supplier: {
          supplier: "Bambu Lab",
          productName: "Round Threaded Brass Heat-Insert Nut",
          productCode: "AB012",
          url: "https://store.example.com/p/ab012",
          packQty: 20,
        },
        name: "Heat-set insert",
        spec: "M3×5×4",
        packQty: 20,
      }),
    ]);
    expect(text).toContain(
      "- 1 × Round Threaded Brass Heat-Insert Nut (AB012), pack of 20 — Heat-set insert M3×5×4",
    );
  });

  it("puts items without a store link last, with how low they are", () => {
    const text = shoppingList([
      entry({
        itemId: "2",
        name: "Button head screw",
        spec: "M3×12",
        quantity: 0,
        minQty: 20,
        minQtyInForce: 20,
        state: "out",
        supplier: null,
        packQty: null,
        packsToBuy: null,
      }),
      entry(),
    ]);
    const lines = text.trimEnd().split("\n");
    expect(lines.at(-2)).toBe("No store link yet");
    expect(lines.at(-1)).toBe("- Button head screw M3×12: 0 left, minimum 20");
    expect(text.indexOf("Bambu Lab")).toBeLessThan(
      text.indexOf("No store link yet"),
    );
  });

  it("has no exclamation marks or emoji", () => {
    expect(shoppingList([entry()])).not.toMatch(/!/);
  });
});
