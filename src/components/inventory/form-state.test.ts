import { describe, expect, it } from "vitest";
import { emptyForm, formFromItem } from "./form-defaults";
import {
  bagLabelQty,
  errorState,
  FORM_FIELDS,
  fillFromMatch,
  readForm,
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
});
