import { readFileSync } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
  fitLabel,
  fitWarnings,
  PART_TEMPLATE,
  partLabel,
} from "@/lib/labels";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeItem, makeLocation } from "../../../test/helpers/factories";
import {
  intakes,
  items,
  photos,
  publicCodes,
  stock,
  stockMovements,
  supplierLinks,
} from "../db/schema";
import { resetEnvCache } from "../env";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import {
  ABANDONED_AFTER_MS,
  collectProductCodes,
  commitIntake,
  createIntake,
  discardAbandonedIntakes,
  discardIntake,
  EXTRACTION_STALE_MS,
  type ExtractionDeps,
  getIntake,
  INTERRUPTED_MESSAGE,
  listOpenIntakes,
  startExtraction,
  storeMatchPatch,
  sweepStaleExtractions,
  updateIntakeDraft,
  waitForExtraction,
} from "./intake";
import { archiveLocation, deleteLocation } from "./locations";
import { storePhoto } from "./media";
import { makeMediaDir, makePlainPhoto, makeQrPng } from "./media.fixtures";
import { setSetting } from "./settings";
import { resetStoreIndexState } from "./store/products";
import type { PackagingReading, VisionClient } from "./vision";

const t = setupTestDb();
let mediaDir: string;

beforeAll(async () => {
  mediaDir = await makeMediaDir();
  process.env.MEDIA_DIR = mediaDir;
  process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex_unused";
  resetEnvCache();
});

