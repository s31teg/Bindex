import { readFileSync } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { ActionContext, ActionResult } from "@/server/actions";
import { runAction } from "@/server/actions";
import {
  intakes,
  items,
  labelPrintJobs,
  photos,
  stockMovements,
} from "@/server/db/schema";
import { resetEnvCache } from "@/server/env";
import {
  NotFoundError,
  UnavailableError,
  ValidationError,
} from "@/server/errors";
import { setLargeLabels, setRoll } from "@/server/printing/rolls";
import { listBarcodes } from "@/server/services/barcodes";
import { getCodeFor } from "@/server/services/codes";
import {
  createIntake,
  getIntake,
  listOpenIntakes,
  updateIntakeDraft,
  waitForExtraction,
} from "@/server/services/intake";
import { storePhoto } from "@/server/services/media";
import { makeMediaDir, makePlainPhoto } from "@/server/services/media.fixtures";
import { setSetting } from "@/server/services/settings";
import { resetStoreIndexState } from "@/server/services/store/products";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { makeLocation, makePrinter } from "../../../../test/helpers/factories";
import {
  type FakeZebra,
  startFakeZebra,
} from "../../../../test/helpers/fake-zebra";
import {
  chooseVariantHandler,
  chooseVariantSchema,
  createDraftHandler,
  createDraftSchema,
  discardDraftHandler,
  draftIdSchema,
  lookUpProductHandler,
  lookUpProductSchema,
  removePhotoHandler,
  saveHandler,
  saveSchema,
  startReadingHandler,
  updateDraftHandler,
  updateDraftSchema,
} from "./handlers";

const t = setupTestDb();
let mediaDir: string;
const BASE = "https://bindex.example.com";

function context(): ActionContext {
  return {
    db: t.db,
    actor: "user:test",
    user: { id: "test" },
  } as unknown as ActionContext;
}

beforeAll(async () => {
  mediaDir = await makeMediaDir();
  process.env.MEDIA_DIR = mediaDir;
  process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex_unused";
  resetEnvCache();
});
afterAll(async () => {
  await rm(mediaDir, { recursive: true, force: true });
});

const fakes: FakeZebra[] = [];
beforeEach(async () => {
  await resetData(t.db);
  resetStoreIndexState();
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  for (const entry of await readdir(mediaDir)) {
    await rm(path.join(mediaDir, entry), { recursive: true, force: true });
  }
  await setSetting(t.db, "storeHost", "store.example.com");
  await setSetting(t.db, "publicBaseUrl", BASE);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(fakes.splice(0).map((zebra) => zebra.close()));
});

let photoCounter = 0;
async function addPhoto(intakeId: string) {
  photoCounter += 1;
  return storePhoto(t.db, {
    bytes: await makePlainPhoto(500 + photoCounter, 400),
    intakeId,
    kind: "packaging",
  });
}

const PRODUCT_URL = "https://uk.store.example.com/products/heat-insert-nut";
const variant = (sku: string, code: string, pack: number) => ({
  "@type": "Product",
  sku,
  name: `M3x5x4 Brass Heat-Set Insert Nut (${pack}PCS) - ${code}`,
  offers: {
    url: `${PRODUCT_URL}?id=${sku}`,
    price: "1.25",
    priceCurrency: "GBP",
    availability: "https://schema.org/InStock",
  },
});
const page = (variants: ReturnType<typeof variant>[]) =>
  `<script type="application/ld+json">${JSON.stringify({
    "@type": "ProductGroup",
    name: "Brass Heat-Set Insert Nut",
    hasVariant: variants,
  })}</script>`;

