import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { formatLooseDate } from "@/lib/loose";
import type { ActionContext } from "@/server/actions";
import { runAction } from "@/server/actions";
import { items } from "@/server/db/schema";
import { listBarcodes } from "@/server/services/barcodes";
import { getItem } from "@/server/services/items";
import { setSetting } from "@/server/services/settings";
import { resetStoreIndexState } from "@/server/services/store/products";
import { setupTestDb } from "../../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
} from "../../../../test/helpers/factories";
import {
  adjustHandler,
  adjustSchema,
  archiveHandler,
  deleteHandler,
  findStoreLinkHandler,
  findStoreLinkSchema,
  findStoreTextHandler,
  findStoreTextSchema,
  forgetBarcodeHandler,
  forgetBarcodeSchema,
  itemIdSchema,
  moveHandler,
  moveSchema,
  rememberBarcodeHandler,
  rememberBarcodeSchema,
  setCountHandler,
  setCountSchema,
  supplierLinkHandler,
  supplierLinkSchema,
  unarchiveHandler,
  undoHandler,
  undoSchema,
} from "./handlers";

const t = setupTestDb();
let boxes = 0;

const user = { id: "11111111-1111-4111-8111-111111111111", username: "owner" };
const context = (): ActionContext => ({
  user,
  actor: `user:${user.id}`,
  db: t.db,
});
const signedIn = () => ({ requireUser: async () => user, getDb: () => t.db });

async function stocked(quantity: number, extra: { min?: number } = {}) {
  const item = await makeItem(t.db, { minQty: extra.min ?? null });
  const place = await makeLocation(t.db, {
    name: `Box ${++boxes}`,
    kind: "box",
  });
  if (quantity > 0) await makeMovement(t.db, item.id, place.id, quantity);
  return { item, place };
}

describe("adjustHandler", () => {
  it("removes with a consume movement and reports both quantities", async () => {
    const { item, place } = await stocked(132);
    const result = await adjustHandler(
      adjustSchema.parse({ itemId: item.id, locationId: place.id, delta: -5 }),
      context(),
    );
    expect(result).toMatchObject({ quantity: 127, total: 127 });
    const detail = await getItem(t.db, item.id);
    expect(detail.recentMovements[0]).toMatchObject({
      delta: -5,
      reason: "consume",
    });
  });

  it("adds with a receive movement", async () => {
    const { item, place } = await stocked(10);
    await adjustHandler(
      adjustSchema.parse({ itemId: item.id, locationId: place.id, delta: 20 }),
      context(),
    );
    expect((await getItem(t.db, item.id)).quantity).toBe(30);
    expect((await getItem(t.db, item.id)).recentMovements[0]?.reason).toBe(
      "receive",
    );
  });

  it("refuses an overdraw with the service's message and changes nothing", async () => {
    const { item, place } = await stocked(7);
    const result = await runAction(
      adjustSchema,
      { itemId: item.id, locationId: place.id, delta: -10 },
      adjustHandler,
      signedIn(),
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "insufficient_stock",
        message: expect.stringMatching(/^Only 7 in Box \d+$/),
      },
    });
    expect((await getItem(t.db, item.id)).quantity).toBe(7);
  });

  it("writes one movement for a repeated key", async () => {
    const { item, place } = await stocked(10);
    const input = adjustSchema.parse({
      itemId: item.id,
      locationId: place.id,
      delta: -1,
      key: "tap-1",
    });
    await adjustHandler(input, context());
    await adjustHandler(input, context());
    expect((await getItem(t.db, item.id)).quantity).toBe(9);
  });

  it("rejects a zero amount and a bad id before touching anything", async () => {
    const zero = await runAction(
      adjustSchema,
      { itemId: "x", locationId: "y", delta: 0 },
      adjustHandler,
      signedIn(),
    );
    expect(zero).toMatchObject({
      ok: false,
      error: { code: "validation_error" },
    });
  });
});