afterAll(async () => {
  await rm(mediaDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await resetData(t.db);
  resetStoreIndexState();
  for (const entry of await readdir(mediaDir)) {
    await rm(path.join(mediaDir, entry), { recursive: true, force: true });
  }
  await setSetting(t.db, "storeHost", "store.example.com");
});

// --- Helpers ---------------------------------------------------------------------------

let photoCounter = 0;
async function addPhoto(intakeId: string) {
  photoCounter += 1;
  return storePhoto(t.db, {
    bytes: await makePlainPhoto(600 + photoCounter, 480),
    intakeId,
  });
}
async function addQrPhoto(intakeId: string, text: string) {
  return storePhoto(t.db, { bytes: await makeQrPng(text), intakeId });
}

const READING: PackagingReading = {
  productName: "Round Threaded Brass Heat-Insert Nut M3x5x4 (20PCS) - AB012",
  name: "Heat-set insert",
  spec: "M3×5×4",
  material: "Brass",
  packQty: 20,
  productCode: "AB012",
  brand: "Example Supply",
  kind: "part",
  notes: "Pitch 0.5",
  confidence: "high",
};

function visionClient(reply: () => Promise<unknown>) {
  const create = vi.fn(async () => reply());
  return {
    client: { beta: { messages: { create } } } as unknown as VisionClient,
    create,
  };
}
const okMessage = (reading: PackagingReading = READING) => ({
  stop_reason: "end_turn",
  stop_details: null,
  content: [{ type: "text", text: JSON.stringify(reading) }],
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const PAGE = `<script type="application/ld+json">${JSON.stringify({
  "@type": "ProductGroup",
  name: "Brass Heat-Set Insert Nut",
  hasVariant: [
    {
      "@type": "Product",
      sku: "41000000000001",
      name: "M2x3.5x4 Brass Heat-Set Insert Nut (20PCS) - AB009",
      offers: {
        url: "https://uk.store.example.com/products/round-threaded-brass-heat-insert-nut?id=41000000000001",
        price: "1.19",
        priceCurrency: "GBP",
        availability: "https://schema.org/InStock",
      },
    },
    {
      "@type": "Product",
      sku: "41000000000002",
      name: "M3x5x4 Brass Heat-Set Insert Nut (20PCS) - AB012",
      offers: {
        url: "https://uk.store.example.com/products/round-threaded-brass-heat-insert-nut?id=41000000000002",
        price: "1.25",
        priceCurrency: "GBP",
        availability: "https://schema.org/InStock",
      },
    },
  ],
})}</script>`;
const PRODUCT_URL =
  "https://uk.store.example.com/products/round-threaded-brass-heat-insert-nut";
const SITEMAP_ROUTES: Record<string, string> = {
  "https://store.example.com/sitemap.xml": `<sitemapindex><sitemap><loc>https://uk.store.example.com/sitemap_products_1.xml</loc></sitemap></sitemapindex>`,
  "https://uk.store.example.com/sitemap_products_1.xml": `<urlset><url><loc>${PRODUCT_URL}</loc></url><url><loc>https://uk.store.example.com/products/hex-nut</loc></url></urlset>`,
  [PRODUCT_URL]: PAGE,
  [`${PRODUCT_URL}?id=41000000000002`]: PAGE,
};

function fakeStore(routes: Record<string, string | number> = SITEMAP_ROUTES) {
  const requested: string[] = [];
  const store = {
    fetch: async (input: string) => {
      requested.push(input);
      const route = routes[input];
      if (typeof route === "number") return new Response("", { status: route });
      if (route === undefined) return new Response("", { status: 404 });
      return new Response(route, {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    },
  };
  return { store, requested };
}

/** Starts a reading and waits for the detached work to finish. */
async function extract(id: string, deps: ExtractionDeps) {
  const started = await startExtraction(t.db, id, deps);
  await waitForExtraction(id);
  return { started, finished: await getIntake(t.db, id) };
}

const noVision: ExtractionDeps["vision"] = { enabled: false };

// --- The draft ----------------------------------------------------------------------------

describe("createIntake, getIntake and updateIntakeDraft", () => {
  it("starts an empty draft of a part with no photos and nothing extracted", async () => {
    const created = await createIntake(t.db);
    expect(created).toMatchObject({
      status: "draft",
      createdItemId: null,
      photos: [],
      storeProposal: null,
      extraction: {
        status: "idle",
        error: null,
        startedAt: null,
        result: null,
      },
    });
    expect(created.draft).toEqual({
      kind: "part",
      name: null,
      spec: null,
      material: null,
      category: null,
      brand: null,
      notes: null,
      quantity: null,
      minQty: null,
      labelQty: null,
      pictureChoice: null,
      locationId: null,
      primaryPhotoId: null,
      supplier: null,
      barcodes: [],
      barcodeChoices: {},
    });
    expect(await getIntake(t.db, created.id)).toEqual(created);
  });

  it("returns NotFound for an unknown or malformed id", async () => {
    await expect(
      getIntake(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(getIntake(t.db, "nope")).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateIntakeDraft(t.db, "nope", {})).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("changes only the fields given, trims text, and turns blanks into null", async () => {
    const { id } = await createIntake(t.db);
    await updateIntakeDraft(t.db, id, {
      name: "  Heat-set insert ",
      spec: "M3×5×4",
      quantity: 20,
    });
    const view = await updateIntakeDraft(t.db, id, {
      material: "Brass",
      spec: "   ",
      quantity: undefined,
    });
    expect(view.draft).toMatchObject({
      name: "Heat-set insert",
      spec: null,
      material: "Brass",
      quantity: 20,
      kind: "part",
    });
  });

  it("merges the supplier field by field and clears it with null", async () => {
    const { id } = await createIntake(t.db);
    await updateIntakeDraft(t.db, id, {
      supplier: { productName: "Insert (20PCS) - AB012", packQty: 20 },
    });
    let view = await updateIntakeDraft(t.db, id, {
      supplier: { url: "https://uk.store.example.com/products/x?id=1" },
    });
    expect(view.draft.supplier).toEqual({
      productName: "Insert (20PCS) - AB012",
      packQty: 20,
      url: "https://uk.store.example.com/products/x?id=1",
    });
    view = await updateIntakeDraft(t.db, id, { supplier: null });
    expect(view.draft.supplier).toBeNull();
  });

  it("rejects values of the wrong shape, listing the fields, and changes nothing", async () => {
    const { id } = await createIntake(t.db, { name: "Keep me" });
    const bad = updateIntakeDraft(t.db, id, {
      name: "ok",
      quantity: -1,
      locationId: "not-a-uuid",
      kind: "gadget" as "part",
    });
    await expect(bad).rejects.toBeInstanceOf(ValidationError);
    await bad.catch((error: ValidationError) => {
      const paths = (error.details?.issues as { path: string }[])
        .map((i) => i.path)
        .sort();
      expect(paths).toEqual(["kind", "locationId", "quantity"]);
    });
    expect((await getIntake(t.db, id)).draft.name).toBe("Keep me");
  });

  it("ignores keys it does not know", async () => {
    const { id } = await createIntake(t.db);
    await updateIntakeDraft(t.db, id, {
      name: "x",
      status: "done",
      createdItemId: "y",
    } as never);
    const [row] = await t.db.select().from(intakes).where(eq(intakes.id, id));
    expect(row).toMatchObject({ status: "draft", createdItemId: null });
    expect(row?.prefill).not.toHaveProperty("status");
  });

  it("lists the photos with their decoded codes", async () => {
    const { id } = await createIntake(t.db);
    await addPhoto(id);
    await addQrPhoto(id, "HELLO-QR");
    const view = await getIntake(t.db, id);
    expect(view.photos).toHaveLength(2);
    expect(view.photos[0]?.decoded).toEqual([]);
    expect(view.photos[1]?.decoded).toEqual([
      { format: "QRCode", text: "HELLO-QR" },
    ]);
  });
});

describe("listOpenIntakes, discardIntake and discardAbandonedIntakes", () => {
  it("lists drafts most recently touched first, with photo counts, and leaves out finished ones", async () => {
    const a = await createIntake(t.db, { name: "First" });
    const b = await createIntake(t.db);
    const c = await createIntake(t.db);
    await addPhoto(a.id);
    await addPhoto(a.id);
    await discardIntake(t.db, c.id);
    await updateIntakeDraft(t.db, a.id, { name: "First, edited" });
    const open = await listOpenIntakes(t.db);
    expect(open.map((o) => o.id)).toEqual([a.id, b.id]);
    expect(open[0]).toMatchObject({
      name: "First, edited",
      photoCount: 2,
      extractionStatus: "idle",
    });
    expect(open[0]?.thumbUrl).toMatch(/^\/media\/.+\/thumb\.webp$/);
    expect(open[1]).toMatchObject({
      name: null,
      photoCount: 0,
      thumbUrl: null,
    });
  });

  it("discards a draft, detaches its photos, is idempotent, and refuses further changes", async () => {
    const { id } = await createIntake(t.db);
    const photo = await addPhoto(id);
    const view = await discardIntake(t.db, id);
    expect(view.status).toBe("discarded");
    expect(view.photos).toEqual([]);
    const [row] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, photo.id));
    expect(row?.intakeId).toBeNull();
    expect((await discardIntake(t.db, id)).status).toBe("discarded");
    await expect(
      updateIntakeDraft(t.db, id, { name: "x" }),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(startExtraction(t.db, id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(commitIntake(t.db, id, "user:test")).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("discards drafts untouched for 30 days and no others", async () => {
    const now = new Date("2026-06-01T12:00:00Z");
    const old = await createIntake(t.db);
    const recent = await createIntake(t.db);
    const oldPhoto = await addPhoto(old.id);
    const ago = (ms: number) => new Date(now.getTime() - ms);
    await t.db
      .update(intakes)
      .set({ updatedAt: ago(ABANDONED_AFTER_MS + 1000) })
      .where(eq(intakes.id, old.id));
    await t.db
      .update(intakes)
      .set({ updatedAt: ago(ABANDONED_AFTER_MS - 60_000) })
      .where(eq(intakes.id, recent.id));
    expect(await discardAbandonedIntakes(t.db, now)).toBe(1);
    expect((await getIntake(t.db, old.id)).status).toBe("discarded");
    expect((await getIntake(t.db, recent.id)).status).toBe("draft");
    const [row] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, oldPhoto.id));
    expect(row?.intakeId).toBeNull();
    expect(await discardAbandonedIntakes(t.db, now)).toBe(0);
  });
});

// --- Extraction ------------------------------------------------------------------------------

describe("storeMatchPatch", () => {
  const supplier = {
    supplier: "Example Store",
    productName: "M4x10 BHCS Machine Screw (10PCS) - AA175",
    productCode: "AA175",
    packQty: 10,
  };

  it("applies the supplier and fills an empty name and size from the matched wording", () => {
    expect(
      storeMatchPatch({ name: null, spec: null, material: null }, supplier),
    ).toEqual({
      supplier,
      name: "BHCS Machine Screw",
      spec: "M4x10",
    });
  });

  it("leaves out what the draft has: what was typed is never replaced", () => {
    expect(
      storeMatchPatch({ name: "Screws", spec: null, material: null }, supplier),
    ).toEqual({ supplier, spec: "M4x10" });
    expect(
      storeMatchPatch({ name: "Screws", spec: "M4", material: null }, supplier),
    ).toEqual({ supplier });
  });

  it("fills nothing from a match without a product name", () => {
    expect(
      storeMatchPatch(
        { name: null, spec: null, material: null },
        { url: "https://store.example.com/products/x" },
      ),
    ).toEqual({ supplier: { url: "https://store.example.com/products/x" } });
  });
});

describe("extraction with vision disabled and nothing to look up", () => {
  it("needs a photo first", async () => {
    const { id } = await createIntake(t.db);
    await expect(
      startExtraction(t.db, id, { vision: noVision }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect((await getIntake(t.db, id)).extraction.status).toBe("idle");
  });

  it("goes running then done, calls no model and no store, and leaves the draft as it was", async () => {
    const { id } = await createIntake(t.db, { name: "Mine" });
    await addPhoto(id);
    const vision = visionClient(async () => okMessage());
    const shop = fakeStore();
    const { started, finished } = await extract(id, {
      vision: { ...noVision, client: vision.client },
      store: shop.store,
    });
    expect(started.extraction.status).toBe("running");
    expect(started.extraction.startedAt).toBeInstanceOf(Date);
    expect(finished.extraction).toMatchObject({
      status: "done",
      error: null,
      result: {
        barcodes: [],
        reading: null,
        visionEnabled: false,
        store: null,
      },
    });
    expect(finished.draft.name).toBe("Mine");
    expect(finished.draft.supplier).toBeNull();
    expect(vision.create).not.toHaveBeenCalled();
    expect(shop.requested).toEqual([]);
  });

  it("is disabled by default when there is no ANTHROPIC_API_KEY", async () => {
    const saved = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    try {
      const { id } = await createIntake(t.db);
      await addPhoto(id);
      const { finished } = await extract(id, { vision: { env: {} } });
      expect(finished.extraction.result?.visionEnabled).toBe(false);
      expect(finished.extraction.status).toBe("done");
    } finally {
      if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved;
    }
  });

  it("an unrelated QR code on the packaging is recorded but looked up nowhere", async () => {
    const { id } = await createIntake(t.db);
    await addQrPhoto(id, "https://evil.example.org/products/x");
    const shop = fakeStore();
    const { finished } = await extract(id, {
      vision: noVision,
      store: shop.store,
    });
    expect(finished.extraction.result).toMatchObject({
      barcodes: [
        { format: "QRCode", text: "https://evil.example.org/products/x" },
      ],
      store: null,
    });
    expect(shop.requested).toEqual([]);
  });
});

describe("extraction from a barcode", () => {
  it("looks up a product URL in a QR code, stores the proposal and fills the supplier and quantities", async () => {
    const { id } = await createIntake(t.db);
    await addQrPhoto(id, `${PRODUCT_URL}?id=41000000000002&utm_source=label`);
    const shop = fakeStore();
    const { finished } = await extract(id, {
      vision: noVision,
      store: shop.store,
    });
    expect(shop.requested).toEqual([`${PRODUCT_URL}?id=41000000000002`]);
    expect(finished.extraction.status).toBe("done");
    expect(finished.storeProposal).toMatchObject({
      status: "matched",
      proposal: {
        productCode: "AB012",
        variantId: "41000000000002",
        packQty: 20,
        priceMinor: 125,
      },
    });
    expect(finished.draft.supplier).toMatchObject({
      supplier: "Bambu Lab",
      productCode: "AB012",
      url: `${PRODUCT_URL}?id=41000000000002`,
      packQty: 20,
      currency: "GBP",
    });
    // A pack size fills the quantity; the label quantity stays off until the owner bags the part.
    expect(finished.draft).toMatchObject({ quantity: 20, labelQty: null });
    // Nothing was read: the name and size come from the variant's printed name.
    // No material is known, so the name has two label lines and prints whole.
    expect(finished.draft).toMatchObject({
      name: "Brass Heat-Set Insert Nut",
      spec: "M3x5x4",
    });
  });

  it("looks up an http:// store address from a QR code instead of reporting the store as unavailable", async () => {
    const { id } = await createIntake(t.db);
    await addQrPhoto(
      id,
      `http://uk.store.example.com/products/round-threaded-brass-heat-insert-nut?id=41000000000002`,
    );
    const shop = fakeStore();
    const { finished } = await extract(id, {
      vision: noVision,
      store: shop.store,
    });
    expect(shop.requested).toEqual([`${PRODUCT_URL}?id=41000000000002`]);
    expect(finished.storeProposal).toMatchObject({
      status: "matched",
      proposal: { variantId: "41000000000002" },
    });
  });

  it("records a store failure without failing the reading", async () => {
    const { id } = await createIntake(t.db);
    await addQrPhoto(id, `${PRODUCT_URL}?id=1`);
    const { finished } = await extract(id, {
      vision: noVision,
      store: fakeStore({ [`${PRODUCT_URL}?id=1`]: 503 }).store,
    });
    expect(finished.extraction.status).toBe("done");
    expect(finished.storeProposal).toMatchObject({ status: "error" });
    expect(finished.draft.supplier).toBeNull();
  });
});

describe("extraction with a vision model", () => {
  it("fills the empty fields from the reading and the store, and never overwrites what the owner typed", async () => {
    const { id } = await createIntake(t.db, {
      name: "My own name",
      quantity: 5,
    });
    await addPhoto(id);
    await addPhoto(id);
    const vision = visionClient(async () => okMessage());
    const shop = fakeStore();
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: shop.store,
    });
    expect(vision.create).toHaveBeenCalledTimes(1);
    expect(finished.extraction.status).toBe("done");
    expect(finished.extraction.result?.reading).toEqual(READING);
    expect(finished.storeProposal).toMatchObject({
      status: "matched",
      proposal: { variantId: "41000000000002" },
    });
    expect(finished.draft).toMatchObject({
      kind: "part",
      name: "My own name",
      spec: "M3×5×4",
      material: "Brass",
      brand: "Example Supply",
      notes: "Pitch 0.5",
      quantity: 5,
      labelQty: null,
    });
    expect(finished.draft.supplier).toMatchObject({
      url: `${PRODUCT_URL}?id=41000000000002`,
      productCode: "AB012",
      packQty: 20,
    });
  });

  it("never switches the label quantity on by itself, whatever the pack size", async () => {
    const { id } = await createIntake(t.db);
    await addPhoto(id);
    const vision = visionClient(async () => okMessage());
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore().store,
    });
    expect(finished.draft.quantity).toBe(20);
    expect(finished.draft.labelQty).toBeNull();
    // ...and the owner's own choice is untouched.
    const { id: other } = await createIntake(t.db, { labelQty: 10 });
    await addPhoto(other);
    const second = await extract(other, {
      vision: { client: vision.client, env: {} },
      store: fakeStore().store,
    });
    expect(second.finished.draft.labelQty).toBe(10);
  });

  it("uses the draft's own kind, not only the reading's: an owner-chosen tool gets no quantity from a bare pack size", async () => {
    const { id } = await createIntake(t.db, { kind: "tool", name: "Hex keys" });
    await addPhoto(id);
    const vision = visionClient(async () =>
      okMessage({
        ...READING,
        kind: null,
        name: null,
        productName: "Hex key set 9 pcs",
        productCode: null,
        packQty: 9,
      }),
    );
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore({}).store,
    });
    expect(finished.draft).toMatchObject({
      kind: "tool",
      quantity: null,
      labelQty: null,
    });
    // The saved draft commits: nothing in it names a label quantity for a tool.
    const place = await makeLocation(t.db);
    await updateIntakeDraft(t.db, id, { locationId: place.id, quantity: 1 });
    await expect(commitIntake(t.db, id, "user:abc")).resolves.toMatchObject({
      kind: "tool",
    });
  });

  it("keeps the owner's fields when a reading's product name is longer than the draft allows", async () => {
    const place = await makeLocation(t.db);
    const { id } = await createIntake(t.db, {
      spec: "M3",
      material: "Brass",
      quantity: 7,
      locationId: place.id,
      notes: "Bought at the show",
    });
    await addPhoto(id);
    const vision = visionClient(async () =>
      okMessage({
        ...READING,
        name: null,
        productName: "X".repeat(250),
        spec: null,
        material: null,
        notes: null,
        packQty: null,
        productCode: null,
      }),
    );
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore({}).store,
    });
    expect(finished.extraction.status).toBe("done");
    expect(finished.draft).toMatchObject({
      spec: "M3",
      material: "Brass",
      quantity: 7,
      locationId: place.id,
      notes: "Bought at the show",
      name: "X".repeat(200),
    });
    // What is stored still passes the draft schema, so a later edit builds on it.
    const edited = await updateIntakeDraft(t.db, id, { brand: "B" });
    expect(edited.draft).toMatchObject({
      brand: "B",
      spec: "M3",
      material: "Brass",
      quantity: 7,
      locationId: place.id,
      notes: "Bought at the show",
      name: "X".repeat(200),
    });
    expect((await getIntake(t.db, id)).draft.spec).toBe("M3");
  });

  it("drops a store proposal's over-long identifier instead of losing the draft", async () => {
    const place = await makeLocation(t.db);
    const { id } = await createIntake(t.db, {
      name: "Typed name",
      quantity: 3,
      locationId: place.id,
    });
    const longId = "9".repeat(600);
    const longPage = PAGE.replaceAll("41000000000002", longId);
    const url = `${PRODUCT_URL}?id=${longId}`;
    await addQrPhoto(id, `${PRODUCT_URL}?id=${longId}`);
    const shop = fakeStore({ [url]: longPage, [PRODUCT_URL]: longPage });
    const { finished } = await extract(id, {
      vision: noVision,
      store: shop.store,
    });
    expect(finished.extraction.status).toBe("done");
    expect(finished.draft).toMatchObject({
      name: "Typed name",
      quantity: 3,
      locationId: place.id,
    });
    expect(finished.draft.supplier?.variantId ?? null).toBeNull();
    expect(finished.draft.supplier?.productCode).toBe("AB012");
  });

  it("reads a draft field by field: one bad stored value does not discard the others", async () => {
    const { id } = await createIntake(t.db, { name: "Keep", quantity: 4 });
    await t.db
      .update(intakes)
      .set({
        prefill: {
          name: "Keep",
          quantity: 4,
          material: "Y".repeat(900),
          kind: "gadget",
          supplier: {
            productName: "ok",
            variantId: "v".repeat(900),
            packQty: 5,
          },
        },
      })
      .where(eq(intakes.id, id));
    const view = await getIntake(t.db, id);
    expect(view.draft).toMatchObject({
      name: "Keep",
      quantity: 4,
      kind: "part",
      material: "Y".repeat(200),
      supplier: { productName: "ok", packQty: 5 },
    });
    expect(view.draft.supplier).not.toHaveProperty("variantId");
    const after = await updateIntakeDraft(t.db, id, { brand: "B" });
    expect(after.draft).toMatchObject({
      name: "Keep",
      quantity: 4,
      brand: "B",
    });
  });

  it("keeps the printed details as a supplier draft when the store has nothing to match", async () => {
    const { id } = await createIntake(t.db);
    await addPhoto(id);
    const vision = visionClient(async () => okMessage());
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore({}).store,
    });
    expect(finished.extraction.status).toBe("done");
    expect(finished.draft.supplier).toEqual({
      productName: READING.productName,
      productCode: "AB012",
      packQty: 20,
    });
    // The name is the bag's own words, not the reading's short name.
    expect(finished.draft.name).toBe("Heat-Insert Nut");
  });

  it("names the part from the English line of a bag that prints a Chinese line after it", async () => {
    const { id } = await createIntake(t.db);
    await addPhoto(id);
    const vision = visionClient(async () =>
      okMessage({
        ...READING,
        productName: "M4x10 BHCS Machine Screw (10PCS) - AA175 内六角圆头螺丝",
        name: "BHCS Machine Screw",
        spec: null,
        material: null,
        productCode: "AA175",
        packQty: 10,
      }),
    );
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore({}).store,
    });
    expect(finished.draft).toMatchObject({
      name: "BHCS Machine Screw",
      spec: "M4x10",
      quantity: 10,
    });
  });

  it("keeps a name with no size whole (the label cuts it and says so), as it does with a size", async () => {
    const line = "Linear Bearing Assortment";
    const read = (spec: string | null): PackagingReading => ({
      ...READING,
      productName: line,
      name: null,
      spec,
      material: null,
      productCode: null,
      packQty: null,
    });
    const first = await createIntake(t.db);
    await addPhoto(first.id);
    const noSize = await extract(first.id, {
      vision: {
        client: visionClient(async () => okMessage(read(null))).client,
        env: {},
      },
      store: fakeStore({}).store,
    });
    expect(noSize.finished.draft.name).toBe(line);
    const second = await createIntake(t.db);
    await addPhoto(second.id);
    const withSize = await extract(second.id, {
      vision: {
        client: visionClient(async () => okMessage(read("LM8UU"))).client,
        env: {},
      },
      store: fakeStore({}).store,
    });
    expect(withSize.finished.draft.name).toBe(line);
  });

  it("a tool gets no label quantity", async () => {
    const { id } = await createIntake(t.db);
    await addPhoto(id);
    const vision = visionClient(async () =>
      okMessage({ ...READING, kind: "tool", packQty: 1 }),
    );
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore({}).store,
    });
    expect(finished.draft).toMatchObject({
      kind: "tool",
      labelQty: null,
      quantity: null,
    });
  });

  it("sends at most three photos", async () => {
    const { id } = await createIntake(t.db);
    for (let i = 0; i < 4; i++) await addPhoto(id);
    const vision = visionClient(async () => okMessage());
    await extract(id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore({}).store,
    });
    const body = vision.create.mock.calls[0] as unknown as [
      { messages: { content: { type: string }[] }[] },
    ];
    expect(
      body[0].messages[0]?.content.filter((c) => c.type === "image"),
    ).toHaveLength(3);
  });

  it("a refusal ends in error with a clear message, keeping the barcode findings", async () => {
    const { id } = await createIntake(t.db);
    await addQrPhoto(id, `${PRODUCT_URL}?id=41000000000002`);
    const vision = visionClient(async () => ({
      stop_reason: "refusal",
      stop_details: null,
      content: [],
    }));
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore().store,
    });
    expect(finished.extraction.status).toBe("error");
    expect(finished.extraction.error).toMatch(/declined/);
    expect(finished.extraction.result?.barcodes).toHaveLength(1);
    expect(finished.draft.supplier?.url).toBe(
      `${PRODUCT_URL}?id=41000000000002`,
    );
  });

  it("an API error ends in error and can be retried to success", async () => {
    const { id } = await createIntake(t.db);
    await addPhoto(id);
    const failing = visionClient(async () => {
      throw new Error("socket hang up");
    });
    const first = await extract(id, {
      vision: { client: failing.client, env: {} },
      store: fakeStore({}).store,
    });
    expect(first.finished.extraction).toMatchObject({
      status: "error",
      error: expect.stringMatching(/failed/),
    });

    const working = visionClient(async () => okMessage());
    const second = await extract(id, {
      vision: { client: working.client, env: {} },
      store: fakeStore({}).store,
    });
    expect(second.finished.extraction).toMatchObject({
      status: "done",
      error: null,
    });
    expect(second.finished.draft.name).toBe("Heat-Insert Nut");
  });
});

