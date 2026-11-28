import { describe, expect, it } from "vitest";
import { noneMessage } from "@/components/intake/store-find";
import { findView, valuesFromOption } from "./supplier-link-find";

const option = {
  productName: "Round Threaded Brass Heat-Insert Nut",
  name: "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
  variantId: "41000000000004",
  url: "https://uk.store.example.com/products/nut?id=41000000000004",
  productCode: "AB012",
  packQty: 20,
  imageUrl: null,
};

describe("what the store-link form does with the answer", () => {
  it("fills every field from one product, for the owner to check", () => {
    const view = findView({
      status: "found",
      source: "store",
      fields: {
        supplier: "Bambu Lab",
        productName: "Brass nut - AB012",
        productCode: "AB012",
        packQty: 20,
        url: "https://uk.store.example.com/p?id=1",
      },
    });
    expect(view.fill).toEqual({
      supplier: "Bambu Lab",
      productName: "Brass nut - AB012",
      productCode: "AB012",
      packQty: "20",
      url: "https://uk.store.example.com/p?id=1",
    });
    expect(view.message.text).toBe("Found it. Check the details, then Save.");
  });

  it("offers several variants and fills nothing until one is picked", () => {
    const view = findView({
      status: "choose",
      supplier: "Bambu Lab",
      options: [option],
    });
    expect(view.fill).toBeUndefined();
    expect(view.options).toEqual({ supplier: "Bambu Lab", list: [option] });
    expect(view.message.text).toBe(
      "The page lists several variants. Choose yours.",
    );
    expect(valuesFromOption("Bambu Lab", option)).toEqual({
      supplier: "Bambu Lab",
      productName: option.name,
      productCode: "AB012",
      packQty: "20",
      url: option.url,
    });
  });

  it("says the products fit when the variants come from more than one page", () => {
    const view = findView({
      status: "choose",
      supplier: "Bambu Lab",
      options: [
        option,
        { ...option, url: "https://uk.store.example.com/p?id=9" },
      ],
      pages: 2,
    });
    expect(view.message.text).toBe("These store products fit. Choose yours.");
    // The list is the service's order, untouched.
    expect(view.options?.list.map((o) => o.url)).toEqual([
      option.url,
      "https://uk.store.example.com/p?id=9",
    ]);
  });

  it("puts an address on another site in the address field, as it is", () => {
    const view = findView({
      status: "found",
      source: "other-site",
      fields: {
        supplier: "shop.example.net",
        productName: null,
        productCode: null,
        packQty: null,
        url: "https://shop.example.net/item/insert",
      },
    });
    expect(view.fill).toEqual({
      supplier: "shop.example.net",
      productName: "",
      productCode: "",
      packQty: "",
      url: "https://shop.example.net/item/insert",
    });
    expect(view.message.text).toMatch(/^Not the Bambu store/);
  });

  it("says a store page without details gives only its address", () => {
    const view = findView({
      status: "found",
      source: "page-only",
      fields: {
        supplier: "Bambu Lab",
        productName: null,
        productCode: null,
        packQty: null,
        url: "https://uk.store.example.com/p",
      },
    });
    expect(view.fill?.url).toBe("https://uk.store.example.com/p");
    expect(view.message.text).toBe(
      "No product details on that page. The address is filled in.",
    );
  });

  it.each([
    "name_needed",
    "no_candidates",
    "index_empty",
    "store_unreachable",
  ] as const)("says the same sentence as the draft for %s, and fills nothing", (reason) => {
    const view = findView({ status: "none", reason });
    expect(view.fill).toBeUndefined();
    expect(view.options).toBeUndefined();
    expect(view.message).toEqual({ tone: "info", text: noneMessage(reason) });
  });

  it("leaves a product with no pack size or name blank, not 'null'", () => {
    const values = valuesFromOption("Shop", {
      ...option,
      name: "",
      productName: null,
      productCode: null,
      packQty: null,
    });
    expect(values).toMatchObject({
      productName: "",
      productCode: "",
      packQty: "",
    });
  });
});
