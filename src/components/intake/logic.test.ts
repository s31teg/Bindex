import { describe, expect, it, vi } from "vitest";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import {
  allFields,
  bagQuantity,
  fieldsFor,
  filledByMatch,
  followServer,
  formFromDraft,
  intakeMinimumHelp,
  parseMinimum,
  validateForm,
} from "./form-state";
import { fitWithin, jpegName, MAX_EDGE } from "./reduce-image";
import { RetryableError, withRetries } from "./retry";
import {
  allCodes,
  type DraftSnapshot,
  describeCode,
  fieldSource,
  formatWhen,
  type IntakeLike,
  toSnapshot,
} from "./snapshot";
import { isRetryableStatus } from "./upload";

const draft = (overrides: Partial<DraftSnapshot> = {}): DraftSnapshot => ({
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
  barcodes: [],
  barcodeChoices: {},
  ...overrides,
});

const view = (overrides: Partial<IntakeLike> = {}): IntakeLike => ({
  id: "i1",
  draft: draft(),
  photos: [],
  extraction: { status: "idle", error: null, result: null },
  ...overrides,
});

describe("fitWithin", () => {
  it("brings the longest edge to 2048 and keeps the ratio", () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: MAX_EDGE, height: 1536 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 1536, height: MAX_EDGE });
  });
  it("never enlarges", () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(2048, 100)).toEqual({ width: 2048, height: 100 });
  });
  it("keeps at least one pixel", () => {
    expect(fitWithin(100000, 1).height).toBe(1);
  });
  it("renames to .jpg", () => {
    expect(jpegName("IMG_0042.HEIC")).toBe("IMG_0042.jpg");
    expect(jpegName("photo")).toBe("photo.jpg");
    expect(jpegName("")).toBe("photo.jpg");
  });
});

describe("withRetries", () => {
  const instant = { wait: async () => {} };
  it("tries again twice, then gives up with the last error", async () => {
    const attempt = vi.fn(async () => {
      throw new RetryableError("down", true);
    });
    await expect(withRetries(attempt, instant)).rejects.toThrow("down");
    expect(attempt).toHaveBeenCalledTimes(3);
  });
  it("returns as soon as an attempt works", async () => {
    let calls = 0;
    const result = await withRetries(async () => {
      calls += 1;
      if (calls < 2) throw new RetryableError("blip", true);
      return "ok";
    }, instant);
    expect(result).toBe("ok");
    expect(calls).toBe(2);
  });
  it("does not retry a refusal", async () => {
    const attempt = vi.fn(async () => {
      throw new RetryableError("too large", false);
    });
    await expect(withRetries(attempt, instant)).rejects.toThrow("too large");
    expect(attempt).toHaveBeenCalledTimes(1);
  });
  it("reports each retry", async () => {
    const onRetry = vi.fn();
    await withRetries(
      async () => {
        throw new RetryableError("x", true);
      },
      { ...instant, onRetry },
    ).catch(() => {});
    expect(onRetry).toHaveBeenCalledTimes(2);
  });
  it("retries the network and the server, not the photo", () => {
    for (const status of [0, 408, 429, 500, 503]) {
      expect(isRetryableStatus(status)).toBe(true);
    }
    for (const status of [400, 401, 403, 409, 413, 415]) {
      expect(isRetryableStatus(status)).toBe(false);
    }
  });
});

