import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { photos } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { resetEnvCache } from "@/server/env";
import { createApiFixtures } from "@/server/http/test-harness";
import { waitForExtraction } from "@/server/services/intake";
import { createLocation } from "@/server/services/locations";
import { storePhoto } from "@/server/services/media";
import { makeMediaDir, makePlainPhoto } from "@/server/services/media.fixtures";
import { setSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser } from "../../../../../test/helpers/factories";
import * as commit from "./[id]/commit/route";
import * as extract from "./[id]/extract/route";
import * as lookup from "./[id]/lookup/route";
import * as one from "./[id]/route";
import * as collection from "./route";

vi.mock("next/server", () => ({ connection: async () => {} }));
const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

// The store is never contacted: a lookup that would need the network is
// answered by this stub, and everything else in the module is the real one.
const lookUp = vi.hoisted(() => vi.fn());
const findProduct = vi.hoisted(() => vi.fn());
vi.mock("@/server/services/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/services/store")>()),
  lookUpProductUrl: lookUp,
  findStoreProduct: findProduct,
}));

const t = setupTestDb();
let api: Awaited<ReturnType<typeof createApiFixtures>>;
let mediaDir: string;
let shelf: { id: string };

beforeAll(async () => {
  mediaDir = await makeMediaDir();
  process.env.MEDIA_DIR = mediaDir;
  process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex_unused";
  // Reading with a vision model would call the Anthropic API; keep it off.
  delete process.env.ANTHROPIC_API_KEY;
  resetEnvCache();
});

afterAll(async () => {
  await rm(mediaDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await resetData(t.db);
  lookUp.mockReset();
  findProduct.mockReset();
  for (const entry of await readdir(mediaDir)) {
    await rm(path.join(mediaDir, entry), { recursive: true, force: true });
  }
  holder.db = t.db as Database;
  api = await createApiFixtures(t.db, (await makeUser(t.db)).id);
  await setSetting(t.db, "storeHost", "store.example.com");
  shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf A" });
});

const create = async (body: unknown = {}) => {
  const answer = await api.call(collection.POST, {
    method: "POST",
    path: "/intakes",
    body,
  });
  expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  return answer.body;
};
const id = (value: string) => ({ params: { id: value } });
const addPhoto = async (intakeId: string) =>
  storePhoto(t.db, { bytes: await makePlainPhoto(), intakeId });

describe("POST, GET and PATCH /intakes", () => {
  it("starts a draft with some fields set and reads it back", async () => {
    const draft = await create({
      name: "M3 screws",
      kind: "part",
      quantity: 100,
    });
    expect(draft).toMatchObject({
      status: "draft",
      draft: { name: "M3 screws", kind: "part", quantity: 100 },
      extraction: { status: "idle" },
      photos: [],
    });
    const read = await api.call(one.GET, {
      path: "/x",
      ...id(draft.id),
      as: "read",
    });
    expect(read.body).toEqual(draft);
  });

  it("edits fields, merges the supplier field by field, and refuses unknown fields", async () => {
    const draft = await create();
    const first = await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      ...id(draft.id),
      body: {
        name: "Nut",
        supplier: { url: "https://store.example.com/p/nut" },
      },
    });
    const second = await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      ...id(draft.id),
      body: { supplier: { packQty: 50 } },
    });
    expect(first.status).toBe(200);
    expect(second.body.draft.supplier).toEqual({
      url: "https://store.example.com/p/nut",
      packQty: 50,
    });
    const bad = await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      ...id(draft.id),
      body: { colour: "red" },
    });
    expect(bad.status).toBe(400);
    const nested = await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      ...id(draft.id),
      body: { supplier: { colour: "red" } },
    });
    expect(nested.status).toBe(400);
    const range = await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      ...id(draft.id),
      body: { quantity: -1 },
    });
    expect(range.status).toBe(400);
  });

  it("keeps a chosen picture with the draft, and refuses one Bindex cannot draw", async () => {
    const draft = await create();
    expect(draft.draft.pictureChoice).toBeNull();
    const choice = {
      source: "drawing",
      drawing: {
        type: "insert",
        thread: "M2",
        length: 3,
        outerDiameter: 4,
        material: "brass",
      },
    };
    const set = await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      ...id(draft.id),
      body: { pictureChoice: choice },
    });
    expect(set.status).toBe(200);
    expect(set.body.draft.pictureChoice).toEqual(choice);
    const read = await api.call(one.GET, {
      path: "/x",
      ...id(draft.id),
      as: "read",
    });
    expect(read.body.draft.pictureChoice).toEqual(choice);
    const bad = await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      ...id(draft.id),
      body: {
        pictureChoice: {
          source: "drawing",
          drawing: { ...choice.drawing, length: 3.2 },
        },
      },
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.issues[0].path).toBe(
      "pictureChoice.drawing.length",
    );
    const cleared = await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      ...id(draft.id),
      body: { pictureChoice: null },
    });
    expect(cleared.body.draft.pictureChoice).toBeNull();
  });

  it("answers 404 for an unknown or malformed id and lists open drafts", async () => {
    expect(
      (
        await api.call(one.GET, {
          path: "/x",
          ...id("11111111-1111-4111-8111-111111111111"),
        })
      ).status,
    ).toBe(404);
    expect(
      (await api.call(one.GET, { path: "/x", ...id("nope") })).status,
    ).toBe(404);
    const a = await create({ name: "A" });
    const listed = await api.call(collection.GET, {
      path: "/intakes",
      as: "read",
    });
    expect(listed.body.items.map((i: { id: string }) => i.id)).toEqual([a.id]);
    expect(listed.body.nextCursor).toBeNull();
  });
});

