import { describe, expect, it } from "vitest";
import { NO_CATEGORY } from "./category";
import {
  applyChoice,
  type CategoryFact,
  categoryChips,
  categoryIndex,
  chipText,
  countLine,
  factsOfKind,
  sizeCounts,
  sourcesOf,
  stateCounts,
} from "./category-chips";
import { threadSize } from "./spec";
import { stockState } from "./stock-state";

let counter = 0;
/** A fact; the state and the size follow from the quantity, minimum and spec as the database says. */
function fact(
  name: string,
  extra: Partial<
    Omit<CategoryFact, "state" | "size" | "id"> & { id: string }
  > = {},
): CategoryFact {
  const quantity = extra.quantity ?? 10;
  const minQty = extra.minQty ?? null;
  const spec = extra.spec ?? null;
  return {
    id: extra.id ?? `id-${++counter}`,
    code: null,
    kind: "part",
    name,
    spec,
    material: null,
    category: null,
    minQty,
    ...extra,
    quantity,
    size: threadSize(spec),
    state: stockState(quantity, minQty),
  };
}

const owner = () => [
  fact("BHCS Machine Screw", { spec: "M3×12" }),
  fact("SHCS Machine Screw", { spec: "M3×12", quantity: 0 }),
  fact("FHCS Machine Screw", { spec: "M4×10", quantity: 3, minQty: 5 }),
  fact("Hex Nut", { spec: "M3" }),
  fact("Soldering iron", { kind: "tool" }),
  fact("Widget"),
  fact("Bracket", { category: "Brackets" }),
  fact("Bracket B", { category: "Brackets" }),
  fact("Bracket C", { category: "Bracket" }),
  fact("Box", { category: "Printer parts" }),
  fact("Spare insert", { category: "Inserts" }),
];

