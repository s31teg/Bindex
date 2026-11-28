import "server-only";
import { and, eq, like, or, type SQL, sql } from "drizzle-orm";
import {
  canonicalProductCode,
  canonicalProductCodes,
} from "@/lib/product-code";
import { cleanStoreUrl } from "@/lib/url-clean";
import { storeProducts } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { NotFoundError, UnavailableError } from "@/server/errors";
import type { StoreAdapter } from "./adapter";
import {
  fetchProductPage,
  getStoreContext,
  SITEMAP_MAX_BYTES,
  SITEMAP_TIMEOUT_MS,
  type StoreContext,
  type StoreDeps,
} from "./client";
import { canonicalCodeIn } from "./code-sql";
import {
  type ProductChoice,
  type ProductMatch,
  toChoice,
  toProposal,
  type VariantHints,
  wantedVariant,
} from "./lookup";
import {
  chooseVariant,
  type ProductPage,
  type ProductVariant,
  variantsNamingSpec,
} from "./product-page";
import { safeFetch } from "./safe-fetch";

/**
 * The product index: the handles of every product on the store, taken from its
 * sitemap, so a product name read from packaging can be matched to a page
 * without a search (the store's search is client-rendered and disallowed in
 * its robots.txt).
 */

export const INDEX_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** After a failed refresh, do not try again for this long unless forced. */
export const REFRESH_RETRY_MS = 5 * 60 * 1000;
export const MAX_CANDIDATES = 3;
/**
 * Pages one lookup may fetch when a printed code is known and none of the first
 * `MAX_CANDIDATES` carries it: the code decides, so look further down the list.
 */
export const MAX_PAGES_WITH_CODE = 6;
const MAX_URLS = 200_000;
const MAX_PRODUCT_SITEMAPS = 10;
/** Lowest trigram similarity worth showing as a candidate. */
const MIN_SCORE = 0.2;

// --- Sitemap parsing -------------------------------------------------------------------

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

const MAX_LOC_CHARS = 2000;
const CDATA_OPEN = "<![CDATA[";

/** True when `text` has `tag` (given in lower case) at `at`, ignoring case. */
function tagAt(text: string, at: number, tag: string): boolean {
  return text.substr(at, tag.length).toLowerCase() === tag;
}

const WHITESPACE = /\s/;

function skipSpace(text: string, from: number): number {
  let i = from;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    // Printable ASCII is never whitespace; test the rest properly.
    if (code > 32 && code < 127) break;
    if (!WHITESPACE.test(text[i] ?? "")) break;
    i += 1;
  }
  return i;
}

/**
 * Every `<loc>` in a sitemap or sitemap index, and which of the two it is.
 *
 * A single linear scan, not a regular expression: a pattern with a leading
 * `\s*`, a lazy body and a trailing `\s*` competes for the same whitespace and
 * backtracks cubically on a `<loc>` followed by a long run of spaces, which a
 * 5 MB sitemap can hold, and parsing runs on the one app process. Here every
 * character is visited a bounded number of times: the scan never goes back,
 * and a `<loc>` that is not closed properly is skipped past the text that was
 * read for it.
 */
export function parseSitemap(xml: string): {
  kind: "index" | "urlset";
  locs: string[];
} {
  const kind = /<sitemapindex[\s>]/i.test(xml.slice(0, 2000))
    ? "index"
    : "urlset";
  const locs: string[] = [];
  let pos = 0;
  while (pos < xml.length && locs.length < MAX_URLS) {
    const open = xml.indexOf("<", pos);
    if (open === -1) break;
    if (!tagAt(xml, open, "<loc>")) {
      pos = open + 1;
      continue;
    }
    const start = skipSpace(xml, open + 5);
    let value: string | null = null;
    let after = start;
    if (tagAt(xml, start, CDATA_OPEN.toLowerCase())) {
      const from = start + CDATA_OPEN.length;
      const close = xml.slice(from, from + MAX_LOC_CHARS + 3).indexOf("]]>");
      if (close !== -1) {
        value = xml.slice(from, from + close);
        after = from + close + 3;
      }
    } else {
      const stop = xml.indexOf("<", start);
      if (stop === -1) {
        pos = xml.length;
        break;
      }
      const text = xml.slice(start, stop);
      if (text.trimEnd().length <= MAX_LOC_CHARS) value = decodeXml(text);
      after = stop;
    }
    if (value !== null) {
      const end = skipSpace(xml, after);
      if (tagAt(xml, end, "</loc>")) {
        const trimmed = value.trim();
        if (trimmed) locs.push(trimmed);
        pos = end + 6;
        continue;
      }
    }
    pos = Math.max(start, open + 1);
  }
  return { kind, locs };
}