// --- The bag the add-from-photo flow has to handle --------------------------------------------

const storeFixture = (name: string) =>
  readFileSync(
    new URL(`../../../test/fixtures/store/${name}`, import.meta.url),
    "utf8",
  );

/** The store as it is built: a sitemap, and a page whose variants are named "<product> - <title>". */
const BAG_ROUTES: Record<string, string> = {
  "https://store.example.com/sitemap.xml": storeFixture("sitemap-index.xml"),
  "https://uk.store.example.com/sitemap_products_1.xml": storeFixture(
    "sitemap-products.xml",
  ),
  [PRODUCT_URL]: storeFixture("prefixed-variants.html"),
};
const AB012_URL = `${PRODUCT_URL}?id=41000000000004`;

/**
 * What a model could plausibly read off the bag: "Model: B-AB012", then the
 * name over two lines ending in "- AB012", a barcode, "MADE IN CHINA".
 */
const BAG: PackagingReading = {
  productName: "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
  name: "Heat-set insert",
  spec: "M3x5x4",
  material: "Brass",
  packQty: 20,
  productCode: "AB012",
  brand: "MakerWorld",
  kind: "part",
  notes: null,
  confidence: "high",
};

describe("the MakerWorld bag, from what the reading might return", () => {
  const readings: [string, Partial<PackagingReading>][] = [
    ["the code as printed at the end of the name", {}],
    ["the code as printed on the Model: line", { productCode: "B-AB012" }],
    ["no code field, the code only inside the name", { productCode: null }],
    [
      "no code and no code in the name: found by size",
      {
        productName: "M3x5x4 Round Threaded Brass Heat-Insert Nut",
        productCode: null,
      },
    ],
    ["the size written with multiplication signs", { spec: "M3×5×4" }],
    [
      "the size only in the name",
      {
        productName: "M3x5x4 Round Threaded Brass Heat-Insert Nut",
        productCode: null,
        spec: null,
      },
    ],
  ];

  it.each(
    readings,
  )("%s ends matched with the AB012 variant", async (_, change) => {
    const { id } = await createIntake(t.db);
    await addPhoto(id);
    const vision = visionClient(async () => okMessage({ ...BAG, ...change }));
    const shop = fakeStore(BAG_ROUTES);
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: shop.store,
    });
    expect(finished.extraction.status).toBe("done");
    expect(finished.storeProposal).toMatchObject({
      status: "matched",
      proposal: {
        supplier: "Bambu Lab",
        productName:
          "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
        productCode: "AB012",
        variantId: "41000000000004",
        packQty: 20,
        priceMinor: 125,
        url: AB012_URL,
        imageUrl: "https://cdn.example.net/1e8f844f148a.png",
      },
    });
    expect(finished.draft).toMatchObject({
      kind: "part",
      name: "Heat-Insert Nut",
      material: "Brass",
      brand: "MakerWorld",
      quantity: 20,
      // The label states a quantity only when the owner bags the part.
      labelQty: null,
    });
    // The size as read, else the size printed in the product line.
    expect(finished.draft.spec?.replace(/[×x]/g, "x")).toBe("M3x5x4");
    expect(finished.draft.supplier).toMatchObject({
      supplier: "Bambu Lab",
      productCode: "AB012",
      variantId: "41000000000004",
      url: AB012_URL,
      packQty: 20,
    });
    // The sitemap files, then the candidate pages: never more than three.
    expect(shop.requested.length).toBeLessThanOrEqual(5);
  });

  it("takes the pack size from the store when the reading has none", async () => {
    const { id } = await createIntake(t.db);
    await addPhoto(id);
    const vision = visionClient(async () =>
      okMessage({ ...BAG, packQty: null, productCode: "B-AB012" }),
    );
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore(BAG_ROUTES).store,
    });
    expect(finished.draft).toMatchObject({ quantity: 20, labelQty: null });
  });

  it("tries every code the photos offer: a wrong one in the reading does not hide the right one", async () => {
    const { id } = await createIntake(t.db);
    await addPhoto(id);
    const vision = visionClient(async () =>
      okMessage({ ...BAG, productCode: "ZZ999" }),
    );
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore(BAG_ROUTES).store,
    });
    expect(finished.storeProposal).toMatchObject({
      status: "matched",
      proposal: { productCode: "AB012" },
    });
  });

  it("uses a code in a decoded barcode, and never the barcode's own number", async () => {
    const { id } = await createIntake(t.db);
    await addQrPhoto(id, "5012345678931");
    await addQrPhoto(id, "B-AB012");
    const vision = visionClient(async () =>
      okMessage({
        ...BAG,
        productName: "Round Threaded Brass Heat-Insert Nut",
        productCode: null,
        spec: null,
      }),
    );
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore(BAG_ROUTES).store,
    });
    expect(finished.storeProposal).toMatchObject({
      status: "matched",
      proposal: { productCode: "AB012" },
    });
  });

  it("collects every code once, canonical, in the order found", () => {
    const codes = collectProductCodes(
      [
        { format: "EAN-13", text: "5012345678931" },
        { format: "Code128", text: "b-ab012" },
        { format: "Code128", text: "XY034" },
      ] as never,
      {
        ...BAG,
        productCode: "B-AB012",
        productName: "Nut (20PCS) - AB012",
      },
    );
    expect(codes).toEqual(["AB012", "XY034"]);
    expect(collectProductCodes([], null)).toEqual([]);
  });

  it("a QR address with several variants is settled by the reading's code", async () => {
    const { id } = await createIntake(t.db);
    await addQrPhoto(id, PRODUCT_URL);
    const vision = visionClient(async () =>
      okMessage({ ...BAG, productCode: "B-AB012" }),
    );
    const shop = fakeStore(BAG_ROUTES);
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: shop.store,
    });
    expect(shop.requested).toEqual([PRODUCT_URL]);
    expect(finished.storeProposal).toMatchObject({
      status: "matched",
      proposal: { variantId: "41000000000004" },
    });
  });
});