describe("setCountHandler", () => {
  it("sets the count and says how far it moved", async () => {
    const { item, place } = await stocked(132);
    const result = await setCountHandler(
      setCountSchema.parse({
        itemId: item.id,
        locationId: place.id,
        quantity: 128,
      }),
      context(),
    );
    expect(result).toMatchObject({ quantity: 128, difference: -4, total: 128 });
    expect(result.movementId).not.toBeNull();
  });

  it("records the movement as a count, so the history says Counted", async () => {
    const { item, place } = await stocked(127);
    await setCountHandler(
      setCountSchema.parse({
        itemId: item.id,
        locationId: place.id,
        quantity: 130,
      }),
      context(),
    );
    const detail = await getItem(t.db, item.id);
    expect(detail.recentMovements[0]).toMatchObject({
      reason: "count",
      delta: 3,
    });
  });

  it("writes nothing when the count already matches", async () => {
    const { item, place } = await stocked(5);
    const result = await setCountHandler(
      setCountSchema.parse({
        itemId: item.id,
        locationId: place.id,
        quantity: 5,
      }),
      context(),
    );
    expect(result).toMatchObject({ movementId: null, difference: 0 });
  });
});

describe("undoHandler", () => {
  it("reverses a change", async () => {
    const { item, place } = await stocked(20);
    const done = await adjustHandler(
      adjustSchema.parse({ itemId: item.id, locationId: place.id, delta: -5 }),
      context(),
    );
    const undone = await undoHandler(
      undoSchema.parse({ movementId: done.movementId }),
      context(),
    );
    expect(undone).toMatchObject({ itemId: item.id, total: 20 });
  });

  it("refuses a movement that was already undone", async () => {
    const { item, place } = await stocked(20);
    const done = await adjustHandler(
      adjustSchema.parse({ itemId: item.id, locationId: place.id, delta: -5 }),
      context(),
    );
    await undoHandler({ movementId: done.movementId }, context());
    const again = await runAction(
      undoSchema,
      { movementId: done.movementId },
      undoHandler,
      signedIn(),
    );
    expect(again.ok).toBe(false);
  });
});

describe("moveHandler", () => {
  it("moves some and keeps the rest where it was", async () => {
    const { item, place } = await stocked(10);
    const to = await makeLocation(t.db, {
      name: `Box ${++boxes}`,
      kind: "box",
    });
    const result = await moveHandler(
      moveSchema.parse({
        itemId: item.id,
        fromLocationId: place.id,
        toLocationId: to.id,
        quantity: 3,
      }),
      context(),
    );
    expect(result.moved).toBe(3);
    const detail = await getItem(t.db, item.id);
    expect(detail.stock.map((s) => s.quantity).sort()).toEqual([3, 7]);
  });

  it("moves all of it without leaving an empty row behind", async () => {
    const { item, place } = await stocked(10);
    const to = await makeLocation(t.db, {
      name: `Box ${++boxes}`,
      kind: "box",
    });
    await moveHandler(
      moveSchema.parse({
        itemId: item.id,
        fromLocationId: place.id,
        toLocationId: to.id,
        quantity: 10,
      }),
      context(),
    );
    const detail = await getItem(t.db, item.id);
    expect(detail.stock).toHaveLength(1);
    expect(detail.stock[0]?.locationId).toBe(to.id);
  });

  it("moves the home of an item that has none here", async () => {
    const { item, place } = await stocked(0);
    await t.db.insert((await import("@/server/db/schema")).stock).values({
      itemId: item.id,
      locationId: place.id,
      qty: 0,
    });
    const to = await makeLocation(t.db, {
      name: `Box ${++boxes}`,
      kind: "box",
    });
    const result = await moveHandler(
      moveSchema.parse({
        itemId: item.id,
        fromLocationId: place.id,
        toLocationId: to.id,
        quantity: 0,
      }),
      context(),
    );
    expect(result).toEqual({ movementId: null, moved: 0 });
    const detail = await getItem(t.db, item.id);
    expect(detail.stock.map((s) => s.locationId)).toEqual([to.id]);
  });

  it("can be undone as a whole", async () => {
    const { item, place } = await stocked(10);
    const to = await makeLocation(t.db, {
      name: `Box ${++boxes}`,
      kind: "box",
    });
    const moved = await moveHandler(
      moveSchema.parse({
        itemId: item.id,
        fromLocationId: place.id,
        toLocationId: to.id,
        quantity: 4,
      }),
      context(),
    );
    await undoHandler({ movementId: moved.movementId as number }, context());
    const detail = await getItem(t.db, item.id);
    expect(detail.stock.find((s) => s.locationId === place.id)?.quantity).toBe(
      10,
    );
  });

  it("refuses the same place and a place that does not hold it", async () => {
    const { item, place } = await stocked(10);
    const same = await runAction(
      moveSchema,
      {
        itemId: item.id,
        fromLocationId: place.id,
        toLocationId: place.id,
        quantity: 1,
      },
      moveHandler,
      signedIn(),
    );
    expect(same.ok).toBe(false);
    const elsewhere = await makeLocation(t.db, {
      name: `Box ${++boxes}`,
      kind: "box",
    });
    const missing = await runAction(
      moveSchema,
      {
        itemId: item.id,
        fromLocationId: elsewhere.id,
        toLocationId: place.id,
        quantity: 1,
      },
      moveHandler,
      signedIn(),
    );
    expect(missing).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("refuses more than the place holds", async () => {
    const { item, place } = await stocked(3);
    const to = await makeLocation(t.db, {
      name: `Box ${++boxes}`,
      kind: "box",
    });
    const result = await runAction(
      moveSchema,
      {
        itemId: item.id,
        fromLocationId: place.id,
        toLocationId: to.id,
        quantity: 9,
      },
      moveHandler,
      signedIn(),
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "insufficient_stock" },
    });
  });
});

