import { lookup as dnsLookup } from "node:dns/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../../../../test/helpers/db";
import type { StoreDeps } from "./client";
import {
  refreshStoreProducts,
  resetStoreIndexState,
  resolveProduct,
} from "./products";
import { createPinnedFetch } from "./safe-fetch";

/**
 * Whether the store has changed its pages in a way that breaks the lookup. It
 * talks to the REAL store (Bambu Lab's, the default `storeHost`), so it is
 * opt-in and sends only a handful of polite requests: sequential, a pause
 * before each, the sitemap and product pages only, never more than twelve.
 *
 *   BINDEX_LIVE_STORE_TEST=1 npx vitest run src/server/services/store/live.test.ts
 *
 * It needs a database like every test that uses the test helpers (PGlite
 * unless TEST_DATABASE_URL is set). The bag it looks up is a MakerWorld
 * bag of heat-set inserts: "M3x5x4 Round Threaded Brass Heat-Insert Nut
 * (20PCS) - AB012", whose Model: line prints the code as "B-AB012". A second
 * bag, "M4x10 BHCS Machine Screw (10PCS) - AA175" (Model: B-AA175), is one of
 * its samples.
 */

const enabled = process.env.BINDEX_LIVE_STORE_TEST === "1";

const MAX_REQUESTS = 12;
const PAUSE_MS = 1_200;
const LINE = "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012";
const LINE_AA175 = "M4x10 BHCS Machine Screw (10PCS) - AA175";

type Seen = { status: number; body: string; headers: [string, string][] };

/** A fresh Response from a page already read (a status without a body gets none). */
function replay(page: Seen | undefined): Response {
  if (!page) throw new Error("nothing to replay");
  return new Response(page.body === "" ? null : page.body, {
    status: page.status,
    headers: page.headers,
  });
}

describe.skipIf(!enabled)("the live store", () => {
  let testDb: TestDb;
  const requested: string[] = [];

  /**
   * The app's guarded transport, counted, with a pause before every request.
   * A page already read in this run is answered from memory, so each address
   * is asked of the store once (the app itself fetches a page per lookup).
   */
  const deps = (): StoreDeps => {
    const guarded = createPinnedFetch((host) => dnsLookup(host, { all: true }));
    const seen = new Map<string, Seen>();
    return {
      fetch: async (input, init) => {
        const again = seen.get(input);
        if (again) return replay(again);
        requested.push(input);
        if (requested.length > MAX_REQUESTS) {
          throw new Error(
            `More than ${MAX_REQUESTS} requests to the live store: ${requested.join(", ")}`,
          );
        }
        await new Promise((done) => setTimeout(done, PAUSE_MS));
        const response = await guarded(input, init);
        const body = await response.text();
        // The body is decoded already: leave out what described the wire form.
        const headers = [...response.headers.entries()].filter(
          ([name]) => !["content-encoding", "content-length"].includes(name),
        );
        seen.set(input, { status: response.status, body, headers });
        return replay(seen.get(input));
      },
    };
  };

  beforeAll(async () => {
    testDb = await createTestDb();
    resetStoreIndexState();
  }, 120_000);
  afterAll(async () => {
    await testDb?.close();
  });

  it("reads the sitemap and finds the AB012 and AA175 variants by either form of their codes, and by size", async () => {
    const store = deps();
    const index = await refreshStoreProducts(testDb.db, store);
    expect(index.refreshed).toBe(true);
    expect(index.count).toBeGreaterThan(100);

    const samples = [
      {
        input: { productName: LINE, productCode: "AB012" },
        code: "AB012",
        packQty: 20,
      },
      {
        input: { productName: LINE, productCode: "B-AB012" },
        code: "AB012",
        packQty: 20,
      },
      { input: { productName: LINE }, code: "AB012", packQty: 20 },
      {
        input: { productName: LINE_AA175, productCode: "AA175" },
        code: "AA175",
        packQty: 10,
      },
      {
        input: { productName: LINE_AA175, productCode: "B-AA175" },
        code: "AA175",
        packQty: 10,
      },
      { input: { productName: LINE_AA175 }, code: "AA175", packQty: 10 },
    ];
    for (const { input, code, packQty } of samples) {
      const result = await resolveProduct(testDb.db, input, store);
      expect(result.status, JSON.stringify(input)).toBe("matched");
      if (result.status !== "matched") continue;
      expect(result.proposal, JSON.stringify(input)).toMatchObject({
        productCode: code,
        packQty,
      });
      expect(result.proposal.variantId).toMatch(/^\d{6,}$/);
      expect(result.proposal.url).toContain(`?id=${result.proposal.variantId}`);
      expect(result.proposal.productName).toMatch(new RegExp(`${code}$`));
      expect(result.proposal.priceMinor).toBeGreaterThan(0);
    }
    expect(requested.length).toBeLessThanOrEqual(MAX_REQUESTS);
    console.info(`live store: ${requested.length} requests`);
  }, 120_000);
});