// --- The second bag: M4x10 BHCS Machine Screw (AA175) --------------------------------------------

const BHCS_URL = "https://uk.store.example.com/products/m4-bhcs-machine-screw";
const AA175_URL = `${BHCS_URL}?id=41000000000012`;
const BHCS_ROUTES: Record<string, string> = {
  "https://store.example.com/sitemap.xml": storeFixture("sitemap-index.xml"),
  "https://uk.store.example.com/sitemap_products_1.xml": `<urlset><url><loc>${BHCS_URL}</loc></url></urlset>`,
  [BHCS_URL]: storeFixture("bhcs-variants.html"),
  [AA175_URL]: storeFixture("bhcs-variants.html"),
};

/** What a model could plausibly read off this bag: "Model: B-AA175", the name line, the EAN-13. */
const BAG_AA175: PackagingReading = {
  productName: "M4x10 BHCS Machine Screw (10PCS) - AA175",
  name: "Button head screw",
  spec: "M4×10",
  material: null,
  packQty: 10,
  productCode: "B-AA175",
  brand: "MakerWorld",
  kind: "part",
  notes: null,
  confidence: "high",
};

const labelOf = (item: {
  spec: string | null;
  name: string;
  material: string | null;
  labelQty: number | null;
}) => {
  const label = fitLabel({
    template: PART_TEMPLATE,
    text: partLabel(item),
    qrPayload: "https://bindex.example.com/i/ABCDEF",
    options: { glyphWidthRatio: DEFAULT_PRINTER_GLYPH_WIDTH_RATIO },
  });
  return { lines: label.lines, warnings: fitWarnings(label) };
};

