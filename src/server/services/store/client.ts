import "server-only";
import type { Database } from "@/server/db/types";
import { NotFoundError, UnavailableError } from "@/server/errors";
import { getStoreAdapter, type StoreAdapter } from "./adapter";
import { getStoreHost } from "./host";
import { type ProductPage, parseProductPage } from "./product-page";
import {
  type FetchLike,
  hostAllowed,
  type LookupLike,
  safeFetch,
} from "./safe-fetch";

/** Injection points shared by everything that talks to the store; tests use them, production leaves them out. */
export type StoreDeps = {
  fetch?: FetchLike;
  lookup?: LookupLike;
  now?: () => Date;
};

export const PAGE_MAX_BYTES = 4 * 1024 * 1024;
export const PAGE_TIMEOUT_MS = 10_000;
export const SITEMAP_MAX_BYTES = 5 * 1024 * 1024;
export const SITEMAP_TIMEOUT_MS = 15_000;

export type StoreContext = {
  adapter: StoreAdapter;
  host: string;
  allowHosts: string[];
  isAllowedHost: (host: string) => boolean;
};

export async function getStoreContext(db: Database): Promise<StoreContext> {
  const adapter = getStoreAdapter();
  const host = await getStoreHost(db);
  const allowHosts = adapter.allowHosts(host);
  return {
    adapter,
    host,
    allowHosts,
    isAllowedHost: (candidate) => hostAllowed(candidate, allowHosts),
  };
}

/**
 * Fetches and parses one product page on the store. A 404 is a NotFoundError;
 * any other non-success status, or a transport failure, is Unavailable.
 */
export async function fetchProductPage(
  context: StoreContext,
  url: string,
  deps: StoreDeps = {},
): Promise<ProductPage> {
  const response = await safeFetch(url, {
    allowHosts: context.allowHosts,
    maxBytes: PAGE_MAX_BYTES,
    timeoutMs: PAGE_TIMEOUT_MS,
    accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
    fetch: deps.fetch,
    lookup: deps.lookup,
  });
  if (response.status === 404 || response.status === 410) {
    throw new NotFoundError("The store has no page at that address.");
  }
  if (response.status < 200 || response.status >= 300) {
    throw new UnavailableError(
      `The store answered with status ${response.status}.`,
    );
  }
  return parseProductPage(response.body, response.url, {
    isAllowedHost: context.isAllowedHost,
    isBundle: context.adapter.isBundleVariant,
  });
}