describe("archive and delete", () => {
  it("archives and restores", async () => {
    const { item } = await stocked(1);
    await archiveHandler(itemIdSchema.parse({ itemId: item.id }), context());
    expect((await getItem(t.db, item.id)).archivedAt).not.toBeNull();
    await unarchiveHandler({ itemId: item.id }, context());
    expect((await getItem(t.db, item.id)).archivedAt).toBeNull();
  });

  it("deletes an item with no history", async () => {
    const item = await makeItem(t.db);
    await deleteHandler({ itemId: item.id }, context());
    const again = await runAction(
      itemIdSchema,
      { itemId: item.id },
      deleteHandler,
      signedIn(),
    );
    expect(again).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("will not delete an item with history", async () => {
    const { item } = await stocked(5);
    const result = await runAction(
      itemIdSchema,
      { itemId: item.id },
      deleteHandler,
      signedIn(),
    );
    expect(result).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect((await getItem(t.db, item.id)).quantity).toBe(5);
  });
});

describe("supplierLinkHandler", () => {
  it("adds the first link as the primary and reads the code from the name", async () => {
    const item = await makeItem(t.db);
    await supplierLinkHandler(
      supplierLinkSchema.parse({
        itemId: item.id,
        supplier: "",
        productName: "Washer M4 (50PCS) - AB777",
        productCode: "",
        packQty: null,
        url: "https://store.example.com/p/washer?utm_source=x",
      }),
      context(),
    );
    const [link] = (await getItem(t.db, item.id)).supplierLinks;
    expect(link).toMatchObject({
      isPrimary: true,
      productCode: "AB777",
      packQty: 50,
      url: "https://store.example.com/p/washer",
    });
  });

  it("edits the link it is given", async () => {
    const item = await makeItem(t.db);
    const added = await supplierLinkHandler(
      supplierLinkSchema.parse({
        itemId: item.id,
        supplier: "",
        productName: "",
        productCode: "AB1",
        packQty: 10,
        url: "https://store.example.com/p/a",
      }),
      context(),
    );
    await supplierLinkHandler(
      supplierLinkSchema.parse({
        itemId: item.id,
        linkId: added.linkId,
        supplier: "Other shop",
        productName: "",
        productCode: "AB2",
        packQty: 20,
        url: "https://store.example.com/p/b",
      }),
      context(),
    );
    const links = (await getItem(t.db, item.id)).supplierLinks;
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      supplier: "Other shop",
      productCode: "AB2",
      packQty: 20,
    });
  });

  it("asks for an address", async () => {
    const item = await makeItem(t.db);
    const result = await runAction(
      supplierLinkSchema,
      {
        itemId: item.id,
        supplier: "",
        productName: "",
        productCode: "",
        packQty: null,
        url: "",
      },
      supplierLinkHandler,
      signedIn(),
    );
    expect(result).toMatchObject({
      ok: false,
      error: { fields: { url: "Enter the store address." } },
    });
  });

  it("refuses an address that is not http or https", async () => {
    const item = await makeItem(t.db);
    const result = await runAction(
      supplierLinkSchema,
      {
        itemId: item.id,
        supplier: "",
        productName: "",
        productCode: "",
        packQty: null,
        url: "ftp://x.example.com/a",
      },
      supplierLinkHandler,
      signedIn(),
    );
    expect(result.ok).toBe(false);
  });
});

