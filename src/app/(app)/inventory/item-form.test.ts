import { describe, expect, it } from "vitest";
import { emptyForm } from "@/components/inventory/form-defaults";
import { type FormValues, readForm } from "@/components/inventory/form-state";
import { runAction } from "@/server/actions";
import { items } from "@/server/db/schema";
import { listBarcodes } from "@/server/services/barcodes";
import { getItem } from "@/server/services/items";
import {
  getLooseContents,
  saveLooseLines,
} from "@/server/services/loose-contents";
import { setupTestDb } from "../../../../test/helpers/db";
import { makeLocation } from "../../../../test/helpers/factories";
import {
  createItemHandler,
  itemFormSchema,
  looseLineFromForm,
  updateItemHandler,
} from "./item-form";

const t = setupTestDb();
let places = 0;

const user = { id: "11111111-1111-4111-8111-111111111111", username: "owner" };
const signedIn = () => ({ requireUser: async () => user, getDb: () => t.db });
const place = () =>
  makeLocation(t.db, { name: `Box ${++places}`, kind: "box" });

const form = (over: Partial<FormValues> = {}): FormValues => ({
  ...emptyForm("part"),
  name: "Heat-set insert",
  ...over,
});
const save = (values: FormValues, handler = createItemHandler) =>
  runAction(itemFormSchema, values, handler, signedIn());

describe("itemFormSchema", () => {
  it("reads empty text as nothing and numbers as numbers", () => {
    const data = itemFormSchema.parse(
      form({
        spec: " M3×5×4 ",
        material: "",
        minQty: "20",
        quantity: "5",
        locationId: "5d328c92-88bb-416d-9a55-84637d251381",
      }),
    );
    expect(data).toMatchObject({
      spec: "M3×5×4",
      material: null,
      minQty: 20,
      quantity: 5,
      bagged: false,
    });
  });

  it("writes a typed x between digits as the multiplication sign", () => {
    for (const [typed, saved] of [
      ["M5x1", "M5×1"],
      ["M5X1", "M5×1"],
      ["M3 x 8", "M3×8"],
      ["M3*5*4", "M3×5×4"],
      ["6x3 mm", "6×3 mm"],
      ["Torx T10", "Torx T10"],
    ] as const) {
      expect(itemFormSchema.parse(form({ spec: typed })).spec).toBe(saved);
    }
  });

  it("asks for a name", async () => {
    const result = await save(form({ name: "  " }));
    expect(result).toMatchObject({
      ok: false,
      error: { fields: { name: "Enter a name." } },
    });
  });

  it("says what to type for a number that is not whole", async () => {
    const result = await save(form({ minQty: "abc", packQty: "0" }));
    expect(result).toMatchObject({
      ok: false,
      error: {
        fields: {
          minQty: "Enter a whole number, like 20.",
          packQty: "Enter a whole number above 0, like 20.",
        },
      },
    });
  });

  it("needs a label quantity when it is in a bag", async () => {
    const result = await save(form({ bagged: "on", labelQty: "" }));
    expect(result).toMatchObject({
      ok: false,
      error: {
        fields: { labelQty: "Enter how many are in the bag, like 20." },
      },
    });
  });

  it("needs a place for a starting quantity", async () => {
    const result = await save(form({ quantity: "5" }));
    expect(result).toMatchObject({
      ok: false,
      error: {
        fields: {
          locationId: "Choose where it lives to start with a quantity.",
        },
      },
    });
  });

  it("needs the store address when other store fields are filled", async () => {
    const result = await save(form({ productCode: "AB012" }));
    expect(result).toMatchObject({
      ok: false,
      error: {
        fields: { supplierUrl: expect.stringContaining("store address") },
      },
    });
  });

  it("reads the form data a browser posts", () => {
    const data = new FormData();
    data.set("kind", "tool");
    data.set("name", "Flush cutters");
    const parsed = itemFormSchema.parse(readForm(data));
    expect(parsed).toMatchObject({ kind: "tool", name: "Flush cutters" });
  });
});