describe("toSnapshot", () => {
  it("carries the barcodes of the draft and the owner's ticks, and defaults both to none", () => {
    const carried = toSnapshot(
      view({
        draft: draft({
          barcodes: ["5012345678924"],
          barcodeChoices: { "05012345678900": false },
        }),
      }),
    );
    expect(carried.draft.barcodes).toEqual(["5012345678924"]);
    expect(carried.draft.barcodeChoices).toEqual({ "05012345678900": false });
    // An older answer (a draft from before this field) has neither.
    const { barcodes: _a, barcodeChoices: _b, ...older } = draft();
    const plain = toSnapshot(view({ draft: older }));
    expect(plain.draft.barcodes).toEqual([]);
    expect(plain.draft.barcodeChoices).toEqual({});
  });

  it("makes plain data of the draft, the photos and the reading", () => {
    const snapshot = toSnapshot(
      view({
        draft: draft({
          name: "Heat-set insert",
          supplier: {
            supplier: null,
            productName: null,
            variantId: null,
            productCode: "AB012",
            packQty: 20,
            url: "https://x.example.com/p",
          },
        }),
        photos: [
          {
            id: "p1",
            url: "/media/p1/full.jpg",
            thumbUrl: "/media/p1/thumb.webp",
            decoded: [{ format: "QRCode", text: "https://x.example.com/p" }],
          },
        ],
        extraction: {
          status: "done",
          error: null,
          result: {
            visionEnabled: true,
            reading: { name: "Heat-set insert", kind: "part", packQty: 20 },
            store: {
              status: "matched",
              proposal: { productName: "Round Nut", packQty: 20 },
            },
          },
        },
      }),
    );
    expect(snapshot.draft.supplier).toMatchObject({
      productCode: "AB012",
      supplier: null,
    });
    expect(snapshot.extraction).toMatchObject({
      status: "done",
      visionRan: true,
      reading: { name: "Heat-set insert", spec: null, kind: "part" },
      store: { status: "matched", productName: "Round Nut" },
    });
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
  });

  it("flattens the variants of several products", () => {
    const snapshot = toSnapshot(
      view({
        extraction: {
          status: "done",
          error: null,
          result: {
            store: {
              status: "choose",
              choices: [
                {
                  productName: "A",
                  imageUrl: null,
                  variants: [
                    {
                      name: "A1",
                      variantId: "1",
                      url: "u1",
                      productCode: "AA1",
                      packQty: 10,
                    },
                  ],
                },
                { productName: "B", imageUrl: null, variants: [] },
                {
                  productName: "C",
                  imageUrl: null,
                  variants: [
                    {
                      name: "C1",
                      variantId: null,
                      url: "u2",
                      productCode: null,
                      packQty: null,
                    },
                  ],
                },
              ],
            },
          },
        },
      }),
    );
    expect(snapshot.extraction.store).toMatchObject({
      status: "choose",
      options: [
        { productName: "A", name: "A1", packQty: 10 },
        { productName: "C", name: "C1", variantId: null },
      ],
    });
  });

  it("treats an unknown status as idle and an unknown kind as a part", () => {
    const snapshot = toSnapshot(
      view({
        draft: { ...draft(), kind: "gizmo" } as unknown as IntakeLike["draft"],
        extraction: { status: "weird", error: null, result: null },
      }),
    );
    expect(snapshot.extraction.status).toBe("idle");
    expect(snapshot.draft.kind).toBe("part");
  });
});

