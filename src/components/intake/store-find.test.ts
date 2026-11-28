import { describe, expect, it, vi } from "vitest";
import { toSnapshot, variantOptions } from "./snapshot";
import {
  FIND_BUTTON,
  FIND_HELP,
  FIND_LABEL,
  isPastedAddress,
  type LookUpData,
  lookUpResultFrom,
  type NoneReason,
  noneMessage,
  settleLookUp,
  variantsMessage,
} from "./store-find";

describe("the Find field's words", () => {
  it("names the field, helps and labels the button as the design says", () => {
    expect(FIND_LABEL).toBe("Product link, code or name");
    expect(FIND_HELP).toBe(
      "Type the code printed on the bag (for example AB012), or paste the product page.",
    );
    expect(FIND_BUTTON).toBe("Find");
  });

  it.each<[NoneReason, string]>([
    [
      "name_needed",
      "Type the product's name as well, or fill in the Name above, so Bindex knows where to look.",
    ],
    [
      "no_candidates",
      "No store product looks like that. Try the name as printed on the bag, or paste the product link.",
    ],
    [
      "index_empty",
      "The store's product list has not been loaded yet. Try again in a moment, or paste the product link.",
    ],
    [
      "store_unreachable",
      "The store could not be reached. Check the connection and try again, or paste the product link.",
    ],
  ])("says one sentence for %s", (reason, sentence) => {
    expect(noneMessage(reason)).toBe(sentence);
  });

  it("always has a sentence, even for a reason it does not know", () => {
    expect(noneMessage("no_data")).not.toBe("");
    expect(noneMessage("something_new")).toBe(noneMessage("no_candidates"));
  });

  it("looks up a pasted address at once and nothing else", () => {
    expect(isPastedAddress("https://store.example.com/p/a")).toBe(true);
    expect(isPastedAddress("  HTTP://store.example.com/p/a ")).toBe(true);
    expect(isPastedAddress("AB012")).toBe(false);
    expect(isPastedAddress("Heat-set insert M3x5x4")).toBe(false);
  });
});

describe("what the supplier card does with a result", () => {
  it("keeps the field and says why when nothing was found", () => {
    const update = settleLookUp({ none: "name_needed" });
    expect(update).toMatchObject({
      none: noneMessage("name_needed"),
      error: null,
      finished: false,
    });
    // The offered variants are left alone.
    expect(update.options).toBeUndefined();
  });

  it("shows an error and keeps the field", () => {
    expect(settleLookUp({ error: "Nope." })).toMatchObject({
      error: "Nope.",
      none: null,
      finished: false,
    });
  });

  it("says the page lists variants for one page, and that products fit for several", () => {
    expect(variantsMessage(1)).toBe(
      "The page lists several variants. Choose yours.",
    );
    expect(variantsMessage(0)).toBe(variantsMessage(1));
    expect(variantsMessage(2)).toBe("These store products fit. Choose yours.");
    expect(variantsMessage(3)).toBe(variantsMessage(2));
  });

  it("carries how many pages the variants come from, one when unsaid", () => {
    expect(settleLookUp({ options: [], pages: 3 })).toMatchObject({
      pages: 3,
    });
    expect(settleLookUp({ options: [] })).toMatchObject({ pages: 1 });
  });

  it("keeps the service's order of the variants, page after page", () => {
    const variant = (code: string) => ({
      name: `Nut ${code}`,
      variantId: code,
      url: `https://store.example.com/p/${code}`,
      productCode: code,
      packQty: 20,
    });
    const options = variantOptions([
      {
        productName: "First",
        imageUrl: null,
        variants: [variant("Z9"), variant("A1")],
      },
      { productName: "Second", imageUrl: null, variants: [variant("M5")] },
    ]);
    expect(options.map((o) => o.productCode)).toEqual(["Z9", "A1", "M5"]);
    expect(options.map((o) => o.productName)).toEqual([
      "First",
      "First",
      "Second",
    ]);
  });

  it("offers variants without closing", () => {
    const options = variantOptions([
      {
        productName: "Nut",
        imageUrl: null,
        variants: [
          {
            name: "M3 - AB012",
            variantId: "2",
            url: "u",
            productCode: "AB012",
            packQty: 20,
          },
        ],
      },
    ]);
    expect(settleLookUp({ options })).toMatchObject({
      options,
      finished: false,
    });
  });

  it("closes and empties the field when a product was applied, keeping a notice", () => {
    expect(settleLookUp({ notice: "Kept." })).toMatchObject({
      notice: "Kept.",
      options: null,
      finished: true,
    });
    expect(settleLookUp({})).toMatchObject({ notice: null, finished: true });
  });
});

