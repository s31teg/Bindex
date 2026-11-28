import { describe, expect, it } from "vitest";
import { partLabel, placeLabel, toolLabel } from "./data";

describe("partLabel", () => {
  it("is spec, name, material, upper-cased, with no quantity by default", () => {
    expect(
      partLabel({ spec: "M3×5×4", name: "Heat-set insert", material: "Brass" }),
    ).toEqual({
      kind: "part",
      lines: ["M3×5×4", "HEAT-SET INSERT", "BRASS"],
    });
  });

  it("appends the quantity with two spaces only when labelQty is set", () => {
    const base = { spec: "M3×5×4", name: "Insert", material: "Brass" };
    expect(partLabel({ ...base, labelQty: 20 }).lines[2]).toBe("BRASS  20 PCS");
    expect(partLabel({ ...base, labelQty: null }).lines[2]).toBe("BRASS");
    expect(partLabel({ ...base, labelQty: undefined }).lines[2]).toBe("BRASS");
    expect(partLabel({ ...base }).lines[2]).toBe("BRASS");
  });

  it("states a quantity of 1, but treats 0 as not set", () => {
    expect(
      partLabel({ name: "X", material: "Brass", labelQty: 1 }).lines[2],
    ).toBe("BRASS  1 PCS");
    expect(
      partLabel({ name: "X", material: "Brass", labelQty: 0 }).lines[2],
    ).toBe("BRASS");
  });

  it("puts the quantity alone on the line when there is no material", () => {
    expect(partLabel({ name: "X", labelQty: 20 }).lines[2]).toBe("20 PCS");
    expect(partLabel({ name: "X", material: "  " }).lines[2]).toBe("");
  });

  it("promotes the name to the hero line when there is no spec", () => {
    expect(
      partLabel({ spec: null, name: "Zip ties", material: "Nylon" }).lines,
    ).toEqual(["ZIP TIES", "", "NYLON"]);
    expect(partLabel({ spec: "   ", name: "Zip ties" }).lines[0]).toBe(
      "ZIP TIES",
    );
  });

  it("keeps the micro sign lower case", () => {
    expect(partLabel({ spec: "10µF", name: "Capacitor" }).lines[0]).toBe(
      "10µF",
    );
  });
});

describe("placeLabel", () => {
  it("is name, path tail and kind text", () => {
    expect(
      placeLabel({
        name: "Box 03",
        pathTail: "Office / Shelf A",
        kindText: "Organiser 6×4",
      }),
    ).toEqual({
      kind: "place",
      lines: ["BOX 03", "OFFICE / SHELF A", "ORGANISER 6×4"],
    });
  });

  it("tolerates missing lines", () => {
    expect(placeLabel({ name: "Garage" }).lines).toEqual(["GARAGE", "", ""]);
  });
});

describe("toolLabel", () => {
  it("wraps the name onto two lines at a word boundary", () => {
    expect(
      toolLabel({ name: "2.5 mm hex driver", meta: "Hex drivers" }),
    ).toEqual({
      kind: "tool",
      lines: ["2.5 MM HEX", "DRIVER", "HEX DRIVERS"],
    });
  });

  it("lets the name flow onto the third line when there is nothing else for it", () => {
    expect(toolLabel({ name: "Digital calipers 150 mm" }).lines).toEqual([
      "DIGITAL",
      "CALIPERS",
      "150 MM",
    ]);
    expect(toolLabel({ name: "2.5 mm hex driver" }).lines).toEqual([
      "2.5 MM HEX",
      "DRIVER",
      "",
    ]);
  });

  it("keeps the third line for the brand, category or size when there is one", () => {
    expect(
      toolLabel({ name: "Digital calipers", meta: "150 mm" }).lines,
    ).toEqual(["DIGITAL", "CALIPERS", "150 MM"]);
  });

  it("uses one line for a short name", () => {
    expect(toolLabel({ name: "Hammer" }).lines).toEqual(["HAMMER", "", ""]);
  });
});
