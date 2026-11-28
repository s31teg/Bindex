import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { applyStoreMatch, getIntake } from "@/server/services/intake";
import { findStoreProduct, lookUpProductUrl } from "@/server/services/store";

/**
 * POST /api/v1/intakes/{id}/lookup: read a pasted supplier product link
 * (`{"url": ...}`), or find the store product for typed text
 * (`{"query": ...}`: a product address, a code such as "AB012" or "B-AB012", a
 * printed product line or a plain name, read against the draft's name, spec and
 * pack size). A
 * `matched` page replaces the draft's supplier details wholesale (a field the
 * page does not know is cleared, so pasting a different product never keeps
 * the old code or price); `choose` lists the products or variants to pick
 * from; `none` says why nothing was found. A match also fills the draft's
 * name and spec when they are empty, from the matched variant's wording
 * ("M4x10 BHCS Machine Screw (10PCS) - AA175" gives "BHCS Machine Screw" and
 * "M4x10"); what the owner set is never replaced, even when it was set
 * while the store lookup ran. A name or size that an earlier match filled is
 * replaced by the new match's.
 */
export const POST = route({
  scope: "write",
  params: z.object({ id: uuidParam }),
  body: z
    .object({
      url: z.string().min(1).max(2000).optional(),
      query: z.string().trim().min(1).max(2000).optional(),
    })
    .refine((body) => body.url !== undefined || body.query !== undefined, {
      message: "Send a url or a query",
    }),
  handler: async ({ db, params, body }) => {
    const { draft } = await getIntake(db, params.id);
    const match =
      body.query === undefined
        ? await lookUpProductUrl(db, body.url ?? "")
        : await findStoreProduct(db, body.query, {
            name: draft.name,
            spec: draft.spec,
            packQty: draft.supplier?.packQty ?? null,
          });
    if (match.status === "matched") {
      const p = match.proposal;
      // Every field is named, nulls included: the draft's supplier merges field
      // by field, so a null here is what clears a value from an earlier link.
      const supplier = {
        supplier: p.supplier,
        productName: p.productName,
        productCode: p.productCode,
        variantId: p.variantId,
        url: p.url,
        packQty: p.packQty,
        priceMinor: p.priceMinor,
        currency: p.currency,
        imageUrl: p.imageUrl,
      };
      return {
        match,
        // An empty name and size are filled from the match's wording; what
        // is there is kept. The draft is read again under the row lock, after
        // the store answered, so what was set meanwhile is not overwritten.
        intake: await applyStoreMatch(db, params.id, supplier),
      };
    }
    return { match, intake: await getIntake(db, params.id) };
  },
});