function storeFetch(routes: Record<string, string | Error>) {
  return {
    fetch: async (input: string) => {
      const route = routes[input];
      if (route instanceof Error) throw route;
      if (route === undefined) return new Response("", { status: 404 });
      return new Response(route, {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    },
  };
}

async function readyDraft(overrides: Record<string, unknown> = {}) {
  const place = await makeLocation(t.db, { kind: "box", name: "Box 01" });
  const draft = await createIntake(t.db);
  await updateIntakeDraft(t.db, draft.id, {
    name: "Heat-set insert",
    spec: "M3×5×4",
    material: "Brass",
    quantity: 20,
    locationId: place.id,
    ...overrides,
  });
  return { draft, place };
}

describe("createDraftHandler", () => {
  it("creates an empty draft that shows in the list of open drafts", async () => {
    const { id } = await createDraftHandler({}, context());
    const open = await listOpenIntakes(t.db);
    expect(open.map((row) => row.id)).toEqual([id]);
    expect(open[0]).toMatchObject({ photoCount: 0, name: null });
  });

  it("starts with the place it was opened from as the draft's place", async () => {
    const place = await makeLocation(t.db, { kind: "shelf", name: "Shelf A" });
    const { id } = await createDraftHandler(
      { locationId: place.id },
      context(),
    );
    const view = await getIntake(t.db, id);
    expect(view.draft.locationId).toBe(place.id);
    // The place is chosen up front and shows in the list of drafts as any draft does.
    expect((await listOpenIntakes(t.db)).map((row) => row.id)).toEqual([id]);
  });

  it("leaves the place out when it does not exist or is archived", async () => {
    const archived = await makeLocation(t.db, {
      kind: "shelf",
      name: "Old shelf",
      archivedAt: new Date(),
    });
    for (const locationId of [
      "00000000-0000-4000-8000-000000000000",
      archived.id,
    ]) {
      const { id } = await createDraftHandler({ locationId }, context());
      expect((await getIntake(t.db, id)).draft.locationId).toBeNull();
    }
    for (const locationId of [null, undefined]) {
      const { id } = await createDraftHandler({ locationId }, context());
      expect((await getIntake(t.db, id)).draft.locationId).toBeNull();
    }
  });

  it("carries a barcode from Put away in the draft, as it is kept", async () => {
    const { id } = await createDraftHandler(
      { barcode: " 5 012345 678924 " },
      context(),
    );
    const view = await getIntake(t.db, id);
    expect(view.draft.barcodes).toEqual(["5012345678924"]);
    expect(view.draft.barcodeChoices).toEqual({});
  });

  it("ignores a barcode that is refused, as an unknown place is ignored", async () => {
    for (const barcode of [
      "7K2Q9X",
      "heat insert",
      "https://bindex.example.com/p",
      "ab",
      "",
      null,
      undefined,
    ]) {
      const { id } = await createDraftHandler({ barcode }, context());
      expect((await getIntake(t.db, id)).draft.barcodes).toEqual([]);
    }
  });

  it("takes the place and the barcode together", async () => {
    const place = await makeLocation(t.db, { kind: "shelf", name: "Shelf B" });
    const { id } = await createDraftHandler(
      { locationId: place.id, barcode: "5012345678924" },
      context(),
    );
    const view = await getIntake(t.db, id);
    expect(view.draft).toMatchObject({
      locationId: place.id,
      barcodes: ["5012345678924"],
    });
  });

  it("is validated like every action: a place that is not an id is refused", async () => {
    expect(createDraftSchema.safeParse({}).success).toBe(true);
    expect(
      createDraftSchema.safeParse({ barcode: "5012345678924" }).success,
    ).toBe(true);
    expect(createDraftSchema.safeParse({ barcode: 7 }).success).toBe(false);
    expect(
      createDraftSchema.safeParse({ barcode: "5".repeat(201) }).success,
    ).toBe(false);
    expect(createDraftSchema.safeParse({ locationId: null }).success).toBe(
      true,
    );
    expect(createDraftSchema.safeParse({ locationId: "B2" }).success).toBe(
      false,
    );
    expect(createDraftSchema.safeParse({ locationId: 7 }).success).toBe(false);
    const result = await runAction(
      createDraftSchema,
      { locationId: "not-an-id" },
      createDraftHandler,
      { requireUser: async () => ({ id: "test" }) as never, getDb: () => t.db },
    );
    expect(result.ok).toBe(false);
    expect(await listOpenIntakes(t.db)).toEqual([]);
  });
});

describe("updateDraftHandler", () => {
  it("saves a patch to the draft and leaves other fields alone", async () => {
    const { id } = await createDraftHandler({}, context());
    await updateDraftHandler(
      updateDraftSchema.parse({ id, patch: { name: " Hex nut ", spec: "M3" } }),
      context(),
    );
    await updateDraftHandler(
      updateDraftSchema.parse({ id, patch: { material: "Steel" } }),
      context(),
    );
    expect((await getIntake(t.db, id)).draft).toMatchObject({
      name: "Hex nut",
      spec: "M3",
      material: "Steel",
    });
  });

  it("rejects values the draft cannot hold", () => {
    const id = crypto.randomUUID();
    expect(
      updateDraftSchema.safeParse({ id, patch: { kind: "gadget" } }).success,
    ).toBe(false);
    expect(updateDraftSchema.safeParse({ id: "nope", patch: {} }).success).toBe(
      false,
    );
    expect(
      updateDraftSchema.safeParse({ id, patch: { quantity: -1 } }).success,
    ).toBe(false);
  });

  it("clears the supplier with null", async () => {
    const { id } = await createDraftHandler({}, context());
    await updateIntakeDraft(t.db, id, {
      supplier: { url: `${PRODUCT_URL}?id=1`, productCode: "AB012" },
    });
    await updateDraftHandler(
      updateDraftSchema.parse({ id, patch: { supplier: null } }),
      context(),
    );
    expect((await getIntake(t.db, id)).draft.supplier).toBeNull();
  });

  it("refuses a draft that has been saved or discarded", async () => {
    const { id } = await createDraftHandler({}, context());
    await discardDraftHandler(draftIdSchema.parse({ id }), context());
    await expect(
      updateDraftHandler(
        updateDraftSchema.parse({ id, patch: { name: "x" } }),
        context(),
      ),
    ).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("removePhotoHandler", () => {
  it("detaches the photo and returns the draft without it", async () => {
    const draft = await createIntake(t.db);
    const first = await addPhoto(draft.id);
    const second = await addPhoto(draft.id);
    const snapshot = await removePhotoHandler(
      { id: draft.id, photoId: first.id },
      context(),
    );
    expect(snapshot.photos.map((photo) => photo.id)).toEqual([second.id]);
  });
});

describe("startReadingHandler", () => {
  it("needs a photo", async () => {
    const draft = await createIntake(t.db);
    await expect(
      startReadingHandler({ id: draft.id }, context()),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("with vision off finishes without a reading and says so", async () => {
    const draft = await createIntake(t.db);
    await addPhoto(draft.id);
    const started = await startReadingHandler({ id: draft.id }, context());
    // The reading runs detached, and with vision off it can finish before the
    // handler re-reads the draft: both states are a correct answer here.
    expect(["running", "done"]).toContain(started.extraction.status);
    await waitForExtraction(draft.id);
    const finished = await getIntake(t.db, draft.id);
    expect(finished.extraction.status).toBe("done");
    expect(finished.extraction.result?.visionEnabled).toBe(false);
    expect(finished.extraction.result?.reading).toBeNull();
  });
});

describe("lookUpProductHandler", () => {
  const a = variant("41000000000001", "AB009", 20);
  const b = variant("41000000000002", "AB012", 20);

  it("applies the variant named in the address and starts the quantity at its pack size", async () => {
    const draft = await createIntake(t.db);
    const result = await lookUpProductHandler(
      lookUpProductSchema.parse({
        id: draft.id,
        url: `${PRODUCT_URL}?id=41000000000002`,
      }),
      context(),
      {
        store: storeFetch({
          [`${PRODUCT_URL}?id=41000000000002`]: page([a, b]),
        }),
      },
    );
    expect(result.status).toBe("applied");
    const view = await getIntake(t.db, draft.id);
    expect(view.draft.supplier).toMatchObject({
      productCode: "AB012",
      packQty: 20,
      variantId: "41000000000002",
    });
    expect(view.draft.quantity).toBe(20);
  });

  it("keeps a quantity the owner already set", async () => {
    const draft = await createIntake(t.db);
    await updateIntakeDraft(t.db, draft.id, { quantity: 7 });
    await lookUpProductHandler(
      { id: draft.id, url: `${PRODUCT_URL}?id=41000000000002` },
      context(),
      {
        store: storeFetch({
          [`${PRODUCT_URL}?id=41000000000002`]: page([a, b]),
        }),
      },
    );
    expect((await getIntake(t.db, draft.id)).draft.quantity).toBe(7);
  });

  it("offers the variants when the page has several and none is named", async () => {
    const draft = await createIntake(t.db);
    const result = await lookUpProductHandler(
      { id: draft.id, url: PRODUCT_URL },
      context(),
      { store: storeFetch({ [PRODUCT_URL]: page([a, b]) }) },
    );
    expect(result.status).toBe("choose");
    if (result.status !== "choose") return;
    expect(result.options.map((option) => option.productCode)).toEqual([
      "AB009",
      "AB012",
    ]);
    // One page: the screen says "the page lists several variants".
    expect(result.pages).toBe(1);
    // Nothing is applied until one is chosen.
    expect((await getIntake(t.db, draft.id)).draft.supplier).toBeNull();
  });

  it("keeps a page without product data as a plain link", async () => {
    const draft = await createIntake(t.db);
    const result = await lookUpProductHandler(
      { id: draft.id, url: PRODUCT_URL },
      context(),
      { store: storeFetch({ [PRODUCT_URL]: "<html>No data</html>" }) },
    );
    expect(result.status).toBe("link-only");
    expect((await getIntake(t.db, draft.id)).draft.supplier).toMatchObject({
      url: PRODUCT_URL,
      productCode: null,
    });
  });

  it("keeps an ordinary link to another shop as a plain link, without a lookup", async () => {
    const draft = await createIntake(t.db);
    const result = await lookUpProductHandler(
      {
        id: draft.id,
        url: "https://shop.example.net/item/heat-insert-m4?ref=abc",
      },
      context(),
      // Any fetch would throw: another shop is never fetched.
      { store: storeFetch({}) },
    );
    expect(result).toMatchObject({ status: "link-only", reason: "other-site" });
    expect((await getIntake(t.db, draft.id)).draft.supplier).toMatchObject({
      supplier: "shop.example.net",
      url: "https://shop.example.net/item/heat-insert-m4",
      productCode: null,
      packQty: null,
    });
  });

  it("still refuses something that is not an address and changes nothing", async () => {
    const draft = await createIntake(t.db);
    await expect(
      lookUpProductHandler(
        { id: draft.id, url: "ftp://shop.example.org/x" },
        context(),
        { store: storeFetch({}) },
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    expect((await getIntake(t.db, draft.id)).draft.supplier).toBeNull();
  });

  it("reports an unreachable store as unavailable and changes nothing", async () => {
    const draft = await createIntake(t.db);
    await expect(
      lookUpProductHandler({ id: draft.id, url: PRODUCT_URL }, context(), {
        store: storeFetch({
          [PRODUCT_URL]: new Error("getaddrinfo ENOTFOUND"),
        }),
      }),
    ).rejects.toBeInstanceOf(UnavailableError);
    expect((await getIntake(t.db, draft.id)).draft.supplier).toBeNull();
  });

  it("answers an unknown draft with not found through runAction", async () => {
    const result: ActionResult<unknown> = await runAction(
      lookUpProductSchema,
      { id: crypto.randomUUID(), url: PRODUCT_URL },
      (data, ctx) =>
        lookUpProductHandler(data, ctx, {
          store: storeFetch({ [`${PRODUCT_URL}?id=1`]: page([a]) }),
        }),
      {
        requireUser: async () => ({ id: "test" }) as never,
        getDb: () => t.db,
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).not.toBe("internal_error");
  });
});

describe("lookUpProductHandler with typed text", () => {
  const fixture = (name: string) =>
    readFileSync(
      new URL(`../../../../test/fixtures/store/${name}`, import.meta.url),
      "utf8",
    );
  const ROUND =
    "https://uk.store.example.com/products/round-threaded-brass-heat-insert-nut";
  const LINE = "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012";
  const routes = {
    "https://store.example.com/sitemap.xml": fixture("sitemap-index.xml"),
    "https://uk.store.example.com/sitemap_products_1.xml": fixture(
      "sitemap-products.xml",
    ),
    [ROUND]: fixture("prefixed-variants.html"),
    [`${ROUND}?id=41000000000004`]: fixture("prefixed-variants.html"),
  };
  const lookUp = (
    id: string,
    field: { url: string } | { query: string },
    store: Record<string, string | Error> = routes,
  ) =>
    lookUpProductHandler(
      lookUpProductSchema.parse({ id, ...field }),
      context(),
      { store: storeFetch(store) },
    );

  it("still takes an address in the url field, as before", async () => {
    const draft = await createIntake(t.db);
    const result = await lookUp(draft.id, {
      url: `${ROUND}?id=41000000000004`,
    });
    expect(result.status).toBe("applied");
    expect((await getIntake(t.db, draft.id)).draft.supplier).toMatchObject({
      productCode: "AB012",
      variantId: "41000000000004",
    });
  });

  it("takes the same text in the query field", async () => {
    const draft = await createIntake(t.db);
    const result = await lookUp(draft.id, {
      query: `${ROUND}?id=41000000000004`,
    });
    expect(result.status).toBe("applied");
    expect(
      lookUpProductSchema.safeParse({ id: draft.id, query: "AB012" }).success,
    ).toBe(true);
    expect(lookUpProductSchema.safeParse({ id: draft.id }).success).toBe(false);
    expect(
      lookUpProductSchema.safeParse({ id: draft.id, url: "  " }).success,
    ).toBe(false);
  });

  it("uses the draft's size to settle an address with several variants and none named", async () => {
    const draft = await createIntake(t.db);
    await updateIntakeDraft(t.db, draft.id, { spec: "M3×5×4" });
    const result = await lookUp(draft.id, { url: ROUND });
    expect(result.status).toBe("applied");
    expect((await getIntake(t.db, draft.id)).draft.supplier).toMatchObject({
      productCode: "AB012",
    });
    // Without a size the owner chooses.
    const other = await createIntake(t.db);
    expect((await lookUp(other.id, { url: ROUND })).status).toBe("choose");
  });

  it("keeps an address on another site as a plain link, in either field", async () => {
    for (const field of [
      { url: "https://shop.example.net/item/insert?ref=a" },
      { query: "https://shop.example.net/item/insert?ref=a" },
    ]) {
      const draft = await createIntake(t.db);
      const result = await lookUp(draft.id, field, {});
      expect(result).toMatchObject({
        status: "link-only",
        reason: "other-site",
      });
      expect((await getIntake(t.db, draft.id)).draft.supplier).toMatchObject({
        supplier: "shop.example.net",
        url: "https://shop.example.net/item/insert",
      });
    }
  });

  it.each([
    "AB012",
    "B-AB012",
    "b-ab012",
  ])("finds the code %s from the draft's name and size, and applies it", async (text) => {
    const draft = await createIntake(t.db);
    await updateIntakeDraft(t.db, draft.id, {
      name: "Heat-set insert",
      spec: "M3×5×4",
    });
    const result = await lookUp(draft.id, { query: text });
    expect(result.status).toBe("applied");
    const view = await getIntake(t.db, draft.id);
    expect(view.draft.supplier).toMatchObject({
      supplier: "Bambu Lab",
      productCode: "AB012",
      variantId: "41000000000004",
      packQty: 20,
      url: `${ROUND}?id=41000000000004`,
      imageUrl: "https://cdn.example.net/1e8f844f148a.png",
    });
    expect(view.draft.quantity).toBe(20);
  });

  it("finds a printed product line, and a plain name with a size, in the url field too", async () => {
    for (const field of [
      { query: LINE },
      { url: LINE },
      { query: "heat-set insert M3x5x4" },
    ]) {
      const draft = await createIntake(t.db);
      const result = await lookUp(draft.id, field);
      expect(result.status, JSON.stringify(field)).toBe("applied");
      expect((await getIntake(t.db, draft.id)).draft.supplier).toMatchObject({
        productCode: "AB012",
      });
    }
  });

  it("fills an empty name and an empty size from the matched variant's wording", async () => {
    // No photo reading: the owner typed the bag's printed line into Find.
    const draft = await createIntake(t.db);
    const result = await lookUp(draft.id, { query: LINE });
    expect(result.status).toBe("applied");
    const view = await getIntake(t.db, draft.id);
    expect(view.draft).toMatchObject({
      name: "Brass Heat-Insert Nut",
      spec: "M3x5x4",
      supplier: { productCode: "AB012" },
    });
    // The snapshot the screen follows carries them too.
    if (result.status === "applied") {
      expect(result.snapshot.draft).toMatchObject({
        name: "Brass Heat-Insert Nut",
        spec: "M3x5x4",
      });
    }
  });

  it("never replaces a name or a size the owner typed", async () => {
    const named = await createIntake(t.db);
    await updateIntakeDraft(t.db, named.id, { name: "Brass inserts" });
    await lookUp(named.id, { query: LINE });
    expect((await getIntake(t.db, named.id)).draft).toMatchObject({
      name: "Brass inserts",
      spec: "M3x5x4",
    });

    const both = await createIntake(t.db);
    await updateIntakeDraft(t.db, both.id, {
      name: "Brass inserts",
      spec: "M3×5×4",
    });
    await lookUp(both.id, { query: LINE });
    expect((await getIntake(t.db, both.id)).draft).toMatchObject({
      name: "Brass inserts",
      spec: "M3×5×4",
      supplier: { productCode: "AB012" },
    });
  });

  it("fills nothing when the match is not applied", async () => {
    const draft = await createIntake(t.db);
    await lookUp(draft.id, { query: "Quantum flux capacitor" });
    expect((await getIntake(t.db, draft.id)).draft).toMatchObject({
      name: null,
      spec: null,
    });
  });

  it("says a name is needed for a code with an empty draft, and changes nothing", async () => {
    const draft = await createIntake(t.db);
    const before = await getIntake(t.db, draft.id);
    const result = await lookUp(draft.id, { query: "AB012" });
    expect(result).toMatchObject({ status: "none", reason: "name_needed" });
    // The draft comes back as it was.
    if (result.status === "none") {
      expect(result.snapshot.draft).toMatchObject({ supplier: null });
    }
    expect((await getIntake(t.db, draft.id)).draft).toEqual(before.draft);
  });

  it("offers the variants for a name that fits a page of several when no size is known", async () => {
    const draft = await createIntake(t.db);
    const result = await lookUp(draft.id, {
      query: "Round Threaded Brass Heat-Insert Nut",
    });
    expect(result.status).toBe("choose");
    if (result.status !== "choose") return;
    expect(result.options.map((o) => o.productCode)).toContain("AB012");
    expect(result.options.map((o) => o.productCode)).not.toContain("ZH083");
    expect((await getIntake(t.db, draft.id)).draft.supplier).toBeNull();
  });

  it("answers that the store cannot be reached, and changes nothing", async () => {
    const draft = await createIntake(t.db);
    await updateIntakeDraft(t.db, draft.id, { name: "Heat-set insert" });
    const result = await lookUp(draft.id, { query: "AB012" }, {});
    expect(result).toMatchObject({
      status: "none",
      reason: "store_unreachable",
    });
    expect((await getIntake(t.db, draft.id)).draft.supplier).toBeNull();
  });

  it("says nothing fits when the index has nothing like the name", async () => {
    const draft = await createIntake(t.db);
    const result = await lookUp(draft.id, { query: "Quantum flux capacitor" });
    expect(result).toMatchObject({ status: "none", reason: "no_candidates" });
  });
});

describe("chooseVariantHandler", () => {
  it("applies the chosen variant and the pack size", async () => {
    const draft = await createIntake(t.db);
    const parsed = chooseVariantSchema.parse({
      id: draft.id,
      variant: {
        url: `${PRODUCT_URL}?id=41000000000002`,
        productName: "Brass Heat-Set Insert Nut",
        name: "M3x5x4 Brass Heat-Set Insert Nut (20PCS) - AB012",
        variantId: "41000000000002",
        productCode: "AB012",
        packQty: 20,
        imageUrl: null,
      },
    });
    const snapshot = await chooseVariantHandler(parsed, context());
    expect(snapshot.draft.supplier).toMatchObject({
      productCode: "AB012",
      packQty: 20,
      url: `${PRODUCT_URL}?id=41000000000002`,
    });
    expect(snapshot.draft.quantity).toBe(20);
  });

  it("fills an empty name and size from the chosen variant, and keeps what was typed", async () => {
    const choice = {
      url: `${PRODUCT_URL}?id=41000000000002`,
      productName: "Brass Heat-Set Insert Nut",
      name: "M3x5x4 Brass Heat-Set Insert Nut (20PCS) - AB012",
      variantId: "41000000000002",
      productCode: "AB012",
      packQty: 20,
      imageUrl: null,
    };
    const empty = await createIntake(t.db);
    const filled = await chooseVariantHandler(
      chooseVariantSchema.parse({ id: empty.id, variant: choice }),
      context(),
    );
    // No material is known, so the name has two label lines and prints whole.
    expect(filled.draft).toMatchObject({
      name: "Brass Heat-Set Insert Nut",
      spec: "M3x5x4",
    });

    const typed = await createIntake(t.db);
    await updateIntakeDraft(t.db, typed.id, { name: "Inserts", spec: "M3" });
    const kept = await chooseVariantHandler(
      chooseVariantSchema.parse({ id: typed.id, variant: choice }),
      context(),
    );
    expect(kept.draft).toMatchObject({ name: "Inserts", spec: "M3" });
  });

  it("a second product replaces the name and size the first one filled, and never what the owner changed", async () => {
    const choice = (name: string, code: string) => ({
      url: `${PRODUCT_URL}?id=41000000000002`,
      productName: "Store product",
      name,
      variantId: "41000000000002",
      productCode: code,
      packQty: 10,
      imageUrl: null,
    });
    const pick = (id: string, name: string, code: string) =>
      chooseVariantHandler(
        chooseVariantSchema.parse({ id, variant: choice(name, code) }),
        context(),
      );

    const draft = await createIntake(t.db);
    const first = await pick(
      draft.id,
      "M4x10 BHCS Machine Screw (10PCS) - AA175",
      "AA175",
    );
    expect(first.draft).toMatchObject({
      name: "BHCS Machine Screw",
      spec: "M4x10",
    });
    // Another product: the card changes, and so do the name and size the first one filled.
    const second = await pick(
      draft.id,
      "M3x5x4 Brass Heat-Set Insert Nut (20PCS) - AB012",
      "AB012",
    );
    expect(second.draft).toMatchObject({
      name: "Brass Heat-Set Insert Nut",
      spec: "M3x5x4",
      supplier: { productCode: "AB012" },
    });

    // The owner changes the name: from then on it is theirs.
    const own = await createIntake(t.db);
    await pick(own.id, "M4x10 BHCS Machine Screw (10PCS) - AA175", "AA175");
    await updateIntakeDraft(t.db, own.id, { name: "Black screws" });
    const kept = await pick(
      own.id,
      "M3x5x4 Brass Heat-Set Insert Nut (20PCS) - AB012",
      "AB012",
    );
    expect(kept.draft).toMatchObject({
      name: "Black screws",
      spec: "M3x5x4",
    });
  });

  it("refuses an address that is not a web address", () => {
    const draft = { id: crypto.randomUUID() };
    expect(() =>
      chooseVariantSchema.parse({ ...draft, variant: { url: "" } }),
    ).toThrow();
  });
});

describe("saveHandler", () => {
  it("saves the item without printing and attaches the photos", async () => {
    const { draft, place } = await readyDraft();
    const photo = await addPhoto(draft.id);
    const result = await saveHandler(
      saveSchema.parse({ id: draft.id, print: false }),
      context(),
    );
    expect(result).toMatchObject({ label: "skipped", message: "Saved." });
    // The screen opens the item at its short code, so the result carries it.
    expect(result.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);
    expect(await getCodeFor(t.db, { itemId: result.itemId })).toBe(result.code);
    const [row] = await t.db
      .select()
      .from(items)
      .where(eq(items.id, result.itemId));
    expect(row).toMatchObject({
      name: "Heat-set insert",
      primaryPhotoId: photo.id,
    });
    const movements = await t.db.select().from(stockMovements);
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({ delta: 20, locationId: place.id });
    const [intake] = await t.db
      .select()
      .from(intakes)
      .where(eq(intakes.id, draft.id));
    expect(intake?.status).toBe("done");
  });

  it("remembers the carried barcode with source scan and a retail number read from a photo with source photo", async () => {
    const place = await makeLocation(t.db, { kind: "box", name: "Box 07" });
    const { id } = await createDraftHandler(
      { locationId: place.id, barcode: "5012345678924" },
      context(),
    );
    await updateIntakeDraft(t.db, id, {
      name: "Hex nut",
      spec: "M4",
      quantity: 5,
    });
    const stored = await addPhoto(id);
    await t.db
      .update(photos)
      .set({
        decoded: [
          { format: "EAN_13", text: "5012345678917" },
          { format: "CODE_128", text: "BX-4417-M3" },
        ],
      })
      .where(eq(photos.id, stored.id));
    const result = await saveHandler(
      saveSchema.parse({ id, print: false }),
      context(),
    );
    const rows = await listBarcodes(t.db, result.itemId);
    // The carried barcode is "scan" (the Add screen's save), a photo's retail number "photo",
    // and the unticked Code 128 is not remembered.
    expect(rows.map((r) => [r.text, r.source]).sort()).toEqual([
      ["5012345678917", "photo"],
      ["5012345678924", "scan"],
    ]);
  });

  it("remembers what the screen's ticks say: a tick sent with the save wins over the last autosave", async () => {
    const { draft } = await readyDraft();
    const stored = await addPhoto(draft.id);
    await t.db
      .update(photos)
      .set({
        decoded: [
          { format: "EAN_13", text: "5012345678900" },
          { format: "CODE_128", text: "BX-4417-M3" },
        ],
      })
      .where(eq(photos.id, stored.id));
    const result = await saveHandler(
      saveSchema.parse({
        id: draft.id,
        print: false,
        // The retail number unticked, the shop's code ticked, written in any form.
        fields: {
          barcodeChoices: { "5012345678900": false, "bx-4417-m3": true },
        },
      }),
      context(),
    );
    const rows = await listBarcodes(t.db, result.itemId);
    expect(rows.map((r) => [r.text, r.source])).toEqual([
      ["BX-4417-M3", "photo"],
    ]);
  });

  it("takes the form as sent, so a save never depends on the last autosave", async () => {
    const { draft } = await readyDraft();
    const result = await saveHandler(
      saveSchema.parse({
        id: draft.id,
        print: false,
        fields: { name: "Hex nut", quantity: 210, minQty: 50 },
      }),
      context(),
    );
    const [row] = await t.db
      .select()
      .from(items)
      .where(eq(items.id, result.itemId));
    expect(row).toMatchObject({ name: "Hex nut", minQty: 50 });
  });

  it("gives the item the picture the draft's fields carry", async () => {
    const { draft } = await readyDraft();
    const hexNut = {
      source: "drawing",
      drawing: {
        type: "nut",
        thread: "M3",
        length: null,
        outerDiameter: null,
        material: "steel",
      },
    };
    const result = await saveHandler(
      saveSchema.parse({
        id: draft.id,
        print: false,
        fields: { name: "Coupling nut", pictureChoice: hexNut },
      }),
      context(),
    );
    const [row] = await t.db
      .select()
      .from(items)
      .where(eq(items.id, result.itemId));
    expect(row).toMatchObject({
      name: "Coupling nut",
      pictureChoice: hexNut,
    });
  });

  it("gives the item no picture when the fields carry none, or a refused one", async () => {
    const { draft } = await readyDraft();
    const none = await saveHandler(
      saveSchema.parse({
        id: draft.id,
        print: false,
        fields: { pictureChoice: null },
      }),
      context(),
    );
    const [row] = await t.db
      .select()
      .from(items)
      .where(eq(items.id, none.itemId));
    expect(row?.pictureChoice).toBeNull();
    expect(() =>
      saveSchema.parse({
        id: draft.id,
        print: false,
        fields: { pictureChoice: { source: "drawing" } },
      }),
    ).toThrow();
  });

  it("drops a tool's picture on the way in, even when the browser still sends one", async () => {
    const { draft } = await readyDraft();
    const result = await saveHandler(
      saveSchema.parse({
        id: draft.id,
        print: false,
        fields: { kind: "tool", pictureChoice: { source: "none" } },
      }),
      context(),
    );
    const [row] = await t.db
      .select()
      .from(items)
      .where(eq(items.id, result.itemId));
    expect(row).toMatchObject({ kind: "tool", pictureChoice: null });
  });

  it("does not print a quantity on a tool's label", async () => {
    const { draft } = await readyDraft({ labelQty: 20 });
    const result = await saveHandler(
      saveSchema.parse({
        id: draft.id,
        print: false,
        fields: { kind: "tool", labelQty: 20 },
      }),
      context(),
    );
    const [row] = await t.db
      .select()
      .from(items)
      .where(eq(items.id, result.itemId));
    expect(row).toMatchObject({ kind: "tool", labelQty: null });
  });

  it("sends the label to the default printer and names it", async () => {
    const zebra = await startFakeZebra();
    fakes.push(zebra);
    await makePrinter(t.db, {
      name: "ZD420-203dpi",
      port: zebra.port,
      useStoredFormats: false,
    });
    const { draft } = await readyDraft();
    const result = await saveHandler(
      saveSchema.parse({ id: draft.id, print: true }),
      context(),
    );
    expect(result.label).toBe("printed");
    expect(result.message).toBe("Saved. Label sent to ZD420-203dpi.");
  });

  it("saves the item, prints nothing and says why when the default printer holds the 50 × 40 mm roll", async () => {
    const zebra = await startFakeZebra();
    fakes.push(zebra);
    const printer = await makePrinter(t.db, {
      name: "ZD420-203dpi",
      port: zebra.port,
      useStoredFormats: false,
    });
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    const { draft } = await readyDraft();
    const result = await saveHandler(
      saveSchema.parse({ id: draft.id, print: true }),
      context(),
    );
    expect(result.label).toBe("unavailable");
    expect(result.message).toBe(
      "Saved. The label was not printed: ZD420-203dpi has the 50 × 40 mm roll in, not the 35 × 15 mm roll. Print it from the item.",
    );
    // The item exists; no connection was made, and no job was recorded.
    expect(zebra.jobs).toHaveLength(0);
    const saved = await t.db
      .select()
      .from(items)
      .where(eq(items.id, result.itemId));
    expect(saved).toHaveLength(1);
    expect(await t.db.select().from(labelPrintJobs)).toHaveLength(0);
  });

  it("saves the item and says the label is waiting when the printer is off", async () => {
    const zebra = await startFakeZebra({ mode: "refuse" });
    fakes.push(zebra);
    await makePrinter(t.db, { port: zebra.port, useStoredFormats: false });
    const { draft } = await readyDraft();
    const result = await saveHandler(
      saveSchema.parse({ id: draft.id, print: true }),
      context(),
    );
    expect(result.label).toBe("waiting");
    expect(result.message).toContain("waiting in Labels");
    const saved = await t.db
      .select()
      .from(items)
      .where(eq(items.id, result.itemId));
    expect(saved).toHaveLength(1);
  });

  it("saves the item and says so when no printer is set up", async () => {
    const { draft } = await readyDraft();
    const result = await saveHandler(
      saveSchema.parse({ id: draft.id, print: true }),
      context(),
    );
    expect(result.label).toBe("unavailable");
    expect(result.message).toMatch(
      /^Saved\. The label was not printed: No printer is set up/,
    );
  });

  it("names what is missing when the draft is not ready, and leaves it open", async () => {
    const draft = await createIntake(t.db);
    const result = await runAction(
      saveSchema,
      { id: draft.id, print: false },
      saveHandler,
      { requireUser: async () => ({ id: "test" }) as never, getDb: () => t.db },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.fields).toMatchObject({
      name: expect.any(String),
      locationId: expect.any(String),
    });
    expect((await getIntake(t.db, draft.id)).status).toBe("draft");
  });

  it("will not save the same draft twice", async () => {
    const { draft } = await readyDraft();
    await saveHandler({ id: draft.id, print: false }, context());
    await expect(
      saveHandler({ id: draft.id, print: false }, context()),
    ).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("discardDraftHandler", () => {
  it("removes the draft from the list and lets go of its photos", async () => {
    const draft = await createIntake(t.db);
    await addPhoto(draft.id);
    await discardDraftHandler({ id: draft.id }, context());
    expect(await listOpenIntakes(t.db)).toEqual([]);
    expect((await getIntake(t.db, draft.id)).photos).toEqual([]);
  });

  it("answers an unknown draft with not found", async () => {
    await expect(
      discardDraftHandler({ id: crypto.randomUUID() }, context()),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