describe("fieldSource", () => {
  const extraction = toSnapshot(
    view({
      extraction: {
        status: "done",
        error: null,
        result: {
          reading: {
            name: "Heat-set insert",
            spec: "M3×5×4",
            material: "Brass",
            kind: "tool",
          },
          store: {
            status: "matched",
            proposal: { productName: "Round Nut", packQty: 20 },
          },
        },
      },
    }),
  ).extraction;

  it("says from photo when the value is what was read, ignoring case", () => {
    expect(fieldSource("name", "heat-set insert", extraction)).toBe("photo");
    expect(fieldSource("spec", "M3×5×4", extraction)).toBe("photo");
    expect(fieldSource("kind", "tool", extraction)).toBe("photo");
  });
  it("says from store for the matched product's name", () => {
    expect(fieldSource("name", "Round Nut", extraction)).toBe("store");
  });
  it("says edited for anything else, and nothing for an empty field", () => {
    expect(fieldSource("material", "Steel", extraction)).toBe("edited");
    expect(fieldSource("category", "Inserts", extraction)).toBe("edited");
    expect(fieldSource("name", "", extraction)).toBeNull();
    expect(fieldSource("name", null, extraction)).toBeNull();
  });
  it("says from store for a name and size that Find filled from the product line, with or without a reading", () => {
    const filled = { name: true, spec: true };
    expect(fieldSource("name", "BHCS Machine Screw", extraction, filled)).toBe(
      "store",
    );
    expect(fieldSource("spec", "M4x10", extraction, filled)).toBe("store");
    // A photo reading's own value is still from the photo.
    expect(fieldSource("name", "Heat-set insert", extraction, filled)).toBe(
      "photo",
    );
    // A field that is not the line's stays edited.
    expect(
      fieldSource("name", "My screws", extraction, { name: false, spec: true }),
    ).toBe("edited");
    const none = toSnapshot(view()).extraction;
    expect(fieldSource("name", "BHCS Machine Screw", none, filled)).toBe(
      "store",
    );
    expect(fieldSource("name", "My screws", none)).toBeNull();
    expect(fieldSource("name", "", none, filled)).toBeNull();
  });
  it("shows no source at all when nothing was read and no store matched", () => {
    const none = toSnapshot(view()).extraction;
    expect(fieldSource("kind", "part", none)).toBeNull();
    expect(fieldSource("kind", "tool", none)).toBeNull();
    expect(fieldSource("name", "Socket cap screw", none)).toBeNull();
    expect(fieldSource("material", "Steel", none)).toBeNull();
    expect(fieldSource("category", "Screws", none)).toBeNull();
  });
  it("leaves the default kind unmarked once a reading exists", () => {
    const read = toSnapshot(
      view({
        extraction: {
          status: "done",
          error: null,
          result: { reading: { name: "Hex nut" }, store: null },
        },
      }),
    ).extraction;
    expect(fieldSource("kind", "part", read)).toBeNull();
    expect(fieldSource("kind", "tool", read)).toBe("edited");
  });
});

describe("codes in words", () => {
  it("names QR codes and barcodes", () => {
    expect(describeCode({ format: "QRCode", text: "x" })).toBe("QR code");
    expect(describeCode({ format: "EAN_13", text: "x" })).toBe(
      "barcode (EAN-13)",
    );
    expect(describeCode({ format: "Code128", text: "x" })).toBe(
      "barcode (Code128)",
    );
  });
  it("lists each distinct code once across photos", () => {
    const code = { format: "QRCode", text: "a" };
    const photo = (id: string, decoded = [code]) => ({
      id,
      url: "",
      thumbUrl: "",
      decoded,
    });
    expect(
      allCodes([
        photo("1"),
        photo("2"),
        photo("3", [{ format: "EAN_13", text: "b" }]),
      ]),
    ).toHaveLength(2);
  });
});

describe("formatWhen", () => {
  const now = new Date(2026, 10, 27, 15, 0);
  it("writes today, yesterday and older days", () => {
    expect(formatWhen(new Date(2026, 10, 27, 14, 2), now)).toBe("today 14:02");
    expect(formatWhen(new Date(2026, 10, 26, 9, 5), now)).toBe(
      "yesterday 09:05",
    );
    expect(formatWhen(new Date(2026, 10, 12, 9, 5), now)).toBe("12 Nov");
  });

  it("writes all twelve months from the one table, September as Sep", () => {
    const names = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const later = new Date(2027, 11, 31, 12, 0);
    names.forEach((name, month) => {
      expect(formatWhen(new Date(2026, month, 9, 9, 5), later)).toBe(
        `9 ${name}`,
      );
    });
  });
});