describe("the MakerWorld AA175 bag", () => {
  it("names the item with the bag's own words, matches the AA175 variant and labels it M4x10 / BHCS MACHINE SCREW", async () => {
    const place = await makeLocation(t.db, { name: "Box 01" });
    const { id } = await createIntake(t.db, { locationId: place.id });
    await addQrPhoto(id, "5012345678948");
    const vision = visionClient(async () => okMessage(BAG_AA175));
    const shop = fakeStore(BHCS_ROUTES);
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: shop.store,
    });
    expect(finished.storeProposal).toMatchObject({
      status: "matched",
      proposal: {
        productName: "M4x10 BHCS Machine Screw (10PCS) - AA175",
        productCode: "AA175",
        variantId: "41000000000012",
        packQty: 10,
        priceMinor: 115,
        url: AA175_URL,
      },
    });
    // Not the model's own short name ("Button head screw"): the bag's words.
    expect(finished.draft).toMatchObject({
      name: "BHCS Machine Screw",
      spec: "M4×10",
      quantity: 10,
      locationId: place.id,
      labelQty: null,
    });

    const item = await commitIntake(t.db, id, "user:abc");
    expect(item).toMatchObject({
      name: "BHCS Machine Screw",
      spec: "M4×10",
    });
    expect(labelOf(item)).toEqual({
      lines: ["M4x10", "BHCS MACHINE SCREW", ""],
      warnings: [],
    });
  });

  it("takes the size from the product line when the reading has none, and keeps a typed name", async () => {
    const { id } = await createIntake(t.db, { name: "Screws for the printer" });
    await addPhoto(id);
    const vision = visionClient(async () =>
      okMessage({ ...BAG_AA175, spec: null, name: "Button head screw" }),
    );
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore(BHCS_ROUTES).store,
    });
    expect(finished.draft).toMatchObject({
      name: "Screws for the printer",
      spec: "M4x10",
    });
  });

  it("falls back to the reading's own name when the product line leaves no name", async () => {
    const { id } = await createIntake(t.db);
    await addPhoto(id);
    const vision = visionClient(async () =>
      okMessage({
        ...BAG_AA175,
        productName: "M4x10 (10PCS) - AA175",
        name: "Button head screw",
      }),
    );
    const { finished } = await extract(id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore(BHCS_ROUTES).store,
    });
    expect(finished.draft.name).toBe("Button head screw");
    expect(finished.draft.spec).toBe("M4×10");
  });

  it("with no reading at all, a store match fills an empty name and size from the variant's name", async () => {
    const { id } = await createIntake(t.db);
    await addQrPhoto(id, AA175_URL);
    const { finished } = await extract(id, {
      vision: noVision,
      store: fakeStore(BHCS_ROUTES).store,
    });
    expect(finished.extraction.result).toMatchObject({ reading: null });
    expect(finished.draft).toMatchObject({
      name: "BHCS Machine Screw",
      spec: "M4x10",
      quantity: 10,
    });
  });

  it("with no reading, the AB012 variant gives the heat-insert's name as far as the label holds it", async () => {
    const { id } = await createIntake(t.db);
    await addQrPhoto(id, AB012_URL);
    const { finished } = await extract(id, {
      vision: noVision,
      store: fakeStore({
        ...BAG_ROUTES,
        [AB012_URL]: storeFixture("prefixed-variants.html"),
      }).store,
    });
    expect(finished.draft).toMatchObject({
      name: "Brass Heat-Insert Nut",
      spec: "M3x5x4",
    });
  });

  it("never replaces what the owner typed, in the name or the size", async () => {
    const { id } = await createIntake(t.db, { name: "Mine", spec: "M4 x 10" });
    await addQrPhoto(id, AA175_URL);
    const { finished } = await extract(id, {
      vision: noVision,
      store: fakeStore(BHCS_ROUTES).store,
    });
    expect(finished.draft).toMatchObject({ name: "Mine", spec: "M4 x 10" });
  });

  it("labels the bagged form with the quantity on the third line", async () => {
    const place = await makeLocation(t.db, { name: "Box 01" });
    const { id } = await createIntake(t.db, {
      locationId: place.id,
      labelQty: 10,
    });
    await addPhoto(id);
    const vision = visionClient(async () => okMessage(BAG_AA175));
    await extract(id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore(BHCS_ROUTES).store,
    });
    const item = await commitIntake(t.db, id, "user:abc");
    expect(labelOf(item)).toEqual({
      lines: ["M4x10", "BHCS MACHINE SCREW", "10 PCS"],
      warnings: [],
    });
  });
});