describe("the handler's answer, read by the screen", () => {
  type Draft = { id: string };
  const draft: Draft = { id: "d" };

  it("applies the draft of an applied product and says nothing", () => {
    const apply = vi.fn();
    const data: LookUpData<Draft> = { status: "applied", snapshot: draft };
    expect(lookUpResultFrom(data, apply)).toEqual({});
    expect(apply).toHaveBeenCalledWith(draft);
  });

  it("keeps a link on another site, and says so", () => {
    const apply = vi.fn();
    const result = lookUpResultFrom(
      { status: "link-only", reason: "other-site", snapshot: draft },
      apply,
    );
    expect(result.notice).toBe(
      "Not the Bambu store: kept as a plain reorder link.",
    );
    expect(apply).toHaveBeenCalledWith(draft);
  });

  it("keeps a page that names no product as a plain link", () => {
    const result = lookUpResultFrom(
      { status: "link-only", reason: "no-data", snapshot: draft },
      () => {},
    );
    expect(result.notice).toBe(
      "No product details on that page. The link is kept as it is.",
    );
  });

  it("hands variants back to choose from without touching the draft", () => {
    const apply = vi.fn();
    const result = lookUpResultFrom(
      { status: "choose", options: [], pages: 3 },
      apply,
    );
    expect(result).toEqual({ options: [], pages: 3 });
    expect(apply).not.toHaveBeenCalled();
  });

  it("answers none with its reason and leaves the draft as typed", () => {
    const apply = vi.fn();
    for (const reason of [
      "name_needed",
      "no_candidates",
      "index_empty",
      "store_unreachable",
    ] as const) {
      expect(
        lookUpResultFrom({ status: "none", reason, snapshot: draft }, apply),
      ).toEqual({ none: reason });
    }
    expect(apply).not.toHaveBeenCalled();
  });
});

describe("variant pictures", () => {
  const choice = (variantImage: string | null | undefined) => ({
    productName: "Nut",
    imageUrl: "https://cdn.example.net/product.png",
    variants: [
      {
        name: "M3 - AB012",
        variantId: "2",
        url: "u",
        productCode: "AB012",
        packQty: 20,
        imageUrl: variantImage,
      },
    ],
  });

  it("carries the variant's own picture when it has one", () => {
    expect(
      variantOptions([choice("https://cdn.example.net/variant.png")])[0]
        ?.imageUrl,
    ).toBe("https://cdn.example.net/variant.png");
  });

  it("falls back to the product's picture, and to none", () => {
    expect(variantOptions([choice(null)])[0]?.imageUrl).toBe(
      "https://cdn.example.net/product.png",
    );
    expect(variantOptions([choice(undefined)])[0]?.imageUrl).toBe(
      "https://cdn.example.net/product.png",
    );
    expect(
      variantOptions([{ ...choice(null), imageUrl: null }])[0]?.imageUrl,
    ).toBeNull();
  });

  it("reaches the draft's snapshot through a reading's store choices", () => {
    const snapshot = toSnapshot({
      id: "i",
      draft: {
        kind: "part",
        name: null,
        spec: null,
        material: null,
        category: null,
        quantity: null,
        minQty: null,
        labelQty: null,
        locationId: null,
        supplier: null,
      },
      photos: [],
      extraction: {
        status: "done",
        error: null,
        result: {
          store: {
            status: "choose",
            choices: [choice("https://cdn.example.net/variant.png")],
          },
        },
      },
    });
    expect(
      snapshot.extraction.store?.status === "choose" &&
        snapshot.extraction.store.options[0]?.imageUrl,
    ).toBe("https://cdn.example.net/variant.png");
  });

  it("counts the pages the store's choices come from", () => {
    const snapshot = toSnapshot({
      id: "i1",
      draft: {
        kind: "part",
        name: null,
        spec: null,
        material: null,
        category: null,
        quantity: null,
        minQty: null,
        labelQty: null,
        locationId: null,
        supplier: null,
      },
      photos: [],
      extraction: {
        status: "done",
        error: null,
        result: {
          store: {
            status: "choose",
            choices: [
              choice("https://cdn.example.net/a.png"),
              choice("https://cdn.example.net/b.png"),
              choice(null),
            ],
          },
        },
      },
    });
    expect(
      snapshot.extraction.store?.status === "choose" &&
        snapshot.extraction.store.pages,
    ).toBe(3);
  });
});