describe("form state", () => {
  it("reads a draft into the form", () => {
    expect(
      formFromDraft(draft({ name: "Hex nut", quantity: 210, minQty: 50 })),
    ).toMatchObject({
      name: "Hex nut",
      quantity: 210,
      minQty: "50",
      labelQty: null,
      locationId: "",
    });
  });

  it("follows the server for untouched fields only", () => {
    const form = { ...formFromDraft(draft()), name: "My name" };
    const server = draft({
      name: "From photo",
      spec: "M3",
      quantity: 20,
      labelQty: 20,
    });
    const next = followServer(form, server, new Set(["name"]));
    expect(next.name).toBe("My name");
    expect(next.spec).toBe("M3");
    expect(next.quantity).toBe(20);
    // A pack size is not a decision to call the part bagged.
    expect(next.labelQty).toBeNull();
  });

  it("takes a name or size Find filled in for a field that is empty, even one the owner cleared", () => {
    const server = draft({ name: "BHCS Machine Screw", spec: "M4x10" });
    const empty = formFromDraft(draft());
    expect(filledByMatch(empty, server)).toEqual({
      name: "BHCS Machine Screw",
      spec: "M4x10",
    });
    // Typed text is never changed.
    expect(filledByMatch({ ...empty, name: "My screws" }, server)).toEqual({
      spec: "M4x10",
    });
    expect(filledByMatch({ ...empty, name: "a", spec: "b" }, server)).toEqual(
      {},
    );
    // Nothing found, nothing to take.
    expect(filledByMatch(empty, draft())).toEqual({});
  });

  it("takes the new name and size when the form still holds what the earlier match gave, and never what was typed over it", () => {
    const before = draft({ name: "BHCS Machine Screw", spec: "M4x10" });
    const server = draft({ name: "Brass Heat-Insert Nut", spec: "M3x5x4" });
    // The form shows the earlier match's words (the field counts as touched).
    expect(filledByMatch(formFromDraft(before), server, before)).toEqual({
      name: "Brass Heat-Insert Nut",
      spec: "M3x5x4",
    });
    // The owner typed over the name: it stays theirs.
    expect(
      filledByMatch(
        { ...formFromDraft(before), name: "My screws" },
        server,
        before,
      ),
    ).toEqual({ spec: "M3x5x4" });
    // The server kept what it had: nothing to take.
    expect(filledByMatch(formFromDraft(before), before, before)).toEqual({});
  });

  it("keeps a typed quantity over the pack size", () => {
    const form = { ...formFromDraft(draft()), quantity: 5 };
    expect(
      followServer(form, draft({ quantity: 20 }), new Set(["quantity"]))
        .quantity,
    ).toBe(5);
  });

  it("parses the minimum", () => {
    expect(parseMinimum("")).toEqual({ value: null });
    expect(parseMinimum(" 20 ")).toEqual({ value: 20 });
    expect(parseMinimum("2.5")).toEqual({
      error: "Enter a whole number, like 20.",
    });
    expect(parseMinimum("abc")).toEqual({
      error: "Enter a whole number, like 20.",
    });
  });

  it("turns changed fields into the draft's shapes", () => {
    const form = {
      ...formFromDraft(draft()),
      name: "  ",
      spec: "M3",
      minQty: "",
      locationId: "",
      quantity: 4,
    };
    expect(
      fieldsFor(form, ["name", "spec", "minQty", "locationId", "quantity"]),
    ).toEqual({
      name: null,
      spec: "M3",
      minQty: null,
      locationId: null,
      quantity: 4,
    });
  });

  it("clears the label quantity when the kind becomes a tool", () => {
    const form = { ...formFromDraft(draft()), kind: "tool" as const };
    expect(fieldsFor(form, ["kind"])).toEqual({
      kind: "tool",
      labelQty: null,
      pictureChoice: null,
    });
  });

  it("sends every field for a save", () => {
    expect(Object.keys(allFields(formFromDraft(draft()))).sort()).toEqual([
      "category",
      "kind",
      "labelQty",
      "locationId",
      "material",
      "minQty",
      "name",
      "pictureChoice",
      "quantity",
      "spec",
    ]);
  });

  it("says what stops a save", () => {
    expect(validateForm(formFromDraft(draft()))).toEqual({
      name: "Enter a name.",
      locationId: "Choose where it lives.",
    });
    expect(
      validateForm({
        ...formFromDraft(draft({ name: "x", locationId: "l" })),
        minQty: "1.5",
      }),
    ).toEqual({ minQty: "Enter a whole number, like 20." });
    expect(
      validateForm(formFromDraft(draft({ name: "x", locationId: "l" }))),
    ).toEqual({});
  });

  it("states a bag's quantity only when there is one", () => {
    expect(bagQuantity(20)).toBe(20);
    expect(bagQuantity(0)).toBeNull();
  });
});