describe("extraction status transitions", () => {
  it("returns at once while the reading continues, and a second start does not start another", async () => {
    const { id } = await createIntake(t.db);
    await addPhoto(id);
    const gate = deferred<unknown>();
    const vision = visionClient(() => gate.promise);
    const deps = {
      vision: { client: vision.client, env: {} },
      store: fakeStore({}).store,
    };

    const started = await startExtraction(t.db, id, deps);
    expect(started.extraction.status).toBe("running");
    const again = await startExtraction(t.db, id, deps);
    expect(again.extraction.status).toBe("running");
    expect(again.extraction.startedAt).toEqual(started.extraction.startedAt);
    expect((await getIntake(t.db, id)).extraction.status).toBe("running");

    gate.resolve(okMessage());
    await waitForExtraction(id);
    expect(vision.create).toHaveBeenCalledTimes(1);
    expect((await getIntake(t.db, id)).extraction.status).toBe("done");
  });

  it("the sweep marks a reading running for over three minutes as interrupted, and only those", async () => {
    const stale = await createIntake(t.db);
    const fresh = await createIntake(t.db);
    const idle = await createIntake(t.db);
    const now = new Date("2026-06-01T12:00:00Z");
    await t.db
      .update(intakes)
      .set({
        extractionStatus: "running",
        extractionStartedAt: new Date(
          now.getTime() - EXTRACTION_STALE_MS - 1000,
        ),
      })
      .where(eq(intakes.id, stale.id));
    await t.db
      .update(intakes)
      .set({
        extractionStatus: "running",
        extractionStartedAt: new Date(
          now.getTime() - EXTRACTION_STALE_MS + 5000,
        ),
      })
      .where(eq(intakes.id, fresh.id));
    expect(await sweepStaleExtractions(t.db, now)).toBe(1);
    const [a] = await t.db
      .select()
      .from(intakes)
      .where(eq(intakes.id, stale.id));
    const [b] = await t.db
      .select()
      .from(intakes)
      .where(eq(intakes.id, fresh.id));
    const [c] = await t.db
      .select()
      .from(intakes)
      .where(eq(intakes.id, idle.id));
    expect(a).toMatchObject({
      extractionStatus: "error",
      extractionError: INTERRUPTED_MESSAGE,
    });
    expect(a?.extractionError).toMatch(/interrupted/);
    expect(b?.extractionStatus).toBe("running");
    expect(c?.extractionStatus).toBe("idle");
    expect(await sweepStaleExtractions(t.db, now)).toBe(0);
  });

  it("getIntake reports an interrupted reading without waiting for the sweep, and a retry works", async () => {
    const { id } = await createIntake(t.db);
    await addPhoto(id);
    await t.db
      .update(intakes)
      .set({
        extractionStatus: "running",
        extractionStartedAt: new Date(Date.now() - EXTRACTION_STALE_MS - 5000),
      })
      .where(eq(intakes.id, id));
    const view = await getIntake(t.db, id);
    expect(view.extraction).toMatchObject({
      status: "error",
      error: INTERRUPTED_MESSAGE,
    });
    const { finished } = await extract(id, { vision: noVision });
    expect(finished.extraction).toMatchObject({ status: "done", error: null });
  });

  it("a stale 'running' can be restarted directly, and the old reading cannot overwrite the new one", async () => {
    const { id } = await createIntake(t.db);
    await addPhoto(id);
    const gate = deferred<unknown>();
    const slow = visionClient(() => gate.promise);
    await startExtraction(t.db, id, {
      vision: { client: slow.client, env: {} },
      store: fakeStore({}).store,
    });
    const firstRun = waitForExtraction(id);

    // Interrupted (as after a restart), then started again.
    await t.db
      .update(intakes)
      .set({
        extractionStartedAt: new Date(Date.now() - EXTRACTION_STALE_MS - 5000),
      })
      .where(eq(intakes.id, id));
    const quick = visionClient(async () =>
      okMessage({ ...READING, productName: null, name: "Second reading" }),
    );
    await startExtraction(t.db, id, {
      vision: { client: quick.client, env: {} },
      store: fakeStore({}).store,
    });
    await waitForExtraction(id);
    expect((await getIntake(t.db, id)).draft.name).toBe("Second reading");

    gate.resolve(
      okMessage({
        ...READING,
        productName: null,
        name: "First reading, far too late",
      }),
    );
    await firstRun;
    const view = await getIntake(t.db, id);
    expect(view.draft.name).toBe("Second reading");
    expect(view.extraction.status).toBe("done");
  });

  it("a reading that finishes after the draft was saved or discarded changes nothing", async () => {
    const { id } = await createIntake(t.db);
    await addPhoto(id);
    const gate = deferred<unknown>();
    const vision = visionClient(() => gate.promise);
    await startExtraction(t.db, id, {
      vision: { client: vision.client, env: {} },
      store: fakeStore({}).store,
    });
    await discardIntake(t.db, id);
    gate.resolve(okMessage());
    await waitForExtraction(id);
    const view = await getIntake(t.db, id);
    expect(view.status).toBe("discarded");
    expect(view.draft.name).toBeNull();
    expect(view.extraction.status).toBe("running");
  });
});

// --- Commit -------------------------------------------------------------------------------------

async function counts() {
  return {
    items: (await t.db.select().from(items)).length,
    codes: (await t.db.select().from(publicCodes)).length,
    stock: (await t.db.select().from(stock)).length,
    movements: (await t.db.select().from(stockMovements)).length,
    links: (await t.db.select().from(supplierLinks)).length,
    attached: (await t.db.select().from(photos)).filter(
      (p) => p.itemId !== null,
    ).length,
  };
}

const NOTHING = {
  items: 0,
  codes: 0,
  stock: 0,
  movements: 0,
  links: 0,
  attached: 0,
};

async function readyDraft(overrides: Record<string, unknown> = {}) {
  const place = await makeLocation(t.db, { name: "Box 01" });
  const intake = await createIntake(t.db);
  const first = await addPhoto(intake.id);
  const second = await addPhoto(intake.id);
  await updateIntakeDraft(t.db, intake.id, {
    kind: "part",
    name: "Heat-set insert",
    spec: "M3×5×4",
    material: "Brass",
    quantity: 20,
    labelQty: 20,
    minQty: 5,
    locationId: place.id,
    supplier: {
      supplier: "Bambu Lab",
      productName: "M3x5x4 Brass Heat-Set Insert Nut (20PCS) - AB012",
      productCode: "AB012",
      variantId: "41000000000002",
      url: `${PRODUCT_URL}?id=41000000000002&utm_source=x`,
      packQty: 20,
      priceMinor: 125,
      currency: "GBP",
    },
    ...overrides,
  } as never);
  return { intake, place, first, second };
}

