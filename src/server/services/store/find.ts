import "server-only";
import {
  canonicalProductCodes,
  extractPackQty,
  extractProductCode,
  extractSpec,
} from "@/lib/product-code";
import type { Database } from "@/server/db/types";
import type { StoreDeps } from "./client";
import { lookUpProductUrl, type ProductMatch } from "./lookup";
import { findStoreCandidates, resolveProduct } from "./products";

/** What the draft already says about the part; the typed text is read against it. */
export type TypedHints = {
  name?: string | null;
  spec?: string | null;
  packQty?: number | null;
};

/** One token that is a product code on its own: "AB012", "b-ab012", "ABC-12". */
const WHOLE_CODE = /^(?:[A-Za-z]-)?[A-Za-z]{2,3}-?[A-Za-z0-9]*\d$/;
/** Anything that starts like an address ("https://...", "ftp://..."). */
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
/** A single word with a dot and a letter suffix, such as "shop.example.net/p": an address with no scheme. */
const BARE_ADDRESS = /^\S+\.[a-z]{2,}(?:[/?#]\S*)?$/i;

/** True when typed text is a product address rather than a code or a name. */
export function looksLikeAddress(text: string): boolean {
  const trimmed = text.trim();
  return SCHEME.test(trimmed) || BARE_ADDRESS.test(trimmed);
}

/** What typed text amounts to once read: the codes, a name to search by, a size and a pack size. */
export type TypedQuery = {
  productCodes: string[];
  /** The name to match pages by; null when the text and the draft give none. */
  productName: string | null;
  spec: string | null;
  packQty: number | null;
};

/**
 * Reads typed text (not an address) together with the draft's name, spec and
 * pack size. A code on its own ("AB012", "b-ab012") takes its name from the
 * draft. A printed line or a plain name is the name itself; a code inside it
 * is picked out. A size or pack size in the text beats the draft's.
 */
export function readTypedText(text: string, hints: TypedHints): TypedQuery {
  const trimmed = text.replace(/\s+/g, " ").trim();
  const draftName = hints.name?.trim() || null;
  const draftSpec = hints.spec?.trim() || null;
  const codeOnly = WHOLE_CODE.test(trimmed);
  const productCodes = codeOnly
    ? canonicalProductCodes([trimmed])
    : canonicalProductCodes([extractProductCode(trimmed)]);
  const spec = codeOnly
    ? draftSpec
    : (extractSpec(trimmed) ?? draftSpec ?? extractSpec(draftName));
  const packQty = codeOnly
    ? (hints.packQty ?? null)
    : (extractPackQty(trimmed) ?? hints.packQty ?? null);
  let productName: string | null;
  if (codeOnly) {
    // Candidate pages are found by the draft's name, with its size added.
    productName = draftName
      ? [draftName, draftSpec].filter(Boolean).join(" ")
      : null;
  } else {
    productName = trimmed === "" ? null : trimmed;
  }
  return { productCodes, productName, spec, packQty };
}

/**
 * Finds the store product for what the owner typed, on a server that cannot
 * read a photo. The text may be a product address (looked up as a pasted
 * link; ValidationError for an address off the store, as there), a code, a
 * printed product line or a plain name; `hints` are the draft's name, spec and
 * pack size. Returns the same `ProductMatch` as a reading does.
 *
 * Text and hints together with no name to search by give
 * `{status: "none", reason: "name_needed"}`, not a guess, unless the index
 * already knows a page that carries the code. Throws NotFoundError and
 * UnavailableError for an address, like `lookUpProductUrl`.
 */
export async function findStoreProduct(
  db: Database,
  text: string,
  hints: TypedHints = {},
  deps: StoreDeps = {},
): Promise<ProductMatch> {
  if (looksLikeAddress(text)) {
    return lookUpProductUrl(db, text, deps, {
      spec: hints.spec,
      packQty: hints.packQty,
    });
  }
  const query = readTypedText(text, hints);
  if (query.productName === null) {
    // With no name, only a page the index already knows to carry the code can be found.
    const known = await findStoreCandidates(db, {
      productCodes: query.productCodes,
    });
    if (known.length === 0) return { status: "none", reason: "name_needed" };
  }
  return resolveProduct(db, query, deps);
}
