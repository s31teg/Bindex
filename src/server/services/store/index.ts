import "server-only";

export { bambuAdapter, getStoreAdapter, type StoreAdapter } from "./adapter";
export type { StoreDeps } from "./client";
export { DEFAULT_STORE_HOST, storeHostSchema } from "./config";
export {
  findStoreProduct,
  looksLikeAddress,
  readTypedText,
  type TypedHints,
  type TypedQuery,
} from "./find";
export { getStoreHost } from "./host";
export {
  lookUpProductUrl,
  type ProductChoice,
  type ProductMatch,
  type SupplierProposal,
  type VariantHints,
  wantedVariant,
} from "./lookup";
export {
  chooseVariant,
  type ParseOptions,
  type ProductPage,
  type ProductVariant,
  parseProductPage,
  type WantedVariant,
} from "./product-page";
export {
  findStoreCandidates,
  refreshStoreProducts,
  resolveProduct,
  type StoreCandidate,
} from "./products";
export {
  hostAllowed,
  SafeFetchError,
  type SafeFetchOptions,
  type SafeFetchResult,
  safeFetch,
} from "./safe-fetch";