describe("the category index", () => {
  it("chips in the fixed order, typed A to Z, No category last", () => {
    const facts = [
      fact("Zeta thing", { category: "Zeta" }),
      fact("Widget"),
      fact("Wago 221-413"),
      fact("Alpha thing", { category: "alpha" }),
      fact("Hex Nut", { spec: "M3" }),
      fact("BHCS Machine Screw", { spec: "M3×12" }),
      fact("Ferrule", { spec: "0.75 mm²" }),
    ];
    const index = categoryIndex(facts);
    const chips = categoryChips(index, facts, {
      filter: "all",
      size: null,
      chosen: null,
    });
    expect(chips.map((c) => c.key)).toEqual([
      "machine-screw",
      "nut",
      "lever-connector",
      "ferrule",
      "alpha",
      "zeta",
      NO_CATEGORY,
    ]);
    expect(chips.map((c) => c.label)).toEqual([
      "Machine screws",
      "Nuts",
      "Lever connectors",
      "Ferrules",
      "alpha",
      "Zeta",
      "No category",
    ]);
    expect(chips.every((c) => c.count === 1)).toBe(true);
  });

  it("counts follow the tab and the size, not the category", () => {
    const facts = owner();
    const index = categoryIndex(facts);
    const all = categoryChips(index, facts, {
      filter: "all",
      size: null,
      chosen: "machine-screw",
    });
    expect(all.find((c) => c.key === "machine-screw")?.count).toBe(3);
    const m3 = categoryChips(index, facts, {
      filter: "all",
      size: "M3",
      chosen: "machine-screw",
    });
    expect(m3.find((c) => c.key === "machine-screw")?.count).toBe(2);
    expect(m3.find((c) => c.key === "nut")?.count).toBe(1);
    const out = categoryChips(index, facts, {
      filter: "out",
      size: null,
      chosen: null,
    });
    expect(out.map((c) => [c.key, c.count])).toEqual([["machine-screw", 1]]);
    const tools = categoryChips(index, facts, {
      filter: "tools",
      size: null,
      chosen: null,
    });
    expect(tools).toEqual([]);
  });

  it("the chosen category stays with 0, an unknown one labelled with its key", () => {
    const facts = owner();
    const index = categoryIndex(facts);
    const low = categoryChips(index, facts, {
      filter: "low",
      size: null,
      chosen: "nut",
    });
    expect(low.map((c) => [c.key, c.count])).toEqual([
      ["machine-screw", 1],
      ["nut", 0],
    ]);
    const unknown = categoryChips(index, facts, {
      filter: "low",
      size: null,
      chosen: "no-such-thing",
    });
    expect(unknown.at(-1)).toEqual({
      key: "no-such-thing",
      label: "no-such-thing",
      count: 0,
    });
    // A chosen typed category that a search hid is named by the spelling given, never by its key.
    const named = categoryChips(index, facts, {
      filter: "low",
      size: null,
      chosen: "spring",
      chosenLabel: "Springs",
    });
    expect(named.at(-1)).toEqual({ key: "spring", label: "Springs", count: 0 });
    const none = categoryChips(index, facts, {
      filter: "low",
      size: null,
      chosen: NO_CATEGORY,
    });
    expect(none.at(-1)).toEqual({
      key: NO_CATEGORY,
      label: "No category",
      count: 0,
    });
  });

  it("spellings of one typed category are one chip labelled with the most common one", () => {
    const facts = owner();
    const index = categoryIndex(facts);
    // "Brackets" twice and "Bracket" once: one key, labelled with the common spelling.
    expect(index.members("bracket")).toHaveLength(3);
    expect(index.label("bracket")).toBe("Brackets");
    expect(index.sources("bracket")).toEqual({ typed: 3, read: 0 });
    const chips = categoryChips(index, facts, {
      filter: "all",
      size: null,
      chosen: null,
    });
    expect(chips.filter((c) => c.key === "bracket")).toEqual([
      { key: "bracket", label: "Brackets", count: 3 },
    ]);
    // A tie goes to the first by localeCompare.
    const tie = categoryIndex([
      fact("A", { category: "Pots" }),
      fact("B", { category: "pot" }),
    ]);
    // On a tie the capitalised spelling is the one the owner wrote as a name.
    expect(tie.label("pot")).toBe("Pots");
    const lowerTie = categoryIndex([
      fact("A", { category: "springs" }),
      fact("B", { category: "Springs" }),
    ]);
    expect(lowerTie.label("spring")).toBe("Springs");
    expect(tie.label("nothing")).toBeNull();
    expect(tie.label("nut")).toBe("Nuts");
  });

  it("the row is hidden when nothing has a category and none is chosen", () => {
    const facts = [fact("Widget"), fact("Thing", { kind: "tool" })];
    const index = categoryIndex(facts);
    expect(
      categoryChips(index, facts, { filter: "all", size: null, chosen: null }),
    ).toEqual([]);
    const chosen = categoryChips(index, facts, {
      filter: "all",
      size: null,
      chosen: "nut",
    });
    expect(chosen.map((c) => c.key)).toEqual(["nut", NO_CATEGORY]);
    expect(
      categoryChips(categoryIndex([]), [], {
        filter: "all",
        size: null,
        chosen: null,
      }),
    ).toEqual([]);
  });

  it("No category has every member without one", () => {
    const facts = owner();
    const index = categoryIndex(facts);
    const none = index.members(NO_CATEGORY);
    const names = facts.filter((f) => none.includes(f.id)).map((f) => f.name);
    expect(names).toEqual(["Soldering iron", "Widget"]);
    for (const f of facts) {
      expect(index.shown(f.id) === null).toBe(none.includes(f.id));
    }
    expect(index.sources(NO_CATEGORY)).toEqual({ typed: 0, read: 0 });
    expect(index.shown("missing")).toBeNull();
  });

  it("members are in facts order and keep the read and typed apart", () => {
    const facts = owner();
    const index = categoryIndex(facts);
    expect(index.members("insert")).toHaveLength(1);
    expect(index.sources("insert")).toEqual({ typed: 1, read: 0 });
    expect(index.members("machine-screw")).toEqual(
      facts.slice(0, 3).map((f) => f.id),
    );
    expect(index.sources("machine-screw")).toEqual({ typed: 0, read: 3 });
    expect(index.members("nothing")).toEqual([]);
  });

  it("factsOfKind ignores a typed category", () => {
    const facts = [
      fact("BHCS Machine Screw", { spec: "M3×12", category: "Voron" }),
      fact("SHCS Machine Screw", { spec: "M3×12" }),
      fact("Hex Nut", { spec: "M3" }),
      fact("Socket cap screw", { kind: "tool", spec: "M3×10" }),
    ];
    expect(factsOfKind(facts, "machine-screw").map((f) => f.name)).toEqual([
      "BHCS Machine Screw",
      "SHCS Machine Screw",
    ]);
    expect(factsOfKind(facts, "washer")).toEqual([]);
  });

  it("a long typed label is cut at 24 characters in the string", () => {
    expect(chipText("Machine screws")).toBe("Machine screws");
    expect(chipText("a".repeat(24))).toBe("a".repeat(24));
    expect(chipText("a".repeat(25))).toBe(`${"a".repeat(23)}…`);
    expect(chipText("😀".repeat(30))).toBe(`${"😀".repeat(23)}…`);
  });

  it("stateCounts and sizeCounts agree with stockState and the size chips' order", () => {
    const facts = [
      fact("A", { spec: "M10×30" }),
      fact("B", { spec: "M3×8", quantity: 0 }),
      fact("C", { spec: "M2.5×6", quantity: 2, minQty: 5 }),
      fact("D", { spec: "M3" }),
      fact("E", { spec: "608-2RS", quantity: 1, minQty: 1 }),
    ];
    expect(stateCounts(facts)).toEqual({ low: 2, out: 1 });
    expect(sizeCounts(facts)).toEqual([
      { size: "M2.5", count: 1 },
      { size: "M3", count: 2 },
      { size: "M10", count: 1 },
    ]);
    expect(facts.map((f) => f.state)).toEqual([
      "ok",
      "out",
      "low",
      "ok",
      "low",
    ]);
  });

  it("applies the tab and the size", () => {
    const facts = owner();
    expect(applyChoice(facts, { filter: "all", size: null })).toHaveLength(
      facts.length,
    );
    expect(
      applyChoice(facts, { filter: "tools", size: null }).map((f) => f.name),
    ).toEqual(["Soldering iron"]);
    expect(applyChoice(facts, { filter: "parts", size: "M3" })).toHaveLength(3);
    expect(
      applyChoice(facts, { filter: "low", size: null }).map((f) => f.name),
    ).toEqual(["FHCS Machine Screw"]);
    expect(
      applyChoice(facts, { filter: "out", size: null }).map((f) => f.name),
    ).toEqual(["SHCS Machine Screw"]);
  });
});

