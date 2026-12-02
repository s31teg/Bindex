import { describe, expect, it } from "vitest";
import { emptyForm, formFromItem } from "./form-defaults";
import {
  bagLabelQty,
  errorState,
  FORM_FIELDS,
  fillFromMatch,
  matchFilledAfter,
  readForm,
  startQuantityFromMatch,
} from "./form-state";

describe("readForm", () => {
  it("reads every field, empty when the browser left it out", () => {
    const data = new FormData();
    data.set("name", "Hex nut");
    const values = readForm(data);
    expect(Object.keys(values).sort()).toEqual([...FORM_FIELDS].sort());
    expect(values.name).toBe("Hex nut");
    expect(values.spec).toBe("");
  });

  it("ends with the picture field, which is empty unless the browser posted it", () => {
    expect(FORM_FIELDS[FORM_FIELDS.length - 1]).toBe("picture");
    expect(readForm(new FormData()).picture).toBe("");
    const data = new FormData();
    data.set("picture", "automatic");
    expect(readForm(data).picture).toBe("automatic");
  });

  it("ignores a file posted under a field name", () => {
    const data = new FormData();
    data.set("name", new File(["x"], "x.txt"));
    expect(readForm(data).name).toBe("");
  });
});

describe("errorState", () => {
  it("places a message beside its field", () => {
    const state = errorState(
      { message: "Invalid", fields: { name: "Enter a name." } },
      emptyForm("part"),
    );
    expect(state).toMatchObject({
      status: "error",
      message: null,
      fields: { name: "Enter a name." },
    });
  });

  it("keeps a message for the whole form when no field owns it", () => {
    const state = errorState({ message: "Could not save" }, emptyForm("part"));
    expect(state).toMatchObject({ message: "Could not save", fields: {} });
  });

  it("drops a path that is not a field of the form", () => {
    const state = errorState(
      { message: "Invalid", fields: { elsewhere: "x" } },
      emptyForm("part"),
    );
    expect(state).toMatchObject({ message: "Invalid", fields: {} });
  });
});

describe("emptyForm and formFromItem", () => {
  it("starts a tool with one and a part with none", () => {
    expect(emptyForm("tool").quantity).toBe("1");
    expect(emptyForm("part").quantity).toBe("0");
    expect(emptyForm("tool").kind).toBe("tool");
  });

  it("fills the form from an item, bag and store link included", () => {
    const values = formFromItem({
      id: "abc",
      kind: "part",
      name: "Heat-set insert",
      spec: "M3×5×4",
      material: "Brass",
      category: null,
      minQty: 20,
      notes: null,
      labelQty: 20,
      locationId: "loc",
      link: {
        url: "https://store.example.com/p/ab012",
        supplier: "Bambu Lab",
        productName: null,
        productCode: "AB012",
        packQty: 20,
      },
    });
    expect(values).toMatchObject({
      itemId: "abc",
      name: "Heat-set insert",
      minQty: "20",
      bagged: "on",
      labelQty: "20",
      locationId: "loc",
      supplierUrl: "https://store.example.com/p/ab012",
      productCode: "AB012",
      packQty: "20",
      category: "",
    });
  });
});

describe("bagLabelQty", () => {
  it("follows the starting quantity until the person types a number", () => {
    expect(bagLabelQty("", false, 100)).toBe("100");
    expect(bagLabelQty("100", false, 40)).toBe("40");
  });

  it("keeps what the person typed", () => {
    expect(bagLabelQty("20", true, 100)).toBe("20");
  });

  it("leaves the field empty when nothing is being added", () => {
    expect(bagLabelQty("", false, 0)).toBe("");
  });
});

describe("fillFromMatch", () => {
  const line = "M4x10 BHCS Machine Screw (10PCS) - AA175";
  const none = { name: "", spec: "", material: "" };

  it("fills an empty name and spec from the matched wording, the spec as the field shows it", () => {
    expect(fillFromMatch(none, line)).toEqual({
      name: "BHCS Machine Screw",
      spec: "M4×10",
    });
  });

  it("never replaces typed text", () => {
    expect(fillFromMatch({ ...none, name: "Screws" }, line)).toEqual({
      spec: "M4×10",
    });
    expect(
      fillFromMatch({ name: "Screws", spec: "M4", material: "" }, line),
    ).toEqual({});
  });

  it("fills nothing when the match has no wording", () => {
    expect(fillFromMatch(none, "")).toEqual({});
  });

  describe("a second Find", () => {
    const second =
      "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012";

    it("replaces the name and spec the last Find wrote", () => {
      const first = fillFromMatch(none, line);
      const now = {
        name: first.name ?? "",
        spec: first.spec ?? "",
        material: "",
      };
      expect(fillFromMatch(now, second, first)).toEqual({
        name: "Brass Heat-Insert Nut",
        spec: "M3×5×4",
      });
    });

    it("keeps what was typed over what the last Find wrote", () => {
      const first = fillFromMatch(none, line);
      expect(
        fillFromMatch(
          { name: "Black screws", spec: first.spec ?? "", material: "" },
          second,
          first,
        ),
      ).toEqual({ spec: "M3×5×4" });
      expect(
        fillFromMatch(
          { name: first.name ?? "", spec: "M4", material: "" },
          second,
          first,
        ),
      ).toEqual({ name: "Brass Heat-Insert Nut" });
    });

    it("leaves text alone when no Find has written anything", () => {
      expect(
        fillFromMatch(
          { name: "BHCS Machine Screw", spec: "M4×10", material: "" },
          second,
        ),
      ).toEqual({});
    });

    it("remembers what the match wrote, and what it still owns", () => {
      const first = fillFromMatch(none, line);
      const filled = matchFilledAfter(none, first, {});
      expect(filled).toEqual({ name: "BHCS Machine Screw", spec: "M4×10" });
      // The owner typed a new name: the match no longer owns it.
      expect(
        matchFilledAfter({ name: "Black screws", spec: "M4×10" }, {}, filled),
      ).toEqual({ spec: "M4×10" });
      // M4x10 and M4×10 are one spec.
      expect(matchFilledAfter({ name: "", spec: "M4x10" }, {}, filled)).toEqual(
        { spec: "M4×10" },
      );
    });
  });
});

describe("startQuantityFromMatch", () => {
  it("starts the quantity at the pack size when nothing was counted", () => {
    expect(startQuantityFromMatch(0, "10")).toBe(10);
    expect(startQuantityFromMatch(0, " 250 ")).toBe(250);
  });

  it("keeps a quantity the person set, and ignores a pack size that is not a count", () => {
    expect(startQuantityFromMatch(5, "10")).toBeNull();
    expect(startQuantityFromMatch(0, "")).toBeNull();
    expect(startQuantityFromMatch(0, "0")).toBeNull();
    expect(startQuantityFromMatch(0, "ten")).toBeNull();
    expect(startQuantityFromMatch(0, "1.5")).toBeNull();
    expect(startQuantityFromMatch(0, "99999999")).toBeNull();
  });
});
