import "server-only";
import {
  extractDesignations,
  extractPackQty,
  extractSpec,
} from "@/lib/product-code";
import {
  cleanStoreUrl,
  InvalidUrlError,
  variantIdFromUrl,
} from "@/lib/url-clean";
import type { Database } from "@/server/db/types";
import { ValidationError } from "@/server/errors";
import { fetchProductPage, getStoreContext, type StoreDeps } from "./client";
import {
  chooseVariant,
  namingSpecFirst,
  type ProductPage,
  type ProductVariant,
  type WantedVariant,
} from "./product-page";

/**
 * What the owner, a label or a reading says about the part, used to choose a
 * variant on a page that has several. Every field is optional.
 */
export type VariantHints = {
  /** One printed code, in either of its forms ("AB012" or "B-AB012"). */
  productCode?: string | null;
  /** Every code the packaging offered. Any of them selects the variant. */
  productCodes?: readonly (string | null | undefined)[];
  /** The part's size, such as "M3x5x4" or "M3×5×4". */
  spec?: string | null;
  packQty?: number | null;
  /** The printed product name: a size or a pack size inside it is used when none is given. */
  productName?: string | null;
};

/**
 * The variant to ask `chooseVariant` for. The spec comes from the hints, else
 * from a spec-looking token in the product name; the pack size likewise. The
 * designations (a bearing's "6202ZZ") are read from the spec and the name.
 */
export function wantedVariant(
  hints: VariantHints,
  variantId: string | null = null,
): WantedVariant {
  return {
    variantId,
    productCode: hints.productCode,
    productCodes: hints.productCodes,
    spec: hints.spec ?? extractSpec(hints.productName),
    designations: [
      ...extractDesignations(hints.spec),
      ...extractDesignations(hints.productName),
    ],
    packQty:
      hints.packQty ??
      (hints.productName ? extractPackQty(hints.productName) : null),
  };
}

/**
 * A supplier link ready to show the owner and, once confirmed, to pass to
 * `addSupplierLink` or to `createItem`'s `supplier` (every field but
 * `available` is one of its inputs).
 */
export type SupplierProposal = {
  supplier: string;
  productName: string;
  productCode: string | null;
  variantId: string | null;
  url: string;
  packQty: number | null;
  priceMinor: number | null;
  currency: string | null;
  imageUrl: string | null;
  available: boolean | null;
};

/** One product page whose variants the owner can choose between. */
export type ProductChoice = {
  /** The page's address, without a variant selected. */
  url: string;
  handle: string | null;
  productName: string | null;
  imageUrl: string | null;
  variants: ProductVariant[];
};

export type ProductMatch =
  | { status: "matched"; proposal: SupplierProposal }
  | { status: "choose"; choices: ProductChoice[] }
  | {
      status: "none";
      reason:
        | "no_data"
        | "no_candidates"
        | "index_empty"
        | "store_unreachable"
        /** Typed text with no name to search by (a code on its own, and the draft has no name). */
        | "name_needed";
      /** The cleaned address, when a link was pasted: still worth saving as a plain link. */
      url?: string;
    };

export function toProposal(
  supplier: string,
  page: ProductPage,
  variant: ProductVariant,
): SupplierProposal {
  return {
    supplier,
    productName: variant.name,
    productCode: variant.productCode,
    variantId: variant.variantId,
    url: variant.url,
    packQty: variant.packQty,
    priceMinor: variant.priceMinor,
    currency: variant.currency,
    // The page's data may name an image for this very variant; otherwise the page's.
    imageUrl: variant.imageUrl ?? page.imageUrl,
    available: variant.available,
  };
}

/**
 * A page's variants as a choice for the owner. When the part's size is known,
 * the variants whose title names it come first and the rest follow, each in
 * page order.
 */
export function toChoice(
  page: ProductPage,
  handle: string | null,
  spec?: string | null,
): ProductChoice {
  return {
    url: page.canonicalUrl,
    handle,
    productName: page.productName,
    imageUrl: page.imageUrl,
    variants: namingSpecFirst(page.variants, spec),
  };
}

/**
 * Looks up a pasted product page. The address must be on the configured store
 * (ValidationError otherwise); an `http://` address on the store is looked up
 * over https. The variant named by `?id=` is proposed; failing that, `hints`
 * choose (a code, else the part's size and pack size: see `chooseVariant`), or
 * the page's only variant; when the page has several and none is named, the
 * variants are returned for the owner to choose. A page with no readable
 * product data gives `{status: "none"}` carrying the cleaned address.
 * Throws NotFoundError (404) and UnavailableError (network, size, time).
 */
export async function lookUpProductUrl(
  db: Database,
  url: string,
  deps: StoreDeps = {},
  hints: VariantHints = {},
): Promise<ProductMatch> {
  let cleaned: string;
  try {
    cleaned = cleanStoreUrl(url);
  } catch (error) {
    if (error instanceof InvalidUrlError) {
      throw new ValidationError(`Invalid address: ${error.message}`, {
        details: { field: "url" },
      });
    }
    throw error;
  }
  const context = await getStoreContext(db);
  const parsed = new URL(cleaned);
  if (!context.isAllowedHost(parsed.hostname)) {
    throw new ValidationError(
      `Only pages on ${context.host} can be looked up.`,
      { details: { field: "url" } },
    );
  }
  if (parsed.protocol === "http:") {
    // A pasted or printed http:// address for the store: the fetch is https
    // only, so look the same page up over https instead of failing with 503.
    if (parsed.port !== "") {
      throw new ValidationError(
        `Only https:// pages on ${context.host} can be looked up.`,
        { details: { field: "url" } },
      );
    }
    parsed.protocol = "https:";
    cleaned = cleanStoreUrl(parsed.toString());
  }
  const page = await fetchProductPage(context, cleaned, deps);
  if (page.variants.length === 0) {
    return { status: "none", reason: "no_data", url: cleaned };
  }
  const wanted = wantedVariant(hints, variantIdFromUrl(cleaned));
  const variant = chooseVariant(page.variants, wanted);
  if (variant) {
    return {
      status: "matched",
      proposal: toProposal(context.adapter.supplierName, page, variant),
    };
  }
  return {
    status: "choose",
    choices: [
      toChoice(
        page,
        context.adapter.handleFromUrl(new URL(page.canonicalUrl)),
        wanted.spec,
      ),
    ],
  };
}
