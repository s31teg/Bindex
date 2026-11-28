import "server-only";
import { DEFAULT_STORE_HOST } from "./config";

/**
 * What differs from one supplier to the next. The rest of the store code (page
 * parsing, product index, extraction) works through this shape, so adding a
 * supplier means writing another adapter and listing it in `STORE_ADAPTERS`.
 */
export type StoreAdapter = {
  id: string;
  /** Written to `supplier_links.supplier`. */
  supplierName: string;
  defaultHost: string;
  /** Allow-list patterns for a configured host: exact names or "*.suffix". */
  allowHosts(host: string): string[];
  /** The sitemap (or sitemap index) that lists the product pages. */
  sitemapUrl(host: string): string;
  /** True for a sitemap file inside an index that lists products. */
  isProductSitemap(url: URL): boolean;
  /** The product handle in a product page URL, or null for any other URL. */
  handleFromUrl(url: URL): string | null;
  /** A product page URL for a handle. */
  productUrl(host: string, handle: string): string;
  /**
   * True for a variant that is a bundle of the whole page, not a product to
   * link or buy on its own. Takes the variant's name as the page gives it.
   */
  isBundleVariant(name: string): boolean;
};

const HANDLE = /^[a-z0-9][a-z0-9-]{0,199}$/;
const BAMBU_REGIONAL = /^[a-z0-9-]+\.store\.bambulab\.com$/;

/**
 * Bambu Lab's store. A product page is `/products/<handle>` on a regional host
 * (uk., us., eu. ...), optionally behind a locale prefix such as `/en/`.
 */
export const bambuAdapter: StoreAdapter = {
  id: "bambu",
  supplierName: "Bambu Lab",
  defaultHost: DEFAULT_STORE_HOST,
  allowHosts(host) {
    // A regional host stands for the whole store, so its siblings are allowed
    // too: the bare host redirects to whichever region the visitor is in.
    const base = BAMBU_REGIONAL.test(host) ? "store.bambulab.com" : host;
    return [...new Set([host, base, `*.${base}`])];
  },
  sitemapUrl: (host) => `https://${host}/sitemap.xml`,
  isProductSitemap: (url) => /sitemap_products_\d+\.xml$/.test(url.pathname),
  handleFromUrl(url) {
    const match = /^(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/products\/([^/]+)\/?$/i.exec(
      url.pathname,
    );
    const handle = match?.[1]?.toLowerCase();
    return handle && HANDLE.test(handle) ? handle : null;
  },
  productUrl: (host, handle) => `https://${host}/products/${handle}`,
  // Bambu Lab's pages end the variant list with "Add All To Cart - <code>",
  // one variant that puts every size in the basket.
  isBundleVariant: (name) => /\badd all to cart\b/i.test(name),
};

export const STORE_ADAPTERS: readonly StoreAdapter[] = [bambuAdapter];

/** The adapter in use. Today there is one; this is where a setting would choose. */
export function getStoreAdapter(): StoreAdapter {
  return bambuAdapter;
}