describe("createItemHandler", () => {
  it("creates a part with its place, starting quantity, bag and store link", async () => {
    const box = await place();
    const result = await save(
      form({
        spec: "M3×5×4",
        material: "Brass",
        minQty: "20",
        locationId: box.id,
        quantity: "132",
        bagged: "on",
        labelQty: "20",
        supplierUrl: "https://store.example.com/p/ab012",
        productName: "Round Threaded Brass Heat-Insert Nut",
        productCode: "AB012",
        packQty: "20",
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const item = await getItem(t.db, result.data.id);
    expect(item).toMatchObject({
      kind: "part",
      spec: "M3×5×4",
      minQty: 20,
      labelQty: 20,
      quantity: 132,
    });
    expect(item.code).toMatch(/^[0-9A-Z]{6}$/);
    expect(item.stock[0]?.locationId).toBe(box.id);
    expect(item.supplierLinks[0]).toMatchObject({
      productCode: "AB012",
      packQty: 20,
      isPrimary: true,
    });
  });

  it("creates a tool with no minimum and no bag, even if the form carried them", async () => {
    const box = await place();
    const result = await save(
      form({
        kind: "tool",
        name: "Flush cutters",
        minQty: "5",
        bagged: "on",
        labelQty: "3",
        locationId: box.id,
        quantity: "1",
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(await getItem(t.db, result.data.id)).toMatchObject({
      kind: "tool",
      minQty: null,
      labelQty: null,
      quantity: 1,
    });
  });

  it("creates an item with no place at all", async () => {
    const result = await save(form());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect((await getItem(t.db, result.data.id)).stock).toEqual([]);
  });

  it("starts empty in a place when the quantity is 0", async () => {
    const box = await place();
    const result = await save(form({ locationId: box.id }));
    if (!result.ok) throw new Error("save failed");
    const item = await getItem(t.db, result.data.id);
    expect(item.stock).toMatchObject([{ locationId: box.id, quantity: 0 }]);
  });

  it("answers a bad store address as an error and creates nothing", async () => {
    const before = await t.db.$count(
      (await import("@/server/db/schema")).items,
    );
    const result = await save(form({ supplierUrl: "ftp://x.example.com/a" }));
    expect(result.ok).toBe(false);
    expect(await t.db.$count((await import("@/server/db/schema")).items)).toBe(
      before,
    );
  });
});

describe("createItemHandler from Put away (a carried barcode)", () => {
  it("remembers the hidden barcode for the new item with source scan, in the same save", async () => {
    const box = await place();
    const result = await save(
      form({
        locationId: box.id,
        quantity: "5",
        barcode: " 5 012345 678924 ",
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const rows = await listBarcodes(t.db, result.data.id);
    expect(rows.map((r) => [r.text, r.source])).toEqual([
      ["5012345678924", "scan"],
    ]);
  });

  it("keeps the barcode out of an item made with none", async () => {
    const result = await save(form({ barcode: "" }));
    expect(result.ok && (await listBarcodes(t.db, result.data.id))).toEqual([]);
  });

  it("answers a refused barcode as the form's own error, in the sentence, and makes no item", async () => {
    const before = (await t.db.select().from(items)).length;
    const words = await save(form({ barcode: "heat insert" }));
    expect(words).toMatchObject({
      ok: false,
      error: {
        fields: {
          barcode:
            "That reads as words, not a barcode. Type the digits under the bars, or scan them.",
        },
      },
    });
    const label = await save(form({ barcode: "7K2Q9X" }));
    expect(label).toMatchObject({
      ok: false,
      error: { fields: { barcode: expect.stringContaining("Bindex code") } },
    });
    expect((await t.db.select().from(items)).length).toBe(before);
  });

  it("reads the hidden field a browser posts", () => {
    const data = new FormData();
    data.set("kind", "part");
    data.set("name", "Hex nut");
    data.set("barcode", "5012345678924");
    expect(readForm(data).barcode).toBe("5012345678924");
    expect(itemFormSchema.parse(readForm(data)).barcode).toBe("5012345678924");
    expect(emptyForm("part").barcode).toBe("");
  });

  it("is not remembered by an edit", async () => {
    const created = await save(form());
    if (!created.ok) throw new Error("not created");
    await runAction(
      itemFormSchema,
      { ...form({ barcode: "5012345678924" }), itemId: created.data.id },
      updateItemHandler,
      signedIn(),
    );
    expect(await listBarcodes(t.db, created.data.id)).toEqual([]);
  });
});

describe("createItemHandler from a line of loose contents", () => {
  async function listed(lines: string[]) {
    const bin = await place();
    await saveLooseLines(t.db, bin.id, { lines, rev: 0 });
    return bin;
  }
  const linesOf = async (placeId: string) =>
    (await getLooseContents(t.db, placeId)).lines;

  it("makes the part where the form says, with its count, and takes the line off the list", async () => {
    const bin = await listed(["Power bank", "USB sticks \u00d76", "Wallet"]);
    const target = await place();
    const result = await save(
      form({ name: "USB sticks", locationId: target.id, quantity: "6" }),
      (data, context) =>
        createItemHandler(data, context, {
          looseLine: { locationId: bin.id, line: "USB sticks \u00d76" },
        }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const item = await getItem(t.db, result.data.id);
    expect(item).toMatchObject({
      name: "USB sticks",
      kind: "part",
      quantity: 6,
    });
    expect(item.stock.map((s) => [s.locationId, s.quantity])).toEqual([
      [target.id, 6],
    ]);
    expect(await linesOf(bin.id)).toEqual(["Power bank", "Wallet"]);
  });

  it("makes a tool of 1 from a line", async () => {
    const bin = await listed(["Card reader"]);
    const result = await save(
      form({
        kind: "tool",
        name: "Card reader",
        locationId: bin.id,
        quantity: "1",
      }),
      (data, context) =>
        createItemHandler(data, context, {
          looseLine: { locationId: bin.id, line: "card reader" },
        }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(await getItem(t.db, result.data.id)).toMatchObject({
      kind: "tool",
      quantity: 1,
    });
    expect(await linesOf(bin.id)).toEqual([]);
  });

  it("without a line is today's path: the list is left as it is", async () => {
    const bin = await listed(["Power bank"]);
    const result = await save(
      form({ name: "Power bank", locationId: bin.id, quantity: "1" }),
    );
    expect(result.ok).toBe(true);
    expect(await linesOf(bin.id)).toEqual(["Power bank"]);
  });

  it("keeps the line when the item cannot be made", async () => {
    const bin = await listed(["Power bank"]);
    const result = await save(
      form({
        name: "Power bank",
        kind: "tool",
        bagged: "on",
        labelQty: "5",
        locationId: bin.id,
        quantity: "1",
        supplierUrl: "ftp://x.example.com/a",
      }),
      (data, context) =>
        createItemHandler(data, context, {
          looseLine: { locationId: bin.id, line: "Power bank" },
        }),
    );
    expect(result.ok).toBe(false);
    expect(await linesOf(bin.id)).toEqual(["Power bank"]);
  });

  it("still makes the item when the line is already gone", async () => {
    const bin = await listed(["Wallet"]);
    const result = await save(
      form({ name: "Power bank", locationId: bin.id, quantity: "1" }),
      (data, context) =>
        createItemHandler(data, context, {
          looseLine: { locationId: bin.id, line: "Power bank" },
        }),
    );
    expect(result.ok).toBe(true);
    expect(await linesOf(bin.id)).toEqual(["Wallet"]);
  });
});

describe("looseLineFromForm", () => {
  const post = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return data;
  };
  const id = "5d328c92-88bb-416d-9a55-84637d251381";

  it("reads the two hidden fields", () => {
    expect(
      looseLineFromForm(
        post({ fromLoosePlace: id, fromLooseLine: " Power bank " }),
      ),
    ).toEqual({ locationId: id, line: "Power bank" });
  });

  it("is nothing for a form without them, a bad place or an empty line", () => {
    expect(looseLineFromForm(post({}))).toBeUndefined();
    expect(
      looseLineFromForm(post({ fromLoosePlace: "nope", fromLooseLine: "x" })),
    ).toBeUndefined();
    expect(
      looseLineFromForm(post({ fromLoosePlace: id, fromLooseLine: "  " })),
    ).toBeUndefined();
    expect(looseLineFromForm(post({ fromLoosePlace: id }))).toBeUndefined();
  });
});

describe("updateItemHandler", () => {
  async function created(over: Partial<FormValues> = {}) {
    const result = await save(form(over));
    if (!result.ok) throw new Error("save failed");
    return result.data.id;
  }

  it("changes the fields and clears the ones emptied", async () => {
    const id = await created({ spec: "M3", material: "Brass", minQty: "5" });
    const result = await save(
      form({
        itemId: id,
        name: "Renamed",
        spec: "",
        material: "Steel",
        minQty: "",
      }),
      updateItemHandler,
    );
    expect(result.ok).toBe(true);
    expect(await getItem(t.db, id)).toMatchObject({
      name: "Renamed",
      spec: null,
      material: "Steel",
      minQty: null,
    });
  });

  it("saves a spec typed with a letter x as the multiplication sign", async () => {
    const id = await created({ spec: "M3" });
    await save(form({ itemId: id, spec: "M5x1" }), updateItemHandler);
    expect((await getItem(t.db, id)).spec).toBe("M5×1");
  });

  it("turns the bag on and off", async () => {
    const id = await created();
    await save(
      form({ itemId: id, bagged: "on", labelQty: "20" }),
      updateItemHandler,
    );
    expect((await getItem(t.db, id)).labelQty).toBe(20);
    await save(form({ itemId: id }), updateItemHandler);
    expect((await getItem(t.db, id)).labelQty).toBeNull();
  });

  it("moves the whole stock when the single place changes", async () => {
    const from = await place();
    const to = await place();
    const id = await created({ locationId: from.id, quantity: "9" });
    await save(form({ itemId: id, locationId: to.id }), updateItemHandler);
    const item = await getItem(t.db, id);
    expect(item.stock).toMatchObject([{ locationId: to.id, quantity: 9 }]);
  });

  it("gives an item without a place its first one", async () => {
    const box = await place();
    const id = await created();
    await save(form({ itemId: id, locationId: box.id }), updateItemHandler);
    expect((await getItem(t.db, id)).stock).toMatchObject([
      { locationId: box.id, quantity: 0 },
    ]);
  });

  it("leaves an item that lives in several places where it is", async () => {
    const a = await place();
    const b = await place();
    const c = await place();
    const id = await created({ locationId: a.id, quantity: "5" });
    const { moveStock } = await import("@/server/services/stock");
    await moveStock(
      t.db,
      { itemId: id, fromLocationId: a.id, toLocationId: b.id, quantity: 2 },
      "user:test",
    );
    await save(form({ itemId: id, locationId: c.id }), updateItemHandler);
    expect((await getItem(t.db, id)).stock).toHaveLength(2);
  });

  it("adds a store link, then edits the primary one", async () => {
    const id = await created();
    await save(
      form({
        itemId: id,
        supplierUrl: "https://store.example.com/p/a",
        productCode: "AB1",
      }),
      updateItemHandler,
    );
    await save(
      form({
        itemId: id,
        supplierUrl: "https://store.example.com/p/b",
        productCode: "AB2",
        packQty: "10",
      }),
      updateItemHandler,
    );
    const links = (await getItem(t.db, id)).supplierLinks;
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ productCode: "AB2", packQty: 10 });
  });

  it("keeps the link when the store fields are left empty", async () => {
    const id = await created({ supplierUrl: "https://store.example.com/p/a" });
    await save(form({ itemId: id, name: "Again" }), updateItemHandler);
    expect((await getItem(t.db, id)).supplierLinks).toHaveLength(1);
  });

  it("reports an item that is gone", async () => {
    const result = await save(
      form({ itemId: "5d328c92-88bb-416d-9a55-84637d251381" }),
      updateItemHandler,
    );
    expect(result).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("the form's chosen picture (design-spec amendment 48)", () => {
  const hexNut = {
    source: "drawing",
    drawing: {
      type: "nut",
      thread: "M4",
      length: null,
      outerDiameter: null,
      material: "steel",
    },
  };
  const insert = {
    source: "drawing",
    drawing: {
      type: "insert",
      thread: "M2",
      length: 3,
      outerDiameter: 4,
      material: "brass",
    },
  };
  const posted = (choice: unknown) => JSON.stringify(choice);
  const REFUSED = "That picture cannot be drawn. Choose it again.";

  it("reads the hidden field: nothing for an untouched picture, null for Bindex decides, the choice for a drawing or none", () => {
    expect(itemFormSchema.parse(form({ picture: "" })).picture).toBeUndefined();
    expect(itemFormSchema.parse(form()).picture).toBeUndefined();
    expect(
      itemFormSchema.parse(form({ picture: "automatic" })).picture,
    ).toBeNull();
    expect(
      itemFormSchema.parse(form({ picture: posted(hexNut) })).picture,
    ).toEqual(hexNut);
    expect(
      itemFormSchema.parse(form({ picture: posted({ source: "none" }) }))
        .picture,
    ).toEqual({ source: "none" });
  });

  it("refuses a picture that cannot be drawn, in words on the picture field", async () => {
    const dowelOfSeven = {
      source: "drawing",
      drawing: {
        type: "dowel",
        thread: null,
        length: 20,
        outerDiameter: 7,
        material: "steel",
      },
    };
    for (const picture of [
      "{",
      "null",
      "42",
      posted(dowelOfSeven),
      posted({ source: "library" }),
    ]) {
      const result = await save(form({ picture }));
      expect(result).toMatchObject({
        ok: false,
        error: { fields: { picture: REFUSED } },
      });
    }
  });

  it("creates a part with the picture the form posted, and with none when it posted none", async () => {
    const chosen = await save(
      form({ name: "Coupling nut", picture: posted(hexNut) }),
    );
    if (!chosen.ok) throw new Error("not created");
    expect((await getItem(t.db, chosen.data.id)).pictureChoice).toEqual(hexNut);

    const hidden = await save(
      form({ name: "Plain label", picture: posted({ source: "none" }) }),
    );
    if (!hidden.ok) throw new Error("not created");
    expect((await getItem(t.db, hidden.data.id)).pictureChoice).toEqual({
      source: "none",
    });

    const untouched = await save(form({ name: "Untouched", picture: "" }));
    if (!untouched.ok) throw new Error("not created");
    expect((await getItem(t.db, untouched.data.id)).pictureChoice).toBeNull();
    const automatic = await save(
      form({ name: "Automatic", picture: "automatic" }),
    );
    if (!automatic.ok) throw new Error("not created");
    expect((await getItem(t.db, automatic.data.id)).pictureChoice).toBeNull();
  });

  it("saves no picture for a tool, whatever the form posted", async () => {
    const result = await save(
      form({ kind: "tool", name: "Flush cutters", picture: posted(hexNut) }),
    );
    if (!result.ok) throw new Error("not created");
    expect((await getItem(t.db, result.data.id)).pictureChoice).toBeNull();
  });

  it("an edit that did not touch the picture leaves the stored one, 'automatic' clears it, a choice replaces it", async () => {
    const created = await save(
      form({ name: "Edited", spec: "M2×4.3.2", picture: posted(insert) }),
    );
    if (!created.ok) throw new Error("not created");
    const id = created.data.id;
    const edit = (over: Partial<FormValues>) =>
      runAction(
        itemFormSchema,
        { ...form({ name: "Edited", spec: "M2×4.3.2" }), itemId: id, ...over },
        updateItemHandler,
        signedIn(),
      );

    expect((await edit({ notes: "kept", picture: "" })).ok).toBe(true);
    expect((await getItem(t.db, id)).pictureChoice).toEqual(insert);

    expect((await edit({ picture: posted({ source: "none" }) })).ok).toBe(true);
    expect((await getItem(t.db, id)).pictureChoice).toEqual({ source: "none" });

    expect((await edit({ picture: "automatic" })).ok).toBe(true);
    expect((await getItem(t.db, id)).pictureChoice).toBeNull();

    expect((await edit({ picture: posted(hexNut) })).ok).toBe(true);
    expect((await getItem(t.db, id)).pictureChoice).toEqual(hexNut);
  });

  it("refuses a bad picture on an edit and changes nothing", async () => {
    const created = await save(form({ name: "Kept", picture: posted(hexNut) }));
    if (!created.ok) throw new Error("not created");
    const result = await runAction(
      itemFormSchema,
      { ...form({ name: "Renamed" }), itemId: created.data.id, picture: "{" },
      updateItemHandler,
      signedIn(),
    );
    expect(result).toMatchObject({
      ok: false,
      error: { fields: { picture: REFUSED } },
    });
    expect(await getItem(t.db, created.data.id)).toMatchObject({
      name: "Kept",
      pictureChoice: hexNut,
    });
  });

  it("saving the part as a tool clears its chosen picture", async () => {
    const created = await save(
      form({ name: "Becomes a tool", picture: posted(hexNut) }),
    );
    if (!created.ok) throw new Error("not created");
    const result = await runAction(
      itemFormSchema,
      {
        ...form({ kind: "tool", name: "Becomes a tool" }),
        itemId: created.data.id,
      },
      updateItemHandler,
      signedIn(),
    );
    expect(result.ok).toBe(true);
    expect(await getItem(t.db, created.data.id)).toMatchObject({
      kind: "tool",
      pictureChoice: null,
    });
  });

  it("makes an item from a line of loose contents with its chosen picture", async () => {
    const bin = await place();
    await saveLooseLines(t.db, bin.id, { lines: ["Coupling nut"], rev: 0 });
    const result = await save(
      form({
        name: "Coupling nut",
        locationId: bin.id,
        picture: posted(hexNut),
      }),
      (data, context) =>
        createItemHandler(data, context, {
          looseLine: { locationId: bin.id, line: "Coupling nut" },
        }),
    );
    if (!result.ok) throw new Error("not created");
    expect((await getItem(t.db, result.data.id)).pictureChoice).toEqual(hexNut);
  });
});
