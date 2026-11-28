/**
 * Words and rules shared by the two places that find a store product from
 * typed text: the add-from-photo draft's Supplier card and the item page's
 * store-link form. Plain values only (no React), so a test can read them.
 */

import type { SupplierSnapshot, VariantOption } from "./snapshot";

/** "AB012 · Pack of 20", whichever parts are known. */
export function supplierLine(
  supplier: Pick<SupplierSnapshot, "productCode" | "packQty">,
): string | null {
  const parts = [
    supplier.productCode,
    supplier.packQty ? `Pack of ${supplier.packQty}` : null,
  ].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** Why typed text found nothing: the server's `none` reasons. */
export type NoneReason =
  | "no_data"
  | "name_needed"
  | "no_candidates"
  | "index_empty"
  | "store_unreachable";

export const FIND_LABEL = "Product link, code or name";
export const FIND_HELP =
  "Type the code printed on the bag (for example AB012), or paste the product page.";
export const FIND_BUTTON = "Find";
export const FIND_BUSY = "Finding…";

/** Said after a look-up that failed outright, behind the server's own message. */
export const LOOKUP_ERROR_ADVICE =
  "Check what you typed, or paste the product link, or leave the supplier empty.";

const NONE_MESSAGES: Record<NoneReason, string> = {
  // A page with no product data keeps its address as a plain link, so this is
  // only a fallback for an answer that carries no address.
  no_data:
    "That page has no product details. Try the code or name, or paste the product link.",
  name_needed:
    "Type the product's name as well, or fill in the Name above, so Bindex knows where to look.",
  no_candidates:
    "No store product looks like that. Try the name as printed on the bag, or paste the product link.",
  index_empty:
    "The store's product list has not been loaded yet. Try again in a moment, or paste the product link.",
  store_unreachable:
    "The store could not be reached. Check the connection and try again, or paste the product link.",
};

/** One sentence for a look-up that found nothing. Unknown reasons get the general one. */
export function noneMessage(reason: string): string {
  return NONE_MESSAGES[reason as NoneReason] ?? NONE_MESSAGES.no_candidates;
}

/**
 * What is said above a list of variants to choose from. One page that lists
 * several variants says so; choices that come from more than one store page
 * are "products", since the owner is choosing between pages as well.
 */
export function variantsMessage(pages: number): string {
  return pages > 1
    ? "These store products fit. Choose yours."
    : "The page lists several variants. Choose yours.";
}

/** What the "Find" field says under it: a problem or a plain answer, always in words. */
export type FindMessage = { tone: "error" | "info"; text: string };

/** True for text that is a product address: it is looked up the moment it is pasted. */
export function isPastedAddress(text: string): boolean {
  return /^https?:\/\//i.test(text.trim());
}

/**
 * What a look-up came to, as the supplier card reads it. A result carries at
 * most one of `error`, `none` and `options`; none of them means it finished.
 */
export type LookUpResult = {
  /** Said under the field when the lookup could not finish. */
  error?: string;
  /** Said once when it finished without a product ("saved as a plain link"). */
  notice?: string;
  /** The page lists several variants: choose one. */
  options?: VariantOption[];
  /** How many store pages the variants come from (one when absent). */
  pages?: number;
  /** Nothing found for what was typed: why. The field keeps the text. */
  none?: NoneReason;
};

/** What the card does with a result: what to show, and whether the field closes. */
export type LookUpUpdate = {
  error: string | null;
  none: string | null;
  notice: string | null;
  /** Undefined leaves the offered variants as they are. */
  options?: VariantOption[] | null;
  /** How many store pages the offered variants come from. */
  pages?: number;
  /** True when a product was applied: the field is emptied and closed. */
  finished: boolean;
};

export function settleLookUp(result: LookUpResult): LookUpUpdate {
  if (result.error) {
    return { error: result.error, none: null, notice: null, finished: false };
  }
  if (result.none) {
    return {
      error: null,
      none: noneMessage(result.none),
      notice: null,
      finished: false,
    };
  }
  if (result.options) {
    return {
      error: null,
      none: null,
      notice: null,
      options: result.options,
      pages: result.pages ?? 1,
      finished: false,
    };
  }
  return {
    error: null,
    none: null,
    notice: result.notice ?? null,
    options: null,
    finished: true,
  };
}

/**
 * The look-up handler's answer, as far as the screen reads it. Structural, so
 * this file never imports the server; the add flow's `LookUpOutcome` fits it.
 */
export type LookUpData<Snapshot> =
  | { status: "applied"; snapshot: Snapshot }
  | {
      status: "link-only";
      snapshot: Snapshot;
      reason: "no-data" | "other-site";
    }
  | { status: "choose"; options: VariantOption[]; pages: number }
  | { status: "none"; reason: NoneReason; snapshot: Snapshot };

/**
 * Turns the handler's answer into what the card shows, handing the new draft
 * to `apply` when the draft changed. "none" changes nothing.
 */
export function lookUpResultFrom<Snapshot>(
  data: LookUpData<Snapshot>,
  apply: (snapshot: Snapshot) => void,
  storeName = "the Bambu store",
): LookUpResult {
  switch (data.status) {
    case "choose":
      return { options: data.options, pages: data.pages };
    case "none":
      return { none: data.reason };
    case "applied":
      apply(data.snapshot);
      return {};
    case "link-only":
      apply(data.snapshot);
      return {
        notice:
          data.reason === "other-site"
            ? `Not ${storeName}: kept as a plain reorder link.`
            : "No product details on that page. The link is kept as it is.",
      };
  }
}