describe("findStoreLinkHandler", () => {
  const fixture = (name: string) =>
    readFileSync(
      new URL(`../../../../test/fixtures/store/${name}`, import.meta.url),
      "utf8",
    );
  const ROUND =
    "https://uk.store.example.com/products/round-threaded-brass-heat-insert-nut";
  const routes: Record<string, string | Error> = {
    "https://store.example.com/sitemap.xml": fixture("sitemap-index.xml"),
    "https://uk.store.example.com/sitemap_products_1.xml": fixture(
      "sitemap-products.xml",
    ),
    [ROUND]: fixture("prefixed-variants.html"),
    [`${ROUND}?id=41000000000004`]: fixture("prefixed-variants.html"),
  };
  /** A stand-in store: only the listed addresses answer, everything else is a 404. */
  const store = (served: Record<string, string | Error> = routes) => ({
    fetch: async (input: string) => {
      const route = served[input];
      if (route instanceof Error) throw route;
      if (route === undefined) return new Response("", { status: 404 });
      return new Response(route, {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    },
  });
  const find = (
    itemId: string,
    query: string,
    served?: Record<string, string | Error>,
  ) =>
    findStoreLinkHandler(
      findStoreLinkSchema.parse({ itemId, query }),
      context(),
      { store: store(served) },
    );

  beforeEach(async () => {
    resetStoreIndexState();
    await setSetting(t.db, "storeHost", "store.example.com");
  });

  it("finds a code from the item's own name and spec, and fills the fields", async () => {
    const item = await makeItem(t.db, {
      name: "Heat-set insert",
      spec: "M3×5×4",
    });
    const result = await find(item.id, "AB012");
    expect(result).toEqual({
      status: "found",
      source: "store",
      fields: {
        supplier: "Bambu Lab",
        productName: expect.stringContaining("AB012"),
        productCode: "AB012",
        packQty: 20,
        url: `${ROUND}?id=41000000000004`,
      },
    });
    // Nothing is saved: the owner presses Save for that.
    expect((await getItem(t.db, item.id)).supplierLinks).toEqual([]);
  });

  it("offers the variants of a page when several fit, under the store's name", async () => {
    const item = await makeItem(t.db, { name: "Heat-set insert", spec: null });
    const result = await find(item.id, "Round Threaded Brass Heat-Insert Nut");
    expect(result.status).toBe("choose");
    if (result.status !== "choose") return;
    expect(result.supplier).toBe("Bambu Lab");
    // The name fits several store pages: the screen says "products", not "the page".
    expect(result.pages).toBeGreaterThan(1);
    expect(result.options.map((option) => option.productCode)).toContain(
      "AB012",
    );
  });

  it("carries a variant's own picture into its option", async () => {
    const item = await makeItem(t.db, { name: "Heat-set insert", spec: null });
    const result = await find(item.id, "Round Threaded Brass Heat-Insert Nut");
    if (result.status !== "choose") throw new Error("expected variants");
    const withPicture = result.options.find((o) => o.productCode === "AB012");
    expect(withPicture?.imageUrl).toBe(
      "https://cdn.example.net/1e8f844f148a.png",
    );
  });

  it("puts an address on another site in the address field as it is, cleaned", async () => {
    const item = await makeItem(t.db);
    const result = await find(
      item.id,
      "https://shop.example.net/item/insert?ref=a",
      {},
    );
    expect(result).toEqual({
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
  });

  it("looks up an address on the store like a pasted link", async () => {
    const item = await makeItem(t.db);
    const result = await find(item.id, `${ROUND}?id=41000000000004`);
    expect(result).toMatchObject({
      status: "found",
      source: "store",
      fields: { productCode: "AB012", packQty: 20 },
    });
  });

  it("keeps the address of a store page that names no product", async () => {
    const item = await makeItem(t.db);
    const page = "https://uk.store.example.com/products/plain";
    const result = await find(item.id, page, {
      [page]: "<html>No data</html>",
    });
    expect(result).toMatchObject({
      status: "found",
      source: "page-only",
      fields: { url: page, productCode: null },
    });
  });

  it("says why when nothing is found, for each reason", async () => {
    const named = await makeItem(t.db, { name: "Quantum flux capacitor" });
    expect(await find(named.id, "Quantum flux capacitor")).toEqual({
      status: "none",
      reason: "no_candidates",
    });
    // The store cannot be reached and the index holds nothing.
    resetStoreIndexState();
    expect(await find(named.id, "AB012", {})).toEqual({
      status: "none",
      reason: "store_unreachable",
    });
  });

  it("refuses an empty question and an item that does not exist", async () => {
    const item = await makeItem(t.db);
    expect(
      findStoreLinkSchema.safeParse({ itemId: item.id, query: "  " }).success,
    ).toBe(false);
    await expect(
      find("00000000-0000-4000-8000-000000000000", "AB012"),
    ).rejects.toMatchObject({ name: expect.stringMatching(/NotFound/) });
  });

  describe("from the item form, against what is typed and not yet saved", () => {
    const findText = (
      input: { query: string; name?: string; spec?: string },
      served?: Record<string, string | Error>,
    ) =>
      findStoreTextHandler(findStoreTextSchema.parse(input), context(), {
        store: store(served),
      });

    it("reads the form's Name and Spec as they are typed, spelled any way", async () => {
      const before = (await t.db.select({ id: items.id }).from(items)).length;
      const result = await findText({
        query: "AB012",
        name: "Heat-set insert",
        spec: "M3 x 5 x 4",
      });
      expect(result).toMatchObject({
        status: "found",
        source: "store",
        fields: { productCode: "AB012", packQty: 20 },
      });
      // Nothing was saved anywhere.
      expect((await t.db.select({ id: items.id }).from(items)).length).toBe(
        before,
      );
    });

    it("needs a name for a code the index does not know when the form's Name is empty, and goes on once it is typed", async () => {
      expect(await findText({ query: "ZZ999" })).toEqual({
        status: "none",
        reason: "name_needed",
      });
      expect(await findText({ query: "ZZ999", name: "  ", spec: "" })).toEqual({
        status: "none",
        reason: "name_needed",
      });
      const named = await findText({ query: "ZZ999", name: "Heat-set insert" });
      expect(named).not.toMatchObject({ reason: "name_needed" });
    });

    it("looks up an address and keeps another shop's as it is, with no name at all", async () => {
      expect(
        await findText({ query: "https://shop.example.net/item/insert?ref=a" }),
      ).toMatchObject({
        status: "found",
        source: "other-site",
        fields: { url: "https://shop.example.net/item/insert" },
      });
      expect(
        await findText({ query: `${ROUND}?id=41000000000004` }),
      ).toMatchObject({
        status: "found",
        source: "store",
        fields: { productCode: "AB012" },
      });
    });

    it("offers the variants of the pages that fit, and says so when the store cannot be reached", async () => {
      const several = await findText({
        query: "Round Threaded Brass Heat-Insert Nut",
      });
      expect(several.status).toBe("choose");
      if (several.status === "choose") {
        expect(several.pages).toBeGreaterThan(1);
      }
      resetStoreIndexState();
      expect(await findText({ query: "AB012", name: "Insert" }, {})).toEqual({
        status: "none",
        reason: "store_unreachable",
      });
    });

    it("refuses an empty question", () => {
      expect(findStoreTextSchema.safeParse({ query: " " }).success).toBe(false);
    });
  });
});

describe("the Barcodes card's actions", () => {
  const remember = (input: Record<string, unknown>) =>
    runAction(rememberBarcodeSchema, input, rememberBarcodeHandler, signedIn());
  const forget = (input: Record<string, unknown>) =>
    runAction(forgetBarcodeSchema, input, forgetBarcodeHandler, signedIn());
  const named = () =>
    makeItem(t.db, { name: "Heat-set insert", spec: "M3×5×4" });

  it("remembers a typed barcode with source typed, and answers with the card's rows", async () => {
    const item = await named();
    const result = await remember({
      itemId: item.id,
      text: " 5 012345 678917 ",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toMatchObject({
      added: true,
      text: "5012345678917",
      name: "Heat-set insert M3×5×4",
    });
    const [stored] = await listBarcodes(t.db, item.id);
    expect(stored).toMatchObject({ text: "5012345678917", source: "typed" });
    expect(result.data.rows).toEqual([
      {
        id: stored?.id,
        text: "5012345678917",
        source: "typed",
        // The date is written here, on the server, as text.
        came: `Typed in, ${formatLooseDate(stored?.createdAt as Date)}`,
        alsoOn: [],
      },
    ]);
  });

  it("keeps the source it is given, so an Undo gives a removed photo barcode its source back", async () => {
    const item = await named();
    const first = await remember({
      itemId: item.id,
      text: "0012345678905",
      source: "photo",
    });
    expect(first.ok && first.data.rows[0]?.source).toBe("photo");
    expect(first.ok && first.data.rows[0]?.came).toMatch(
      /^Read from its photo when it was added, /,
    );
    const removed = await forget({
      itemId: item.id,
      barcodeId: first.ok ? first.data.barcodeId : "",
    });
    expect(removed).toMatchObject({
      ok: true,
      data: {
        removed: { text: "0012345678905", source: "photo" },
        name: "Heat-set insert M3×5×4",
        rows: [],
      },
    });
    expect(await listBarcodes(t.db, item.id)).toEqual([]);
    const back = await remember({
      itemId: item.id,
      text: "0012345678905",
      source: removed.ok ? removed.data.removed.source : "typed",
    });
    expect(back.ok && back.data.added).toBe(true);
    expect((await listBarcodes(t.db, item.id))[0]?.source).toBe("photo");
  });

  it("says the item already has it, with no second row", async () => {
    const item = await named();
    await remember({ itemId: item.id, text: "5012345678924" });
    const again = await remember({
      itemId: item.id,
      text: "5012345678924",
      source: "scan",
    });
    expect(again).toMatchObject({ ok: true, data: { added: false } });
    expect(await listBarcodes(t.db, item.id)).toHaveLength(1);
  });

  it("shows the other items that carry the same barcode, by name and page", async () => {
    const one = await named();
    const two = await makeItem(t.db, { name: "Hex nut", spec: "M4" });
    await remember({ itemId: two.id, text: "BX-4417-M3" });
    const result = await remember({ itemId: one.id, text: "bx-4417-m3" });
    expect(result.ok && result.data.rows[0]?.alsoOn).toEqual([
      { name: "Hex nut M4", href: `/i/${two.id}` },
    ]);
  });

  it("refuses with the sentence: words, a Bindex code, an archived item, the 21st", async () => {
    const item = await named();
    expect(
      await remember({ itemId: item.id, text: "heat insert" }),
    ).toMatchObject({
      ok: false,
      error: {
        message:
          "That reads as words, not a barcode. Type the digits under the bars, or scan them.",
      },
    });
    expect(await remember({ itemId: item.id, text: "7K2Q9X" })).toMatchObject({
      ok: false,
      error: { code: "validation_error" },
    });
    for (let i = 0; i < 20; i += 1) {
      await remember({ itemId: item.id, text: `PK-4417-${i}` });
    }
    expect(
      await remember({ itemId: item.id, text: "PK-4417-X" }),
    ).toMatchObject({
      ok: false,
      error: {
        message:
          "Heat-set insert M3×5×4 already has 20 barcodes. Remove one before adding another.",
      },
    });
    const archived = await makeItem(t.db, {
      name: "Old insert",
      archivedAt: new Date(),
    });
    expect(
      await remember({ itemId: archived.id, text: "PK-4417-Y" }),
    ).toMatchObject({
      ok: false,
      error: {
        message: "Old insert is archived. Restore it before adding a barcode.",
      },
    });
  });

  it("lets an archived item's barcode be removed", async () => {
    const item = await named();
    const made = await remember({ itemId: item.id, text: "PK-4418-A" });
    await t.db
      .update(items)
      .set({ archivedAt: new Date() })
      .where(eq(items.id, item.id));
    const result = await forget({
      itemId: item.id,
      barcodeId: made.ok ? made.data.barcodeId : "",
    });
    expect(result.ok).toBe(true);
  });

  it("says the barcode is no longer there for one removed already or one of another item", async () => {
    const one = await named();
    const two = await named();
    const made = await remember({ itemId: one.id, text: "PK-4419-A" });
    const id = made.ok ? made.data.barcodeId : "";
    const wrongItem = await forget({ itemId: two.id, barcodeId: id });
    expect(wrongItem).toMatchObject({
      ok: false,
      error: { message: "That barcode is no longer on this item." },
    });
    expect((await forget({ itemId: one.id, barcodeId: id })).ok).toBe(true);
    expect(await forget({ itemId: one.id, barcodeId: id })).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });

  it("refuses an item that does not exist", async () => {
    expect(
      await remember({
        itemId: "5d328c92-88bb-416d-9a55-84637d251381",
        text: "PK-4419-B",
      }),
    ).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});