export type ProductEntry = { handle: string; url: string; host: string };

/**
 * The product pages among a sitemap's addresses, one per handle (the first
 * wins), restricted to hosts the caller accepts. Anything that is not a clean
 * https product URL is ignored.
 */
export function productEntries(
  locs: readonly string[],
  adapter: StoreAdapter,
  isAllowedHost: (host: string) => boolean,
): ProductEntry[] {
  const seen = new Map<string, ProductEntry>();
  for (const loc of locs) {
    let url: URL;
    try {
      url = new URL(cleanStoreUrl(loc));
    } catch {
      continue;
    }
    if (url.protocol !== "https:" || url.port !== "") continue;
    if (!isAllowedHost(url.hostname)) continue;
    const handle = adapter.handleFromUrl(url);
    if (!handle || seen.has(handle)) continue;
    seen.set(handle, {
      handle,
      url: `${url.origin}${url.pathname}`,
      host: url.hostname,
    });
  }
  return [...seen.values()];
}

// --- Refreshing the index ----------------------------------------------------------------

function hostCondition(allowHosts: readonly string[]) {
  const parts = allowHosts.map((pattern) =>
    pattern.startsWith("*.")
      ? like(storeProducts.host, `%${pattern.slice(1)}`)
      : eq(storeProducts.host, pattern),
  );
  return or(...parts);
}

let inflight: Promise<RefreshResult> | null = null;
let lastFailureAt = 0;

/** Test helper: forget the in-memory refresh state (the failure back-off). */
export function resetStoreIndexState(): void {
  inflight = null;
  lastFailureAt = 0;
}

export type RefreshResult = {
  refreshed: boolean;
  /** Rows in the index for the configured store afterwards. */
  count: number;
  skipped?: "fresh" | "recent_failure";
};

async function indexState(
  db: Database,
  context: StoreContext,
): Promise<{ count: number; newest: Date | null }> {
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      newest: sql<Date | string | null>`max(${storeProducts.fetchedAt})`,
    })
    .from(storeProducts)
    .where(hostCondition(context.allowHosts));
  return {
    count: Number(row?.count ?? 0),
    newest: row?.newest ? new Date(row.newest) : null,
  };
}

async function fetchEntries(
  context: StoreContext,
  deps: StoreDeps,
): Promise<ProductEntry[]> {
  const get = (url: string) =>
    safeFetch(url, {
      allowHosts: context.allowHosts,
      maxBytes: SITEMAP_MAX_BYTES,
      timeoutMs: SITEMAP_TIMEOUT_MS,
      accept: "application/xml,text/xml;q=0.9,*/*;q=0.5",
      fetch: deps.fetch,
      lookup: deps.lookup,
    });
  const root = await get(context.adapter.sitemapUrl(context.host));
  if (root.status !== 200) {
    throw new UnavailableError(
      `The store's sitemap answered with status ${root.status}.`,
    );
  }
  const parsed = parseSitemap(root.body);
  let locs = parsed.locs;
  if (parsed.kind === "index") {
    const files = parsed.locs
      .filter((loc) => {
        try {
          return context.adapter.isProductSitemap(new URL(loc));
        } catch {
          return false;
        }
      })
      .slice(0, MAX_PRODUCT_SITEMAPS);
    locs = [];
    for (const file of files) {
      const response = await get(file);
      if (response.status !== 200) continue;
      locs.push(...parseSitemap(response.body).locs);
    }
  }
  return productEntries(locs, context.adapter, context.isAllowedHost);
}