describe("commitIntake", () => {
  it("creates the item, stock, supplier link, code and photos in one go and marks the intake done", async () => {
    const { intake, place, first, second } = await readyDraft();
    const item = await commitIntake(t.db, intake.id, "user:abc");

    expect(item).toMatchObject({
      kind: "part",
      name: "Heat-set insert",
      spec: "M3×5×4",
      material: "Brass",
      labelQty: 20,
      minQty: 5,
    });
    expect(item.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);

    const [stockRow] = await t.db
      .select()
      .from(stock)
      .where(eq(stock.itemId, item.id));
    expect(stockRow).toMatchObject({ locationId: place.id, qty: 20 });
    const movements = await t.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.itemId, item.id));
    expect(movements).toMatchObject([
      { delta: 20, reason: "initial", actor: "user:abc", locationId: place.id },
    ]);

    const links = await t.db
      .select()
      .from(supplierLinks)
      .where(eq(supplierLinks.itemId, item.id));
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      supplier: "Bambu Lab",
      productCode: "AB012",
      variantId: "41000000000002",
      url: `${PRODUCT_URL}?id=41000000000002`,
      packQty: 20,
      priceMinor: 125,
      currency: "GBP",
      isPrimary: true,
    });

    const attached = await t.db
      .select()
      .from(photos)
      .where(eq(photos.itemId, item.id));
    expect(attached.map((p) => p.id).sort()).toEqual(
      [first.id, second.id].sort(),
    );
    const [row] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(row?.primaryPhotoId).toBe(first.id);

    const view = await getIntake(t.db, intake.id);
    expect(view).toMatchObject({ status: "done", createdItemId: item.id });
    expect(view.photos).toHaveLength(2);
    expect(await listOpenIntakes(t.db)).toEqual([]);
  });

  it("uses the chosen primary photo", async () => {
    const { intake, second } = await readyDraft();
    await updateIntakeDraft(t.db, intake.id, { primaryPhotoId: second.id });
    const item = await commitIntake(t.db, intake.id, "user:abc");
    const [row] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(row?.primaryPhotoId).toBe(second.id);
  });

  it("works without a supplier address and with zero quantity (lives here, empty)", async () => {
    const { intake, place } = await readyDraft({
      quantity: 0,
      labelQty: null,
      supplier: { productName: "Printed name only" },
    });
    const item = await commitIntake(t.db, intake.id, "user:abc");
    expect(
      await t.db
        .select()
        .from(supplierLinks)
        .where(eq(supplierLinks.itemId, item.id)),
    ).toEqual([]);
    const [stockRow] = await t.db
      .select()
      .from(stock)
      .where(eq(stock.itemId, item.id));
    expect(stockRow).toMatchObject({ locationId: place.id, qty: 0 });
    expect(await t.db.select().from(stockMovements)).toEqual([]);
  });

  it("cannot be committed twice", async () => {
    const { intake } = await readyDraft();
    await commitIntake(t.db, intake.id, "user:abc");
    await expect(
      commitIntake(t.db, intake.id, "user:abc"),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      updateIntakeDraft(t.db, intake.id, { name: "x" }),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(discardIntake(t.db, intake.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect((await counts()).items).toBe(1);
  });

  it("two commits at the same moment create one item", async () => {
    const { intake } = await readyDraft();
    const results = await Promise.allSettled([
      commitIntake(t.db, intake.id, "user:a"),
      commitIntake(t.db, intake.id, "user:b"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await counts()).items).toBe(1);
  });

  it("leaves a photo that already belongs to another item where it is", async () => {
    const { intake, first, second } = await readyDraft();
    const other = await makeItem(t.db);
    await t.db
      .update(photos)
      .set({ itemId: other.id })
      .where(eq(photos.id, first.id));
    const item = await commitIntake(t.db, intake.id, "user:abc");
    const [a] = await t.db.select().from(photos).where(eq(photos.id, first.id));
    expect(a?.itemId).toBe(other.id);
    const [row] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(row?.primaryPhotoId).toBe(second.id);
  });

  describe("validation failures create nothing at all", () => {
    it.each<[string, Record<string, unknown>, string[]]>([
      ["no name", { name: null }, ["name"]],
      ["a blank name", { name: "   " }, ["name"]],
      ["no location", { locationId: null }, ["locationId"]],
      ["no quantity", { quantity: null }, ["quantity"]],
      [
        "a tool with a label quantity",
        { kind: "tool", labelQty: 20 },
        ["labelQty"],
      ],
      [
        "an unusable supplier address",
        { supplier: { url: "ftp://x.example.com/y" } },
        ["supplier.url"],
      ],
      [
        "several at once",
        { name: null, locationId: null, quantity: null },
        ["locationId", "name", "quantity"],
      ],
    ])("%s", async (_label, overrides, paths) => {
      const { intake } = await readyDraft(overrides);
      const failure = commitIntake(t.db, intake.id, "user:abc");
      await expect(failure).rejects.toBeInstanceOf(ValidationError);
      await failure.catch((error: ValidationError) => {
        const got = (error.details?.issues as { path: string }[])
          .map((i) => i.path)
          .sort();
        expect(got).toEqual(paths);
      });
      expect(await counts()).toEqual(NOTHING);
      const view = await getIntake(t.db, intake.id);
      expect(view).toMatchObject({ status: "draft", createdItemId: null });
      expect(view.photos).toHaveLength(2);
    });

    it("a draft with nothing filled in", async () => {
      const intake = await createIntake(t.db);
      await expect(
        commitIntake(t.db, intake.id, "user:abc"),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(await counts()).toEqual(NOTHING);
    });
  });

  describe("a failure part-way rolls everything back", () => {
    it("a location that does not exist is read as no place, and Save says to choose one", async () => {
      const { intake } = await readyDraft({
        locationId: "00000000-0000-4000-8000-000000000000",
      });
      expect((await getIntake(t.db, intake.id)).draft.locationId).toBeNull();
      const saved = commitIntake(t.db, intake.id, "user:abc");
      await expect(saved).rejects.toBeInstanceOf(ValidationError);
      await saved.catch((error: ValidationError) => {
        expect(error.details?.issues).toEqual([
          { path: "locationId", message: "choose where it lives" },
        ]);
      });
      expect(await counts()).toEqual(NOTHING);
      expect((await getIntake(t.db, intake.id)).status).toBe("draft");
    });

    it("an archived location is read as no place, and Save says to choose one", async () => {
      const { intake, place } = await readyDraft();
      await t.db.execute(
        sql`update locations set archived_at = now() where id = ${place.id}`,
      );
      expect((await getIntake(t.db, intake.id)).draft.locationId).toBeNull();
      await expect(
        commitIntake(t.db, intake.id, "user:abc"),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(await counts()).toEqual(NOTHING);
      expect((await getIntake(t.db, intake.id)).status).toBe("draft");
    });

    it("a failure after the item exists (photos) undoes the item, stock and supplier link", async () => {
      const { intake, first } = await readyDraft();
      // Make attaching fail: the photo row disappears between listing and attaching.
      const media = await import("./media");
      const spy = vi
        .spyOn(media, "attachPhoto")
        .mockImplementationOnce(async () => {
          throw new Error("disk on fire");
        });
      try {
        await expect(commitIntake(t.db, intake.id, "user:abc")).rejects.toThrow(
          "disk on fire",
        );
      } finally {
        spy.mockRestore();
      }
      void first;
      expect(await counts()).toEqual(NOTHING);
      expect((await getIntake(t.db, intake.id)).status).toBe("draft");
    });
  });
});

describe("the whole flow with vision disabled", () => {
  it("photos, a reading that finds nothing, manual entry, save", async () => {
    const place = await makeLocation(t.db, { name: "Drawer 3" });
    const intake = await createIntake(t.db);
    const photo = await addPhoto(intake.id);
    expect(photo).toMatchObject({ intakeId: intake.id, kind: "packaging" });

    const shop = fakeStore();
    const { finished } = await extract(intake.id, {
      vision: noVision,
      store: shop.store,
    });
    expect(finished.extraction).toMatchObject({ status: "done", error: null });
    expect(shop.requested).toEqual([]);

    // The owner types everything.
    await updateIntakeDraft(t.db, intake.id, {
      name: "M3 washers",
      quantity: 100,
      locationId: place.id,
      supplier: { url: "https://uk.store.example.com/products/washers" },
    });
    const item = await commitIntake(t.db, intake.id, "token:xyz");

    expect(item.name).toBe("M3 washers");
    const [stockRow] = await t.db
      .select()
      .from(stock)
      .where(eq(stock.itemId, item.id));
    expect(stockRow).toMatchObject({ locationId: place.id, qty: 100 });
    const [link] = await t.db
      .select()
      .from(supplierLinks)
      .where(eq(supplierLinks.itemId, item.id));
    expect(link).toMatchObject({
      url: "https://uk.store.example.com/products/washers",
      isPrimary: true,
    });
    const [row] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(row?.primaryPhotoId).toBe(photo.id);
    expect((await getIntake(t.db, intake.id)).status).toBe("done");
  });
});

describe("a draft whose place is gone", () => {
  it("shows no place when the stored place was deleted meanwhile, and Save says to choose one", async () => {
    const place = await makeLocation(t.db, { name: "Box 09" });
    const { id } = await createIntake(t.db, {
      name: "Bag screw",
      quantity: 1,
      locationId: place.id,
    });
    expect((await getIntake(t.db, id)).draft.locationId).toBe(place.id);

    await deleteLocation(t.db, place.id);
    expect((await getIntake(t.db, id)).draft.locationId).toBeNull();
    const saved = commitIntake(t.db, id, "user:abc");
    await expect(saved).rejects.toBeInstanceOf(ValidationError);
    await saved.catch((error: ValidationError) => {
      expect(error.details?.issues).toEqual([
        { path: "locationId", message: "choose where it lives" },
      ]);
    });
    // The owner chooses another place and the draft saves.
    const other = await makeLocation(t.db, { name: "Box 10" });
    const chosen = await updateIntakeDraft(t.db, id, { locationId: other.id });
    expect(chosen.draft.locationId).toBe(other.id);
    await expect(commitIntake(t.db, id, "user:abc")).resolves.toMatchObject({
      name: "Bag screw",
    });
  });

  it("does the same for a place that was archived", async () => {
    const place = await makeLocation(t.db, { name: "Box 11" });
    const { id } = await createIntake(t.db, {
      name: "Bag screw",
      quantity: 1,
      locationId: place.id,
    });
    await archiveLocation(t.db, place.id);
    expect((await getIntake(t.db, id)).draft.locationId).toBeNull();
    await expect(commitIntake(t.db, id, "user:abc")).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it("keeps a place that is there", async () => {
    const place = await makeLocation(t.db, { name: "Box 12" });
    const { id } = await createIntake(t.db, { locationId: place.id });
    expect((await getIntake(t.db, id)).draft.locationId).toBe(place.id);
  });
});

// --- A chosen picture ------------------------------------------------------------------------

describe("a chosen picture in the draft", () => {
  const drawing = {
    type: "insert",
    thread: "M2",
    length: 3,
    outerDiameter: 4,
    material: "brass",
  } as const;
  const chosen = { source: "drawing", drawing } as const;

  async function setPrefill(id: string, prefill: Record<string, unknown>) {
    await t.db.update(intakes).set({ prefill }).where(eq(intakes.id, id));
  }

  it("starts as no choice", async () => {
    const { id } = await createIntake(t.db);
    expect((await getIntake(t.db, id)).draft.pictureChoice).toBeNull();
  });

  it("stores a choice and reads it back, and null lets Bindex decide again", async () => {
    const { id } = await createIntake(t.db);
    const saved = await updateIntakeDraft(t.db, id, {
      pictureChoice: chosen as never,
    });
    expect(saved.draft.pictureChoice).toEqual(chosen);
    expect((await getIntake(t.db, id)).draft.pictureChoice).toEqual(chosen);
    const none = await updateIntakeDraft(t.db, id, {
      pictureChoice: { source: "none" },
    });
    expect(none.draft.pictureChoice).toEqual({ source: "none" });
    const cleared = await updateIntakeDraft(t.db, id, { pictureChoice: null });
    expect(cleared.draft.pictureChoice).toBeNull();
  });

  it("keeps the choice when another field is patched", async () => {
    const { id } = await createIntake(t.db);
    await updateIntakeDraft(t.db, id, { pictureChoice: chosen as never });
    const after = await updateIntakeDraft(t.db, id, { brand: "B" });
    expect(after.draft.pictureChoice).toEqual(chosen);
  });

  it("refuses a choice Bindex cannot draw", async () => {
    const { id } = await createIntake(t.db);
    await expect(
      updateIntakeDraft(t.db, id, {
        pictureChoice: {
          source: "drawing",
          drawing: { ...drawing, length: 3.2 },
        } as never,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      updateIntakeDraft(t.db, id, { pictureChoice: "none" as never }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect((await getIntake(t.db, id)).draft.pictureChoice).toBeNull();
  });

  it("drops a stored value that no longer fits and keeps the other fields", async () => {
    const { id } = await createIntake(t.db, { name: "Keep", quantity: 4 });
    await setPrefill(id, {
      name: "Keep",
      quantity: 4,
      pictureChoice: { source: "library", part: "x" },
    });
    const view = await getIntake(t.db, id);
    expect(view.draft).toMatchObject({
      name: "Keep",
      quantity: 4,
      pictureChoice: null,
    });
    await setPrefill(id, {
      name: "Keep",
      pictureChoice: { source: "drawing", drawing: { ...drawing, length: 30 } },
    });
    expect((await getIntake(t.db, id)).draft).toMatchObject({
      name: "Keep",
      pictureChoice: null,
    });
  });

  it("reads a tool draft's stored choice as null", async () => {
    const { id } = await createIntake(t.db);
    await setPrefill(id, {
      kind: "tool",
      name: "Hammer",
      pictureChoice: chosen,
    });
    expect((await getIntake(t.db, id)).draft).toMatchObject({
      kind: "tool",
      pictureChoice: null,
    });
  });

  it("gives the item the draft's choice on commit", async () => {
    const { intake } = await readyDraft({ pictureChoice: chosen });
    const item = await commitIntake(t.db, intake.id, "user:abc");
    expect(item.pictureChoice).toEqual(chosen);
    const [row] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(row?.pictureChoice).toEqual(chosen);
  });

  it("gives the item a choice of none, and no choice as SQL NULL", async () => {
    const { intake } = await readyDraft({ pictureChoice: { source: "none" } });
    expect(
      (await commitIntake(t.db, intake.id, "user:abc")).pictureChoice,
    ).toEqual({ source: "none" });
  });

  it("gives the item no choice as SQL NULL when the draft has none", async () => {
    const plain = await readyDraft();
    const item = await commitIntake(t.db, plain.intake.id, "user:abc");
    expect(item.pictureChoice).toBeNull();
    const [row] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(row?.pictureChoice).toBeNull();
  });

  it("drops a tool draft's choice on commit", async () => {
    const { intake } = await readyDraft({
      kind: "tool",
      labelQty: null,
      pictureChoice: chosen,
    });
    const item = await commitIntake(t.db, intake.id, "user:abc");
    expect(item.kind).toBe("tool");
    expect(item.pictureChoice).toBeNull();
    const [row] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(row?.pictureChoice).toBeNull();
  });
});
