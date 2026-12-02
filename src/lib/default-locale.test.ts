import { describe, expect, it } from "vitest";
import type { ReorderEntry } from "@/components/inventory/reorder-text";
import { shoppingList } from "@/components/inventory/reorder-text";
import {
  type CategoryFact,
  categoryChips,
  categoryIndex,
} from "./category-chips";
import { suggestBox } from "./item-run";
import { stockState } from "./stock-state";
import { buildTables, type TableMember } from "./variant-table";

/**
 * A sort that names no locale uses the machine's own, so a Danish phone and an
 * English server would order the same list differently and React would find
 * different text on hydration (docs/architecture.md, "A time or a date on a
 * screen"). Here the machine's own locale is Danish (where "Aa" sorts as "å",
 * after "Z"): every list below must come out as it does in English.
 * test/hydration-boundary.test.ts scans the source for the call; this runs the
 * sorts.
 */

function inDefaultLocale<T>(locale: string, run: () => T): T {
  const original = String.prototype.localeCompare;
  String.prototype.localeCompare = function (
    this: string,
    that: string,
    locales?: string | string[],
    options?: Intl.CollatorOptions,
  ) {
    return original.call(this, that, locales ?? locale, options);
  };
  try {
    return run();
  } finally {
    String.prototype.localeCompare = original;
  }
}

/** The list as an English machine writes it, and as a Danish one would if the sort named no locale. */
function bothWays<T>(run: () => T): { english: T; danish: T } {
  return {
    english: inDefaultLocale("en", run),
    danish: inDefaultLocale("da", run),
  };
}

describe("the test's own premise", () => {
  it('Danish puts "Aa" after "Z" and English before it', () => {
    expect("Aa".localeCompare("Z", "da")).toBeGreaterThan(0);
    expect("Aa".localeCompare("Z", "en")).toBeLessThan(0);
    expect(
      inDefaultLocale("da", () => "Aa".localeCompare("Z")),
    ).toBeGreaterThan(0);
  });
});

describe("sorts that name no locale in text the browser shares", () => {
  it("the shopping list's suppliers", () => {
    const line = (supplier: string): ReorderEntry => ({
      itemId: supplier,
      code: null,
      name: "Nut",
      spec: null,
      unit: "pcs",
      quantity: 0,
      minQty: 5,
      minQtyInForce: 5,
      state: "out",
      supplier: {
        supplier,
        productName: null,
        productCode: null,
        url: "https://shop.example.com/nut",
        packQty: null,
      },
      packQty: null,
      packsToBuy: null,
    });
    const { english, danish } = bothWays(() =>
      shoppingList([line("Z Fasteners"), line("Aa Fasteners")]),
    );
    expect(english.indexOf("Aa Fasteners")).toBeLessThan(
      english.indexOf("Z Fasteners"),
    );
    expect(danish).toBe(english);
  });

  it("the typed categories of the category row", () => {
    const fact = (id: string, category: string): CategoryFact => ({
      id,
      code: null,
      kind: "part",
      name: "Thing",
      spec: null,
      material: null,
      category,
      quantity: 10,
      minQty: null,
      size: null,
      state: stockState(10, null),
    });
    const facts = [fact("1", "Z tools"), fact("2", "Aa tools")];
    const { english, danish } = bothWays(() =>
      categoryChips(categoryIndex(facts), facts, {
        filter: "all",
        size: null,
        chosen: null,
      }).map((chip) => chip.label),
    );
    expect(english).toEqual(["Aa tools", "Z tools"]);
    expect(danish).toEqual(english);
  });

  it("the box a tie of boxes is named for, in a variant table", () => {
    const member = (name: string, step: string, box: string): TableMember => ({
      id: name,
      code: null,
      kind: "part",
      name,
      spec: null,
      material: null,
      pictureChoice: null,
      quantity: 10,
      minQty: null,
      state: stockState(10, null),
      place: { step, box, spoken: `${box} / ${step}` },
      placeCount: 1,
    });
    const { english, danish } = bothWays(
      () =>
        buildTables(
          [
            member("Wago 221-412", "A1", "Z box"),
            member("Wago 221-413", "B1", "Aa box"),
          ],
          { narrowed: false, elsewhere: new Set<string>() },
        )[0]?.majorityBox,
    );
    expect(english).toBe("Aa box");
    expect(danish).toBe(english);
  });

  it("the box an item run suggests when two boxes tie", () => {
    const siblings = [
      { boxId: "b1", boxName: "Z box" },
      { boxId: "b2", boxName: "Aa box" },
    ];
    const { english, danish } = bothWays(() => suggestBox(siblings));
    expect(english).toBe("b2");
    expect(danish).toBe(english);
  });
});