async function refresh(
  db: Database,
  force: boolean,
  deps: StoreDeps,
): Promise<RefreshResult> {
  const context = await getStoreContext(db);
  const now = (deps.now ?? (() => new Date()))();
  const before = await indexState(db, context);
  if (!force) {
    if (
      before.newest &&
      now.getTime() - before.newest.getTime() < INDEX_MAX_AGE_MS
    ) {
      return { refreshed: false, count: before.count, skipped: "fresh" };
    }
    if (now.getTime() - lastFailureAt < REFRESH_RETRY_MS) {
      return {
        refreshed: false,
        count: before.count,
        skipped: "recent_failure",
      };
    }
  }

  let entries: ProductEntry[];
  try {
    entries = await fetchEntries(context, deps);
  } catch (error) {
    lastFailureAt = now.getTime();
    throw error;
  }
  if (entries.length === 0) {
    lastFailureAt = now.getTime();
    throw new UnavailableError("The store's sitemap listed no products.");
  }
  lastFailureAt = 0;
  for (let i = 0; i < entries.length; i += 500) {
    const chunk = entries.slice(i, i + 500);
    await db
      .insert(storeProducts)
      .values(chunk.map((entry) => ({ ...entry, fetchedAt: now })))
      .onConflictDoUpdate({
        target: storeProducts.handle,
        set: {
          url: sql`excluded.url`,
          host: sql`excluded.host`,
          fetchedAt: sql`excluded.fetched_at`,
        },
      });
  }
  return { refreshed: true, count: (await indexState(db, context)).count };
}

/**
 * Fetches the store's product sitemap and upserts a `store_products` row per
 * product (handle, url, host, fetched_at). Runs at most once every 7 days
 * unless `force`; concurrent calls share one fetch; after a failure it waits
 * five minutes before trying again unless forced. Throws UnavailableError when
 * the sitemap cannot be fetched or lists nothing.
 */
export function refreshStoreProducts(
  db: Database,
  options: { force?: boolean } & StoreDeps = {},
): Promise<RefreshResult> {
  if (inflight) return inflight;
  const { force = false, ...deps } = options;
  const run = refresh(db, force, deps).finally(() => {
    if (inflight === run) inflight = null;
  });
  inflight = run;
  return run;
}

// --- Matching a name to a handle -----------------------------------------------------------

const FOLD: [RegExp, string][] = [
  [/[×✕]/g, "x"],
  [/[°º]/g, ""],
];

/**
 * A product name as a handle would write it: lower case, accents folded,
 * pack sizes in brackets and the product code left out, everything that is not a
 * letter or digit turned into single hyphens.
 */
