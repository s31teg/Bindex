import { describe, expect, it } from "vitest";
import { addressValue } from "./address-choice";
import { findCompartment } from "./model";

describe("addressValue", () => {
  it("is what the query names", () => {
    expect(addressValue("?cell=A1", "cell")).toBe("A1");
    expect(addressValue("?cell=K81ZDD&hidden=X", "cell")).toBe("K81ZDD");
    expect(addressValue("?bin=Bin%201", "bin")).toBe("Bin 1");
  });

  it("is null when the address names none", () => {
    expect(addressValue("", "cell")).toBeNull();
    expect(addressValue("?", "cell")).toBeNull();
    expect(addressValue("?cell=", "cell")).toBeNull();
    expect(addressValue("?cell=%20", "cell")).toBeNull();
    expect(addressValue("?bin=B1", "cell")).toBeNull();
  });

  it("takes the first one, as the server does", () => {
    expect(addressValue("?cell=A1&cell=B2", "cell")).toBe("A1");
  });

  it("picks the compartment with findCompartment, none for a name the box does not have", () => {
    const all = [
      { id: "id-A1", code: "K81ZDD", name: "A1" },
      { id: "id-B2", code: "Q2X7LM", name: "B2" },
    ];
    const named = (search: string) =>
      findCompartment(all, addressValue(search, "cell"))?.id ?? null;
    expect(named("?cell=Q2X7LM")).toBe("id-B2");
    expect(named("?cell=a1")).toBe("id-A1");
    expect(named("")).toBeNull();
    expect(named("?cell=ZZ")).toBeNull();
  });
});