describe("POST /intakes/{id}/extract", () => {
  it("answers 202 at once, then the reading finishes without a vision key", async () => {
    const draft = await create();
    await addPhoto(draft.id);
    const started = await api.call(extract.POST, {
      method: "POST",
      path: "/x",
      ...id(draft.id),
    });
    expect(started.status).toBe(202);
    // The reading runs detached; on a fast database it can already be done.
    expect(["running", "done"]).toContain(started.body.extraction.status);
    await waitForExtraction(draft.id);
    const done = await api.call(one.GET, {
      path: "/x",
      ...id(draft.id),
      as: "read",
    });
    expect(done.body.extraction).toMatchObject({
      status: "done",
      result: { visionEnabled: false, barcodes: [] },
    });
    expect(done.body.photos).toHaveLength(1);
  });

  it("refuses when there are no photos", async () => {
    const draft = await create();
    const answer = await api.call(extract.POST, {
      method: "POST",
      path: "/x",
      ...id(draft.id),
    });
    expect(answer.status).toBe(400);
    expect(answer.body.error.message).toMatch(/photo/i);
  });
});

describe("POST /intakes/{id}/lookup", () => {
  it("fills the draft's supplier from a matched page", async () => {
    const draft = await create({
      supplier: { supplier: "Example Store", packQty: 10 },
    });
    lookUp.mockResolvedValue({
      status: "matched",
      proposal: {
        supplier: "Example Store",
        productName: "M3 screw 100 pack",
        productCode: "AB012",
        variantId: null,
        url: "https://store.example.com/products/m3-screw",
        packQty: null,
        priceMinor: 499,
        currency: "EUR",
        imageUrl: null,
        available: true,
      },
    });
    const answer = await api.call(lookup.POST, {
      method: "POST",
      path: "/x",
      ...id(draft.id),
      body: { url: "https://store.example.com/products/m3-screw" },
    });
    expect(answer.status).toBe(200);
    expect(answer.body.match.status).toBe("matched");
    expect(answer.body.intake.draft.supplier).toEqual({
      supplier: "Example Store",
      productName: "M3 screw 100 pack",
      productCode: "AB012",
      variantId: null,
      url: "https://store.example.com/products/m3-screw",
      packQty: null,
      priceMinor: 499,
      currency: "EUR",
      imageUrl: null,
    });
    expect(lookUp).toHaveBeenCalledWith(
      expect.anything(),
      "https://store.example.com/products/m3-screw",
    );
  });

  it("replaces the supplier wholesale when a different link is pasted (Change link)", async () => {
    const draft = await create({
      supplier: {
        supplier: "Example Store",
        productName: "Old product",
        productCode: "OLD1",
        variantId: "111",
        url: "https://store.example.com/products/old",
        packQty: 50,
        priceMinor: 1299,
        currency: "EUR",
        imageUrl: "https://store.example.com/images/old.jpg",
      },
    });
    lookUp.mockResolvedValue({
      status: "matched",
      proposal: {
        supplier: "Example Store",
        productName: "New product",
        productCode: null,
        variantId: null,
        url: "https://store.example.com/products/new",
        packQty: null,
        priceMinor: null,
        currency: null,
        imageUrl: null,
        available: true,
      },
    });
    const answer = await api.call(lookup.POST, {
      method: "POST",
      path: "/x",
      ...id(draft.id),
      body: { url: "https://store.example.com/products/new" },
    });
    expect(answer.status).toBe(200);
    const supplier = answer.body.intake.draft.supplier;
    expect(supplier).toMatchObject({
      productName: "New product",
      url: "https://store.example.com/products/new",
    });
    // Nothing of the earlier link survives next to the new URL.
    for (const key of [
      "productCode",
      "variantId",
      "packQty",
      "priceMinor",
      "currency",
      "imageUrl",
    ]) {
      expect(supplier[key] ?? null, key).toBeNull();
    }
  });

  it("finds a product from typed text, reading it against the draft's name, size and pack size", async () => {
    const draft = await create({
      name: "Heat-set insert",
      spec: "M3×5×4",
      supplier: { packQty: 20 },
    });
    findProduct.mockResolvedValue({
      status: "matched",
      proposal: {
        supplier: "Example Store",
        productName: "M3x5x4 Round Nut (20PCS) - AB012",
        productCode: "AB012",
        variantId: "41000000000004",
        url: "https://store.example.com/products/round-nut?id=41000000000004",
        packQty: 20,
        priceMinor: 125,
        currency: "GBP",
        imageUrl: null,
        available: true,
      },
    });
    const answer = await api.call(lookup.POST, {
      method: "POST",
      path: "/x",
      ...id(draft.id),
      body: { query: "b-ab012" },
    });
    expect(answer.status).toBe(200);
    expect(findProduct).toHaveBeenCalledWith(expect.anything(), "b-ab012", {
      name: "Heat-set insert",
      spec: "M3×5×4",
      packQty: 20,
    });
    expect(lookUp).not.toHaveBeenCalled();
    expect(answer.body.match.status).toBe("matched");
    expect(answer.body.intake.draft.supplier).toMatchObject({
      productCode: "AB012",
      variantId: "41000000000004",
      packQty: 20,
    });
  });

  it("fills an empty name and spec from the matched variant, and never replaces what is there", async () => {
    const proposal = {
      supplier: "Example Store",
      productName: "M4x10 BHCS Machine Screw (10PCS) - AA175",
      productCode: "AA175",
      variantId: "1",
      url: "https://store.example.com/products/bhcs",
      packQty: 10,
      priceMinor: 199,
      currency: "GBP",
      imageUrl: null,
      available: true,
    };
    findProduct.mockResolvedValue({ status: "matched", proposal });
    const call = (draftId: string) =>
      api.call(lookup.POST, {
        method: "POST",
        path: "/x",
        ...id(draftId),
        body: { query: "M4x10 BHCS Machine Screw" },
      });

    const empty = await create();
    const filled = await call(empty.id);
    expect(filled.status).toBe(200);
    expect(filled.body.intake.draft).toMatchObject({
      name: "BHCS Machine Screw",
      spec: "M4x10",
    });

    const typed = await create({ name: "Screws", spec: "M4" });
    const kept = await call(typed.id);
    expect(kept.body.intake.draft).toMatchObject({
      name: "Screws",
      spec: "M4",
      supplier: { productCode: "AA175" },
    });
  });

  const bhcs = {
    supplier: "Example Store",
    productName: "M4x10 BHCS Machine Screw (10PCS) - AA175",
    productCode: "AA175",
    variantId: "1",
    url: "https://store.example.com/products/bhcs",
    packQty: 10,
    priceMinor: 199,
    currency: "GBP",
    imageUrl: null,
    available: true,
  };
  const nut = {
    ...bhcs,
    productName: "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
    productCode: "AB012",
    variantId: "2",
    url: "https://store.example.com/products/nut",
    packQty: 20,
  };

  it("keeps a name and size set while the store lookup runs (the draft is read again after the lookup)", async () => {
    const draft = await create();
    // A store that answers slowly: the answer is held until the test lets it go.
    let answer: (match: unknown) => void = () => {};
    findProduct.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const pending = api.call(lookup.POST, {
      method: "POST",
      path: "/x",
      ...id(draft.id),
      body: { query: "M4x10 BHCS Machine Screw" },
    });
    await vi.waitFor(() => expect(findProduct).toHaveBeenCalled());
    // The owner names the item while the store is still looking.
    const edited = await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      ...id(draft.id),
      body: { name: "My screws", spec: "M4" },
    });
    expect(edited.status).toBe(200);
    answer({ status: "matched", proposal: bhcs });

    const done = await pending;
    expect(done.status).toBe(200);
    expect(done.body.intake.draft).toMatchObject({
      name: "My screws",
      spec: "M4",
      supplier: { productCode: "AA175" },
    });
    const read = await api.call(one.GET, {
      path: "/x",
      ...id(draft.id),
      as: "read",
    });
    expect(read.body.draft).toMatchObject({ name: "My screws", spec: "M4" });
  });

  it("a second Find for another product replaces the name and size the first one filled, and never what was typed", async () => {
    const call = (draftId: string, proposal: unknown) => {
      findProduct.mockResolvedValue({ status: "matched", proposal });
      return api.call(lookup.POST, {
        method: "POST",
        path: "/x",
        ...id(draftId),
        body: { query: "anything" },
      });
    };

    const draft = await create();
    const first = await call(draft.id, bhcs);
    expect(first.body.intake.draft).toMatchObject({
      name: "BHCS Machine Screw",
      spec: "M4x10",
    });
    const second = await call(draft.id, nut);
    expect(second.body.intake.draft).toMatchObject({
      name: "Brass Heat-Insert Nut",
      spec: "M3x5x4",
      supplier: { productCode: "AB012" },
    });

    // A name the owner changed after the first Find is theirs.
    const own = await create();
    await call(own.id, bhcs);
    await api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      ...id(own.id),
      body: { name: "Machine screws, black" },
    });
    const kept = await call(own.id, nut);
    expect(kept.body.intake.draft).toMatchObject({
      name: "Machine screws, black",
      spec: "M3x5x4", // the size was still the first match's
    });
  });

  it("says why typed text found nothing, and leaves the draft as it was", async () => {
    const draft = await create({ name: "Keep" });
    findProduct.mockResolvedValue({ status: "none", reason: "name_needed" });
    const answer = await api.call(lookup.POST, {
      method: "POST",
      path: "/x",
      ...id(draft.id),
      body: { query: "AB012" },
    });
    expect(answer.status).toBe(200);
    expect(answer.body.match).toEqual({
      status: "none",
      reason: "name_needed",
    });
    expect(answer.body.intake.draft).toEqual(draft.draft);
  });

  it("takes a url or a query, and nothing else", async () => {
    const draft = await create();
    for (const body of [{}, { query: "" }, { query: "  " }]) {
      const answer = await api.call(lookup.POST, {
        method: "POST",
        path: "/x",
        ...id(draft.id),
        body,
      });
      expect(answer.status, JSON.stringify(body)).toBe(400);
    }
    expect(findProduct).not.toHaveBeenCalled();
    expect(lookUp).not.toHaveBeenCalled();
  });

  it("returns the choices without changing the draft", async () => {
    const draft = await create({ name: "Keep" });
    lookUp.mockResolvedValue({
      status: "choose",
      choices: [
        {
          url: "https://store.example.com/p/x",
          handle: "x",
          productName: "X",
          imageUrl: null,
          variants: [],
        },
      ],
    });
    const answer = await api.call(lookup.POST, {
      method: "POST",
      path: "/x",
      ...id(draft.id),
      body: { url: "https://store.example.com/p/x" },
    });
    expect(answer.body.match.status).toBe("choose");
    expect(answer.body.intake.draft).toEqual(draft.draft);
  });

  it("passes a service failure through, and validates the body", async () => {
    const draft = await create();
    const { ValidationError } = await import("@/server/errors");
    lookUp.mockRejectedValue(
      new ValidationError("That link is not on the store"),
    );
    const off = await api.call(lookup.POST, {
      method: "POST",
      path: "/x",
      ...id(draft.id),
      body: { url: "https://evil.example.org/x" },
    });
    expect(off.status).toBe(400);
    expect(
      (
        await api.call(lookup.POST, {
          method: "POST",
          path: "/x",
          ...id(draft.id),
          body: {},
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api.call(lookup.POST, {
          method: "POST",
          path: "/x",
          ...id("11111111-1111-4111-8111-111111111111"),
          body: { url: "https://store.example.com/x" },
        })
      ).status,
    ).toBe(404);
  });
});