describe("intakeMinimumHelp", () => {
  const PLAIN = "Optional. Low stock is flagged at or below this.";

  it("says what empty means for a part while a default is set", () => {
    expect(intakeMinimumHelp("part", 10)).toBe(
      "Optional. Low stock is flagged at or below this. Empty: the default, 10. 0: never low.",
    );
  });

  it("is today's sentence for a tool, and for anything with no default", () => {
    expect(intakeMinimumHelp("tool", 10)).toBe(PLAIN);
    expect(intakeMinimumHelp("part", null)).toBe(PLAIN);
    expect(intakeMinimumHelp("tool", null)).toBe(PLAIN);
  });
});

describe("the chosen picture in the draft's form (design-spec amendment 48)", () => {
  const hexNut: PictureChoice = {
    source: "drawing",
    drawing: {
      type: "nut",
      thread: "M3",
      length: null,
      outerDiameter: null,
      material: "steel",
    },
  };
  const withChoice = (choice: PictureChoice | null) => ({
    ...formFromDraft(draft({ pictureChoice: choice })),
  });

  it("is read from the draft, and null when the draft has none", () => {
    expect(withChoice(hexNut).pictureChoice).toEqual(hexNut);
    expect(withChoice({ source: "none" }).pictureChoice).toEqual({
      source: "none",
    });
    expect(formFromDraft(draft()).pictureChoice).toBeNull();
  });

  it("goes to the draft as it is held, and as null for a tool", () => {
    expect(fieldsFor(withChoice(hexNut), ["pictureChoice"])).toEqual({
      pictureChoice: hexNut,
    });
    expect(fieldsFor(withChoice(null), ["pictureChoice"])).toEqual({
      pictureChoice: null,
    });
    const tool = { ...withChoice(hexNut), kind: "tool" as const };
    expect(fieldsFor(tool, ["pictureChoice"])).toEqual({ pictureChoice: null });
  });

  it("is sent as null when the kind becomes a tool, and again when it goes back to a part, the form keeping it throughout", () => {
    const part = withChoice(hexNut);
    const tool = { ...part, kind: "tool" as const };
    expect(fieldsFor(tool, ["kind"])).toEqual({
      kind: "tool",
      labelQty: null,
      pictureChoice: null,
    });
    // The form still holds the choice, so the way back sends it again.
    expect(tool.pictureChoice).toEqual(hexNut);
    expect(fieldsFor({ ...tool, kind: "part" }, ["kind"])).toEqual({
      kind: "part",
      pictureChoice: hexNut,
    });
  });

  it("is in every field a save sends", () => {
    expect(allFields(withChoice(hexNut)).pictureChoice).toEqual(hexNut);
    expect(
      allFields({ ...withChoice(hexNut), kind: "tool" }).pictureChoice,
    ).toBeNull();
  });

  it("is never changed by what the server says: a reading does not write it", () => {
    const form = withChoice(hexNut);
    const server = draft({
      name: "From photo",
      pictureChoice: { source: "none" },
    });
    expect(followServer(form, server, new Set()).pictureChoice).toEqual(hexNut);
    expect(
      followServer(withChoice(null), server, new Set()).pictureChoice,
    ).toBeNull();
  });

  it("reaches the snapshot from the draft's view, null when the view has none", () => {
    expect(
      toSnapshot(view({ draft: draft({ pictureChoice: hexNut }) })).draft
        .pictureChoice,
    ).toEqual(hexNut);
    expect(toSnapshot(view()).draft.pictureChoice).toBeNull();
  });
});