export function slugify(
  name: string,
  productCode?: string | readonly string[] | null,
): string {
  let text = name.normalize("NFKD").replace(/[̀-ͯ]/g, "");
  for (const [pattern, to] of FOLD) text = text.replace(pattern, to);
  text = text.replace(/\(\s*\d+\s*(?:pcs?|pieces?)\s*\)/gi, " ");
  const codes =
    typeof productCode === "string" ? [productCode] : (productCode ?? []);
  for (const code of codes) {
    if (!code) continue;
    // The code in either printed form: "AB012" and "B-AB012".
    text = text.replace(
      new RegExp(
        `(?<![A-Za-z0-9])(?:[A-Za-z]-)?${code.replace(/[^A-Za-z0-9]/g, "\\$&")}(?![A-Za-z0-9])`,
        "gi",
      ),
      " ",
    );
  }
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * A metric thread as a handle writes it: "m6", and "m2-5" for M2.5 (a handle
 * cannot hold a dot, so the index writes it with a hyphen: "m1-6-socket-head...").
 */
type ThreadKey = string;

/** "M6", "M2.5" in a name, as written: a size word, not part of a longer one ("MR126", "M3Screw"). */
const THREAD_IN_TEXT =
  /(?<![A-Za-z0-9.])[Mm](\d+(?:\.\d+)?)(?=$|[^A-Za-z0-9]|[xX])/g;

/**
 * The metric threads a printed name or spec mentions, as handle keys, in
 * order and once each ("M6x35 SHCS Machine Screw" is m6, "M2.5x6" is m2-5,
 * not m2). Read from the printed text, not its slug: in a slug "m2-5x6" cannot
 * be told from M2 followed by a 5x6 size.
 */
export function threadsIn(
  ...texts: readonly (string | null | undefined)[]
): ThreadKey[] {
  const found: ThreadKey[] = [];
  for (const text of texts) {
    if (!text) continue;
    for (const match of text.matchAll(THREAD_IN_TEXT)) {
      const key = `m${(match[1] ?? "").replace(".", "-")}`;
      if (!found.includes(key)) found.push(key);
    }
  }
  return found;
}

/** A handle that names any of these threads as whole words ("m2-5-..." for M2.5, "m2-m3-..." for both). */
function namesThread(threads: readonly ThreadKey[]): SQL {
  const parts = threads.map((key) =>
    key.includes("-") ? `${key}(-|$)` : `${key}(-[^0-9]|$)`,
  );
  return sql`${storeProducts.handle} ~ ${`(^|-)(${parts.join("|")})`}`;
}

/** A handle that names some thread as a whole word. */
const NAMES_A_THREAD = sql`${storeProducts.handle} ~ '(^|-)m[0-9]+(-|$)'`;

/** The slug without words that carry a digit (sizes such as "m3x5x4"), which handles rarely contain. */
function slugWithoutSizes(slug: string): string {
  return slug
    .split("-")
    .filter((word) => !/\d/.test(word))
    .join("-");
}

export type StoreCandidate = {
  handle: string;
  url: string;
  host: string;
  /** Trigram similarity to the product name, 0 to 1; 1 when the product code was seen on this page before. */
  score: number;
};

/** How much a handle that names the part's thread as a whole word gains. */
const THREAD_BONUS = 0.03;
/** The score of a handle that names the part's thread when the name has no words to rank by. */
const THREAD_ONLY_SCORE = 0.5;

/**
 * The score of a handle against a slugified name, 0 to about 1: the mean of
 * whole-string trigram similarity and strict word similarity (how well the
 * handle fits as a run of whole words inside the name, so the short handle
 * "hex-nut" scores high against "m3-carbon-steel-hex-nut"), the better of the
 * name with and without its size words, plus a small bonus for the thread.
 * `similarity` alone ranks a short handle below longer, unrelated ones.
 *
 * A name that is only sizes, a pack and a code ("M3x4x10 (10PCS) - AA209") has
 * no words to compare: then the handles that name the thread score alike and
 * all others score nothing, so the thread alone decides.
 */
function handleScore(
  full: string,
  bare: string,
  threads: readonly ThreadKey[],
): SQL {
  const names = threads.length > 0 ? namesThread(threads) : null;
  if (bare === "") {
    return names
      ? sql`case when ${names} then ${THREAD_ONLY_SCORE}::float8 else 0::float8 end`
      : sql`0::float8`;
  }
  const mean = (name: string) =>
    sql`(similarity(${storeProducts.handle}, ${name}) + strict_word_similarity(${storeProducts.handle}, ${name})) / 2`;
  const bonus = names
    ? sql`case when ${names} then ${THREAD_BONUS}::float8 else 0::float8 end`
    : sql`0::float8`;
  return sql`greatest(${mean(full)}, ${mean(bare)}) + ${bonus}`;
}

/**
 * Up to `limit` products (three by default) from the index, best first,
 * ranked by `handleScore` against the slugified product name. A handle whose
 * page was previously confirmed to carry one of the codes ranks first. When
 * the name (or else the spec) names a thread, a handle that names another
 * thread as a whole word and not this one ranks below every handle that names
 * this thread or none: M6 is not found on the M2, M3 and M5 pages.
 * `onlyNamingThread` keeps only the handles that name the thread.
 */
export async function findStoreCandidates(
  db: Database,
  input: {
    productName?: string | null;
    productCode?: string | null;
    /** More printed codes; a page confirmed to carry any of them ranks first. */
    productCodes?: readonly (string | null | undefined)[];
    /** The part's size: its thread is used when the name names none. */
    spec?: string | null;
    onlyNamingThread?: boolean;
    limit?: number;
  },
): Promise<StoreCandidate[]> {
  const context = await getStoreContext(db);
  const codes = canonicalProductCodes([
    ...(input.productCodes ?? []),
    input.productCode,
  ]);
  const full = slugify(input.productName ?? "", codes);
  const bare = slugWithoutSizes(full);
  if (full === "" && codes.length === 0) return [];

  const named = threadsIn(input.productName);
  const threads = named.length > 0 ? named : threadsIn(input.spec);
  if (input.onlyNamingThread && threads.length === 0) return [];
  const known = canonicalCodeIn(storeProducts.productCode, codes);
  const score = sql`case when ${known} then 1.0::float8 else ${handleScore(full, bare, threads)} end`;
  const names = threads.length > 0 ? namesThread(threads) : null;
  // Only when the part names a thread. PostgreSQL 15 and later refuse a bare
  // constant such as `false` in ORDER BY, so the term is left out, not faked.
  const otherThread = names
    ? [sql`(${NAMES_A_THREAD} and not ${names}) asc`]
    : [];
  const rows = await db
    .select({
      handle: storeProducts.handle,
      url: storeProducts.url,
      host: storeProducts.host,
      score: sql<number>`${score}`,
    })
    .from(storeProducts)
    .where(
      and(
        hostCondition(context.allowHosts),
        sql`${score} >= ${MIN_SCORE}`,
        input.onlyNamingThread && names ? sql`${names}` : undefined,
      ),
    )
    .orderBy(
      sql`coalesce(${known}, false) desc`,
      ...otherThread,
      sql`${score} desc`,
      sql`length(${storeProducts.handle})`,
      storeProducts.handle,
    )
    .limit(input.limit ?? MAX_CANDIDATES);
  return rows.map((row) => ({ ...row, score: Number(row.score) }));
}

/** Pages with a variant of the wanted size first, the others after, each group in rank order. */
function pagesNamingSpecFirst(
  choices: readonly ProductChoice[],
  spec: string | null | undefined,
): ProductChoice[] {
  const has = (choice: ProductChoice) =>
    variantsNamingSpec(choice.variants, spec).length > 0;
  return [...choices.filter(has), ...choices.filter((c) => !has(c))];
}

export type ProductQuery = VariantHints & {
  productName?: string | null;
};

/**
 * Finds the store page for a printed product name and code: refreshes the
 * index when it is empty or older than a week (a failure is tolerated and
 * leaves whatever index there is), takes the top candidates, and fetches at
 * most three pages: up to six when a printed code is known and none of the
 * first three carries it, stopping at the first page that does.
 *
 * Any of the printed codes (`productCode`, `productCodes`, in either printed
 * form) selects the variant that carries it, and the first page that has one
 * wins. With no code, the part's size (`spec`, else a size in the name) and
 * pack size select a variant by its title, but only when exactly one of the
 * pages fetched has one such variant: two pages that both fit are left for the
 * owner. A page with a single variant is not taken just because the name was
 * close. Otherwise the candidates' variants come back for the owner to choose.
 * Never throws for network trouble: that is `{status: "none"}`.
 */
export async function resolveProduct(
  db: Database,
  input: ProductQuery,
  deps: StoreDeps = {},
): Promise<ProductMatch> {
  // Remember whether the refresh failed (it throws, or is skipped because it
  // failed a moment ago), so an empty index can be told apart: "never fetched"
  // is not the same as "the store cannot be reached".
  let refreshFailed = false;
  try {
    const refreshed = await refreshStoreProducts(db, deps);
    if (refreshed.skipped === "recent_failure") refreshFailed = true;
  } catch {
    // Offline or the store changed: carry on with the index we have.
    refreshFailed = true;
  }
  const context = await getStoreContext(db);
  const codes = canonicalProductCodes([
    ...(input.productCodes ?? []),
    input.productCode,
  ]);
  const search = {
    productName: input.productName,
    productCodes: codes,
    spec: input.spec,
  };
  let candidates = await findStoreCandidates(db, {
    ...search,
    limit: codes.length > 0 ? MAX_PAGES_WITH_CODE : MAX_CANDIDATES,
  });
  if (codes.length > 0 && candidates.length > MAX_CANDIDATES) {
    // The code decides, so once the best three are tried, the pages that name
    // the part's thread come before the rest of the list.
    const sameThread = await findStoreCandidates(db, {
      ...search,
      onlyNamingThread: true,
      limit: MAX_PAGES_WITH_CODE,
    });
    const first = candidates.slice(0, MAX_CANDIDATES);
    const taken = new Set(first.map((c) => c.handle));
    const later = [...sameThread, ...candidates.slice(MAX_CANDIDATES)].filter(
      (c) => !taken.has(c.handle) && taken.add(c.handle),
    );
    candidates = [...first, ...later].slice(0, MAX_PAGES_WITH_CODE);
  }
  if (candidates.length === 0) {
    const state = await indexState(db, context);
    if (state.count === 0) {
      return {
        status: "none",
        reason: refreshFailed ? "store_unreachable" : "index_empty",
      };
    }
    return { status: "none", reason: "no_candidates" };
  }

  const wanted = {
    ...wantedVariant({ ...input, productCode: null, productCodes: codes }),
    allowOnlyVariant: false,
  };
  const confirm = async (handle: string, variant: ProductVariant) => {
    const code = variant.productCode ?? codes[0] ?? null;
    if (code === null) return;
    await db
      .update(storeProducts)
      .set({ productCode: canonicalProductCode(code) })
      .where(eq(storeProducts.handle, handle));
  };

  const choices: ProductChoice[] = [];
  const bySize: {
    handle: string;
    page: ProductPage;
    variant: ProductVariant;
  }[] = [];
  let fetched = 0;
  for (const [rank, candidate] of candidates.entries()) {
    // Pages past the first three are only tried for a code; they are never offered as choices.
    const offered = rank < MAX_CANDIDATES;
    let page: ProductPage;
    try {
      page = await fetchProductPage(context, candidate.url, deps);
    } catch (error) {
      if (
        !(error instanceof NotFoundError) &&
        !(error instanceof UnavailableError)
      ) {
        throw error;
      }
      if (offered) {
        choices.push({
          url: candidate.url,
          handle: candidate.handle,
          productName: null,
          imageUrl: null,
          variants: [],
        });
      }
      continue;
    }
    fetched += 1;
    await db
      .update(storeProducts)
      .set({ title: page.productName })
      .where(eq(storeProducts.handle, candidate.handle));
    const variant = chooseVariant(page.variants, wanted);
    if (variant && codes.length > 0) {
      await confirm(candidate.handle, variant);
      return {
        status: "matched",
        proposal: toProposal(context.adapter.supplierName, page, variant),
      };
    }
    if (variant) bySize.push({ handle: candidate.handle, page, variant });
    if (offered) choices.push(toChoice(page, candidate.handle, wanted.spec));
  }
  if (fetched === 0) return { status: "none", reason: "store_unreachable" };
  const [only] = bySize;
  if (bySize.length === 1 && only) {
    await confirm(only.handle, only.variant);
    return {
      status: "matched",
      proposal: toProposal(
        context.adapter.supplierName,
        only.page,
        only.variant,
      ),
    };
  }
  return {
    status: "choose",
    choices: pagesNamingSpecFirst(choices, wanted.spec),
  };
}