describe("countLine", () => {
  it("says typed, read, both and one item", () => {
    expect(
      countLine("Machine screws", "machine-screw", { typed: 0, read: 19 }, 19),
    ).toBe("19 items in Machine screws, grouped by their names and sizes.");
    expect(countLine("Brackets", "bracket", { typed: 4, read: 0 }, 4)).toBe(
      "4 items in Brackets, typed on each item.",
    );
    expect(countLine("Inserts", "insert", { typed: 1, read: 2 }, 3)).toBe(
      "3 items in Inserts: 1 typed, 2 read from their names and sizes.",
    );
    // The boundary between one read item and several: 2 typed and 1 read is mixed.
    expect(countLine("Inserts", "insert", { typed: 2, read: 1 }, 3)).toBe(
      "3 items in Inserts: 2 typed, 1 read from their names and sizes.",
    );
    expect(countLine("Nuts", "nut", { typed: 0, read: 1 }, 1)).toBe(
      "1 item in Nuts, grouped by its name and size.",
    );
    expect(countLine("Brackets", "bracket", { typed: 1, read: 0 }, 1)).toBe(
      "1 item in Brackets, typed on it.",
    );
    expect(
      countLine("No category", NO_CATEGORY, { typed: 0, read: 0 }, 40),
    ).toBe(
      "40 items with no category. Bindex cannot group these by their names. Type a category on an item to group it.",
    );
    expect(
      countLine("No category", NO_CATEGORY, { typed: 0, read: 0 }, 1),
    ).toBe(
      "1 item with no category. Bindex cannot group these by their names. Type a category on an item to group it.",
    );
  });

  it("takes its sources from the items in the view", () => {
    const facts = owner();
    const index = categoryIndex(facts);
    const view = applyChoice(
      facts.filter((f) => index.members("machine-screw").includes(f.id)),
      { filter: "all", size: "M3" },
    );
    expect(sourcesOf(index, view)).toEqual({ typed: 0, read: 2 });
    expect(sourcesOf(index, facts)).toEqual({ typed: 5, read: 4 });
  });
});