describe("POST /intakes/{id}/commit and DELETE /intakes/{id}", () => {
  it("lists what is missing when the draft is incomplete", async () => {
    const draft = await create({ name: "Only a name" });
    const answer = await api.call(commit.POST, {
      method: "POST",
      path: "/x",
      ...id(draft.id),
    });
    expect(answer.status).toBe(400);
    expect(
      answer.body.error.details.issues.map((i: { path: string }) => i.path),
    ).toEqual(expect.arrayContaining(["quantity", "locationId"]));
  });

  it("turns a finished draft into an item with its photo, once", async () => {
    const draft = await create({
      name: "M3 screw",
      kind: "part",
      spec: "M3 x 8",
      quantity: 40,
      locationId: shelf.id,
    });
    const photo = await addPhoto(draft.id);
    const done = await api.call(commit.POST, {
      method: "POST",
      path: "/x",
      ...id(draft.id),
    });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body).toMatchObject({
      name: "M3 screw",
      quantity: 40,
      stock: [{ locationId: shelf.id, quantity: 40 }],
      photos: [photo.id],
    });
    expect(done.body.recentMovements[0].actor).toMatch(/^token:/);

    expect(
      (
        await api.call(commit.POST, {
          method: "POST",
          path: "/x",
          ...id(draft.id),
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await api.call(one.DELETE, {
          method: "DELETE",
          path: "/x",
          ...id(draft.id),
        })
      ).status,
    ).toBe(409);
    const read = await api.call(one.GET, { path: "/x", ...id(draft.id) });
    expect(read.body).toMatchObject({
      status: "done",
      createdItemId: done.body.id,
    });
  });

  it("discards a draft, idempotently", async () => {
    const draft = await create({ name: "Never mind" });
    const first = await api.call(one.DELETE, {
      method: "DELETE",
      path: "/x",
      ...id(draft.id),
    });
    expect(first.body.status).toBe("discarded");
    const second = await api.call(one.DELETE, {
      method: "DELETE",
      path: "/x",
      ...id(draft.id),
    });
    expect(second.status).toBe(200);
    expect(
      (
        await api.call(commit.POST, {
          method: "POST",
          path: "/x",
          ...id(draft.id),
        })
      ).status,
    ).toBe(409);
    expect(
      (await api.call(collection.GET, { path: "/intakes" })).body.items,
    ).toHaveLength(0);
  });

  it("needs the write scope", async () => {
    const draft = await create();
    expect(
      (
        await api.call(commit.POST, {
          method: "POST",
          path: "/x",
          ...id(draft.id),
          as: "read",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await api.call(collection.POST, {
          method: "POST",
          path: "/x",
          body: {},
          as: "print",
        })
      ).status,
    ).toBe(403);
  });
});

describe("barcodes in a draft (design-spec amendment 45)", () => {
  const patch = (draftId: string, body: unknown) =>
    api.call(one.PATCH, {
      method: "PATCH",
      path: "/x",
      ...id(draftId),
      body,
    });

  it("takes barcodes and barcodeChoices on POST and PATCH, and a patch replaces the whole map", async () => {
    const draft = await create({ barcodes: ["5012345678900"] });
    expect(draft.draft).toMatchObject({
      barcodes: ["5012345678900"],
      barcodeChoices: {},
    });
    const first = await patch(draft.id, {
      barcodeChoices: { "012345678905": false, "BX-4417-M3": true },
    });
    expect(first.status).toBe(200);
    expect(first.body.draft.barcodeChoices).toEqual({
      "00012345678905": false,
      "BX-4417-M3": true,
    });
    const second = await patch(draft.id, { barcodeChoices: {} });
    expect(second.body.draft.barcodeChoices).toEqual({});
    expect(second.body.draft.barcodes).toEqual(["5012345678900"]);
  });

  it("refuses a barcode that cannot be one, with its sentence", async () => {
    const draft = await create();
    const carried = await patch(draft.id, { barcodes: ["7K2Q9X"] });
    expect(carried.status).toBe(400);
    expect(JSON.stringify(carried.body.error.details)).toContain(
      "That reads as a Bindex code",
    );
    const choice = await patch(draft.id, {
      barcodeChoices: { "heat insert": true },
    });
    expect(choice.status).toBe(400);
    expect(JSON.stringify(choice.body.error.details)).toContain(
      "That reads as words, not a barcode.",
    );
  });

  it("commit remembers the carried barcode with source api, in the commit's transaction", async () => {
    const draft = await create({
      name: "M3 screw",
      kind: "part",
      quantity: 40,
      locationId: shelf.id,
      barcodes: ["5012345678900"],
    });
    const done = await api.call(commit.POST, {
      method: "POST",
      path: "/x",
      ...id(draft.id),
    });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body.barcodes).toEqual([
      expect.objectContaining({ text: "5012345678900", source: "api" }),
    ]);
  });

  it("commit refuses more than 20 ticked, with the sentence, and saves nothing", async () => {
    const draft = await create({
      name: "M3 screw",
      kind: "part",
      quantity: 40,
      locationId: shelf.id,
      barcodes: Array.from({ length: 20 }, (_, i) => `PK-${1000 + i}-X`),
    });
    const photo = await addPhoto(draft.id);
    await t.db
      .update(photos)
      .set({ decoded: [{ format: "EAN13", text: "5012345678917" }] })
      .where(eq(photos.id, photo.id));
    const answer = await api.call(commit.POST, {
      method: "POST",
      path: "/x",
      ...id(draft.id),
    });
    expect(answer.status).toBe(400);
    expect(answer.body.error.message).toBe(
      "An item keeps at most 20 barcodes. Untick some before saving.",
    );
    const read = await api.call(one.GET, { path: "/x", ...id(draft.id) });
    expect(read.body.status).toBe("draft");
  });
});
