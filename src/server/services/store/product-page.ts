import "server-only";
import {
  canonicalProductCode,
  canonicalProductCodes,
  designationKey,
  extractDesignations,
  extractPackQty,
  extractProductCode,
  extractSpec,
  extractSpecs,
} from "@/lib/product-code";
import { looseSpecKey, normaliseSpec } from "@/lib/spec";
import { tryCleanStoreUrl, variantIdFromUrl } from "@/lib/url-clean";

/**
 * Reads a product page's structured data (JSON-LD, which shops publish for
 * search engines) into a plain shape. The page is untrusted input: parsing
 * never throws, every string is stripped of markup and control characters and
 * capped, URLs must be http(s) (and, when the caller says which hosts are the
 * store's, on those hosts), and the amount of work is bounded.
 */

export type ProductVariant = {
  /** The variant's own name, e.g. "... M3x5x4 ... (20PCS) - AB012". */
  name: string;
  /** The shop's variant id, the `?id=` value that selects it on the page. */
  variantId: string | null;
  /** Page address with the variant selected. */
  url: string;
  productCode: string | null;
  packQty: number | null;
  priceMinor: number | null;
  currency: string | null;
  /** null when the page does not say. */
  available: boolean | null;
  /** The image the page's data names for this variant, or null. */
  imageUrl: string | null;
};

export type ProductPage = {
  productName: string | null;
  /** The page without query or fragment: `<link rel="canonical">` when usable, else the address fetched. */
  canonicalUrl: string;
  imageUrl: string | null;
  variants: ProductVariant[];
};

export type ParseOptions = {
  /** When given, URLs found on the page must be on a host it accepts. */
  isAllowedHost?: (host: string) => boolean;
  /**
   * True for a variant that is not a product of its own (a bundle of the whole
   * page). Which wording means that is the supplier's, so it comes from the
   * adapter; the parser leaves such a variant out.
   */
  isBundle?: (variantName: string) => boolean;
};

const MAX_JSON_LD_BLOCKS = 20;
const MAX_JSON_LD_BYTES = 1_000_000;
const MAX_VARIANTS = 100;
const MAX_DEPTH = 6;
const MAX_NAME = 300;
const MAX_URL = 2000;

// --- Text and URL hygiene --------------------------------------------------------

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(text: string): string {
  return text.replace(
    /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,6}));/gi,
    (whole, dec: string, hex: string, name: string) => {
      if (name) return ENTITIES[name.toLowerCase()] ?? whole;
      const code = dec ? Number.parseInt(dec, 10) : Number.parseInt(hex, 16);
      if (!Number.isFinite(code) || code > 0x10ffff) return "";
      try {
        return String.fromCodePoint(code);
      } catch {
        return "";
      }
    },
  );
}

/** Plain text: entities decoded, tags and control or direction characters removed, whitespace collapsed. */
export function cleanText(value: unknown, max = MAX_NAME): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = decodeEntities(String(value).slice(0, max * 4))
    .replace(/<[^>]*>?/g, " ")
    // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters is the point
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
  return text === "" ? null : text;
}

function resolveUrl(
  value: unknown,
  base: string,
  options: ParseOptions,
  httpsOnly = false,
): string | null {
  if (typeof value !== "string" || value.length > MAX_URL) return null;
  let absolute: URL;
  try {
    absolute = new URL(value.trim(), base);
  } catch {
    return null;
  }
  if (
    absolute.protocol !== "https:" &&
    (httpsOnly || absolute.protocol !== "http:")
  ) {
    return null;
  }
  if (options.isAllowedHost && !options.isAllowedHost(absolute.hostname)) {
    return null;
  }
  return tryCleanStoreUrl(absolute.toString());
}

// --- HTML scanning ----------------------------------------------------------------

/**
 * `text` with A to Z lower-cased and every other character left alone, so the
 * result is exactly as long as the input and a position found in one is the
 * same position in the other. `toLowerCase()` is not safe for that: "İ"
 * (U+0130) becomes two characters and shifts everything after it.
 */
function lowerAscii(text: string): string {
  return text.replace(/[A-Z]+/g, (run) => run.toLowerCase());
}

/**
 * The text of every `<script type="application/ld+json">`. A linear scan with
 * indexOf, not a regular expression, so markup with many unclosed tags cannot
 * make it slow.
 */
function jsonLdBlocks(html: string): string[] {
  const lower = lowerAscii(html);
  const blocks: string[] = [];
  let from = 0;
  while (blocks.length < MAX_JSON_LD_BLOCKS) {
    const open = lower.indexOf("<script", from);
    if (open === -1) break;
    const tagEnd = lower.indexOf(">", open);
    if (tagEnd === -1) break;
    const close = lower.indexOf("</script", tagEnd);
    if (close === -1) break;
    const attributes = lower.slice(open + 7, tagEnd);
    if (/\btype\s*=\s*["']?application\/ld\+json/.test(attributes)) {
      const text = html.slice(tagEnd + 1, close);
      if (text.length <= MAX_JSON_LD_BYTES) blocks.push(text);
    }
    from = close + 8;
  }
  return blocks;
}

function parseAttributes(tag: string): Record<string, string> {
  const attributes: Record<string, string> = Object.create(null);
  for (const match of tag.matchAll(
    /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g,
  )) {
    const name = match[1]?.toLowerCase();
    if (name && !(name in attributes)) {
      attributes[name] = match[2] ?? match[3] ?? match[4] ?? "";
    }
  }
  return attributes;
}

function headTags(html: string): {
  canonical: string | null;
  ogImage: string | null;
  title: string | null;
} {
  let canonical: string | null = null;
  let ogImage: string | null = null;
  let ogTitle: string | null = null;
  for (const match of html.matchAll(/<(link|meta)\b[^<>]{0,1500}>/gi)) {
    const attributes = parseAttributes(match[0]);
    if (match[1]?.toLowerCase() === "link") {
      if (
        canonical === null &&
        /\bcanonical\b/i.test(attributes.rel ?? "") &&
        attributes.href
      ) {
        canonical = decodeEntities(attributes.href);
      }
    } else {
      const key = (attributes.property ?? attributes.name ?? "").toLowerCase();
      if (key === "og:image" && ogImage === null && attributes.content) {
        ogImage = decodeEntities(attributes.content);
      } else if (key === "og:title" && ogTitle === null) {
        ogTitle = attributes.content ?? null;
      }
    }
  }
  let title = ogTitle;
  if (title === null) {
    const lower = lowerAscii(html);
    const open = lower.indexOf("<title");
    const start = open === -1 ? -1 : lower.indexOf(">", open);
    const end = start === -1 ? -1 : lower.indexOf("</title", start);
    if (start !== -1 && end !== -1 && end - start < 1000) {
      title = html.slice(start + 1, end);
    }
  }
  return { canonical, ogImage, title };
}

// --- JSON-LD --------------------------------------------------------------------------

type Json = unknown;
type JsonObject = Record<string, Json>;

function isObject(value: Json): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(object: JsonObject, key: string): Json {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

function parseJson(text: string): Json | undefined {
  const trimmed = text
    .trim()
    .replace(/^<!--/, "")
    .replace(/-->$/, "")
    .replace(/^\/\*<!\[CDATA\[\*\//, "")
    .replace(/\/\*\]\]>\*\/$/, "")
    .trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    try {
      // Raw line breaks inside strings are a common mistake in hand-built templates.
      // biome-ignore lint/suspicious/noControlCharactersInRegex: see above
      return JSON.parse(trimmed.replace(/[\u0000-\u001f]/g, " "));
    } catch {
      return undefined;
    }
  }
}

function typesOf(node: JsonObject): string[] {
  const raw = field(node, "@type");
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .filter((t): t is string => typeof t === "string")
    .map((t) => t.replace(/^https?:\/\/schema\.org\//, ""));
}

function collectProducts(
  value: Json,
  out: { groups: JsonObject[]; products: JsonObject[] },
  depth = 0,
): void {
  if (depth > MAX_DEPTH) return;
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 200))
      collectProducts(item, out, depth + 1);
    return;
  }
  if (!isObject(value)) return;
  const types = typesOf(value);
  if (types.includes("ProductGroup")) out.groups.push(value);
  else if (types.includes("Product")) out.products.push(value);
  const graph = field(value, "@graph");
  if (graph !== undefined) collectProducts(graph, out, depth + 1);
}

function first<T>(value: T | T[] | undefined): T | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * The offer to read a price from: an Offer, or the first Offer inside an
 * AggregateOffer (which then inherits the aggregate's currency).
 */
function pickOffer(node: JsonObject, depth = 0): JsonObject | undefined {
  const raw = field(node, "offers");
  const list = Array.isArray(raw) ? raw.slice(0, 20) : [raw];
  for (const offer of list) {
    if (!isObject(offer)) continue;
    if (depth < 2 && field(offer, "offers") !== undefined) {
      const inner = pickOffer(offer, depth + 1);
      if (inner) {
        const currency = field(offer, "priceCurrency");
        return field(inner, "priceCurrency") === undefined &&
          currency !== undefined
          ? { ...inner, priceCurrency: currency }
          : inner;
      }
    }
    return offer;
  }
  return undefined;
}

const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "CLP", "ISK", "UGX", "PYG"]);

function priceToMinor(price: Json, currency: string | null): number | null {
  const text = typeof price === "number" ? String(price) : price;
  if (
    typeof text !== "string" ||
    !/^\d{1,9}(?:\.\d{1,4})?$/.test(text.trim())
  ) {
    return null;
  }
  const factor = currency && ZERO_DECIMAL.has(currency) ? 1 : 100;
  const minor = Math.round(Number.parseFloat(text) * factor);
  return minor >= 0 && minor <= 2_000_000_000 ? minor : null;
}

function availabilityOf(offer: JsonObject | undefined): boolean | null {
  const raw = offer ? field(offer, "availability") : undefined;
  if (typeof raw !== "string") return null;
  const key = raw.replace(/^https?:\/\/schema\.org\//, "").toLowerCase();
  if (
    [
      "instock",
      "limitedavailability",
      "onlineonly",
      "instoreonly",
      "preorder",
      "presale",
      "backorder",
    ].includes(key)
  ) {
    return true;
  }
  if (["outofstock", "soldout", "discontinued"].includes(key)) return false;
  return null;
}

function imageOf(node: JsonObject): Json {
  const raw = first(field(node, "image") as Json | Json[] | undefined);
  if (isObject(raw)) return field(raw, "url") ?? field(raw, "contentUrl");
  return raw;
}

function identifierOf(node: JsonObject, key: string): string | null {
  const raw = field(node, key);
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const text = String(raw).trim();
  return text.length > 0 && text.length <= 64 ? text : null;
}

/**
 * Shops that build a variant's name as "<product name> - <variant title>" often
 * have a variant title that already begins with the product name, so the whole
 * reads twice. In that case the variant title alone is the name, provided it
 * says what the part is (or itself holds the product name); a title that is
 * only a designation, a pack size and a code keeps the product name in front.
 */
function withoutProductName(
  variantName: string,
  productName: string | null,
): string {
  if (!productName) return variantName;
  const lead = lowerAscii(`${productName} `);
  const lower = lowerAscii(variantName);
  if (!lower.startsWith(lead)) return variantName;
  const rest = variantName
    .slice(lead.length)
    .replace(/^[-\u2013\u2014]\s+/, "");
  if (rest === variantName.slice(lead.length)) return variantName;
  return lowerAscii(rest).includes(lowerAscii(productName)) ||
    isFullPrintedName(rest)
    ? rest
    : variantName;
}

/**
 * True when a variant title reads as a printed product name on its own: it
 * says what the part is (a describing word, see `hasDescribingWord`) and it
 * carries a shop code together with a size or a pack size, or both a size and
 * a pack size ("M2.5x5x0.5 Stainless Steel Flat Washer (100PCS) - AC001"). A
 * title that is only a code ("Add All To Cart - ZH083") is not one, and nor is
 * one that is only a designation, a pack size and a code ("6202ZZ (2PCS) -
 * EA039"): the product's name must stay in front of it.
 */
function isFullPrintedName(title: string): boolean {
  const size = extractSpec(title) !== null;
  const pack = extractPackQty(title) !== null;
  return (
    hasDescribingWord(title) &&
    ((extractProductCode(title) !== null && (size || pack)) || (size && pack))
  );
}

/**
 * True when a title holds a word that describes the part: three letters or
 * more and nothing else in the word, so a code ("EA039"), a size ("M3x5"), a
 * designation ("6202ZZ") and a pack token ("PCS") are not one.
 */
function hasDescribingWord(title: string): boolean {
  for (const word of title.match(/[A-Za-z0-9]+/g) ?? []) {
    if (/^[A-Za-z]{3,}$/.test(word) && !/^(?:pcs?|pieces?)$/i.test(word)) {
      return true;
    }
  }
  return false;
}

function variantFrom(
  node: JsonObject,
  group: JsonObject | undefined,
  context: { canonicalUrl: string; options: ParseOptions },
): ProductVariant | null {
  const fullName =
    cleanText(field(node, "name")) ??
    (group ? cleanText(field(group, "name")) : null);
  if (fullName === null) return null;
  if (context.options.isBundle?.(fullName)) return null;
  const name = group
    ? withoutProductName(fullName, cleanText(field(group, "name")))
    : fullName;
  const offer = pickOffer(node);
  const offerUrl = offer
    ? resolveUrl(field(offer, "url"), context.canonicalUrl, context.options)
    : null;

  const sku = identifierOf(node, "sku");
  // A shop's variant id is a long number. A short, lettered sku is a product
  // code instead and must not end up in `?id=`.
  const variantId =
    (offerUrl ? variantIdFromUrl(offerUrl) : null) ??
    (sku && /^\d{6,}$/.test(sku) ? sku : null);

  let url = offerUrl;
  if (url === null) {
    const built = new URL(context.canonicalUrl);
    if (variantId) built.searchParams.set("id", variantId);
    url = built.toString();
  }

  const currencyRaw = offer ? field(offer, "priceCurrency") : undefined;
  const currency =
    typeof currencyRaw === "string" && /^[A-Za-z]{3}$/.test(currencyRaw.trim())
      ? currencyRaw.trim().toUpperCase()
      : null;
  const price = offer
    ? (field(offer, "price") ?? field(offer, "lowPrice"))
    : undefined;

  return {
    name,
    variantId,
    url,
    productCode:
      extractProductCode(name) ?? (sku ? extractProductCode(sku) : null),
    packQty: extractPackQty(name),
    priceMinor: priceToMinor(price, currency),
    currency,
    available: availabilityOf(offer),
    imageUrl: resolveUrl(imageOf(node), context.canonicalUrl, {}, true),
  };
}

function dedupe(variants: ProductVariant[]): ProductVariant[] {
  const seen = new Set<string>();
  const out: ProductVariant[] = [];
  for (const variant of variants) {
    const key = variant.variantId ?? `${variant.name}|${variant.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(variant);
  }
  return out;
}

/**
 * Reads a product page. `pageUrl` is the address the HTML came from; relative
 * links on the page are resolved against it. Never throws: a page with no
 * usable data yields an empty `variants` list.
 */
export function parseProductPage(
  html: string,
  pageUrl: string,
  options: ParseOptions = {},
): ProductPage {
  let page: URL;
  try {
    page = new URL(pageUrl);
  } catch {
    page = new URL("https://invalid.invalid/");
  }
  const bare = new URL(page.origin + page.pathname);
  const fetchedUrl = bare.toString();

  const head = headTags(html);
  const canonicalUrl = (() => {
    const found = head.canonical
      ? resolveUrl(head.canonical, fetchedUrl, options)
      : null;
    if (!found) return fetchedUrl;
    const parsed = new URL(found);
    return new URL(parsed.origin + parsed.pathname).toString();
  })();

  const found = { groups: [] as JsonObject[], products: [] as JsonObject[] };
  for (const block of jsonLdBlocks(html)) {
    const json = parseJson(block);
    if (json !== undefined) collectProducts(json, found);
  }

  const context = { canonicalUrl, options };
  let variants: ProductVariant[] = [];
  let main: JsonObject | undefined;

  for (const group of found.groups) {
    const raw = field(group, "hasVariant");
    const list = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw])
      .slice(0, MAX_VARIANTS)
      .filter(isObject);
    const built = list
      .map((node) => variantFrom(node, group, context))
      .filter((v): v is ProductVariant => v !== null);
    if (built.length > 0) {
      variants = built;
      main = group;
      break;
    }
    if (pickOffer(group)) {
      const single = variantFrom(group, undefined, context);
      if (single) {
        variants = [single];
        main = group;
        break;
      }
    }
  }
  if (!main) {
    for (const product of found.products) {
      const single = variantFrom(product, undefined, context);
      if (single) {
        variants = [single];
        main = product;
        break;
      }
    }
  }

  const imageUrl =
    (main ? resolveUrl(imageOf(main), canonicalUrl, {}, true) : null) ??
    (head.ogImage ? resolveUrl(head.ogImage, canonicalUrl, {}, true) : null);

  return {
    productName:
      (main ? cleanText(field(main, "name")) : null) ?? cleanText(head.title),
    canonicalUrl,
    imageUrl,
    variants: dedupe(variants).slice(0, MAX_VARIANTS),
  };
}

/** Units written after a size ("6x3mm") do not make two sizes differ. */
const SIZE_UNIT = /(\d)(?:mm|cm|inch|in)$/;
const sizeKey = (spec: string) =>
  normaliseSpec(spec)
    .replace(SIZE_UNIT, "$1")
    .replace(/^d(?=\d)/, "");

/** What a title says about size: the keys of its spec-looking tokens. */
function titleSizes(title: string): string[] {
  return extractSpecs(title).map(sizeKey);
}

/** True when the title names this spec, comparing normalised specs. */
function namesSpec(title: string, wanted: string): boolean {
  const key = sizeKey(wanted);
  if (titleSizes(title).includes(key)) return true;
  if (extractSpec(wanted) !== null) return false;
  // Not a size written with a multiplication sign (a bearing "608-2RS"):
  // look for it as a whole word, ignoring spaces, hyphens and slashes.
  const loose = looseSpecKey(wanted);
  return (
    loose.length >= 3 &&
    looseSpecKey(title)
      .split(/[^a-z0-9]+/)
      .some((word) => word === loose)
  );
}

/**
 * The variants with those whose title names the wanted spec (compared
 * normalised) first, then the rest, each group in page order. With no spec, or
 * when none names it, the order is the page's.
 */
export function namingSpecFirst(
  variants: readonly ProductVariant[],
  spec: string | null | undefined,
): ProductVariant[] {
  const named = variantsNamingSpec(variants, spec);
  return [...named, ...variants.filter((v) => !named.includes(v))];
}

/** The variants whose title names the spec, in page order; none when there is no spec. */
export function variantsNamingSpec(
  variants: readonly ProductVariant[],
  spec: string | null | undefined,
): ProductVariant[] {
  const wanted = spec?.trim();
  return wanted ? variants.filter((v) => namesSpec(v.name, wanted)) : [];
}

/** The one variant whose title holds, whole, a designation the owner wants. */
function oneNamingDesignation(
  variants: readonly ProductVariant[],
  wanted: WantedVariant,
  spec: string | null,
): ProductVariant | null {
  const keys = new Set(
    [...(wanted.designations ?? []), ...extractDesignations(spec)]
      .filter((d): d is string => typeof d === "string" && d.trim() !== "")
      .map(designationKey),
  );
  if (keys.size === 0) return null;
  for (const key of keys) {
    const named = variants.filter((v) =>
      extractDesignations(v.name).some((d) => designationKey(d) === key),
    );
    if (named.length === 1) return named[0] ?? null;
  }
  return null;
}

export type WantedVariant = {
  variantId?: string | null;
  /** One printed code. */
  productCode?: string | null;
  /** More codes the packaging offered; any of them selects the variant. */
  productCodes?: readonly (string | null | undefined)[];
  /** The part's size, such as "M3x5x4" or "M3×5×4". */
  spec?: string | null;
  /**
   * Designations such as a bearing's "6202ZZ" or "F4-10M": a variant whose
   * title holds one whole, and no other variant does, is chosen when no code
   * and no size picks one.
   */
  designations?: readonly (string | null | undefined)[];
  packQty?: number | null;
  /**
   * Whether a page with a single variant is taken whatever the page is about.
   * True (the default) for a page the owner pointed at; a product found only by
   * its name turns it off.
   */
  allowOnlyVariant?: boolean;
};

/**
 * Picks the variant a pasted link or a printed label names. In this order:
 *
 *  1. the variant id in the address;
 *  2. a variant that carries one of the wanted codes (compared in canonical
 *     form, so "B-AB012" finds "AB012"). When codes were given and no variant
 *     carries any, nothing else is tried: a code that contradicts the page is
 *     not overridden by a size;
 *  3. with no code, the one variant whose title names the wanted spec,
 *     narrowed by the pack size when several share it; failing that, the one
 *     variant whose title holds a wanted designation (6202ZZ, F4-10M) whole;
 *  4. a page with a single variant, unless a spec was given and the variant's
 *     title names a different one.
 *
 * Anything else is null and the owner chooses.
 */
export function chooseVariant(
  variants: readonly ProductVariant[],
  wanted: WantedVariant,
): ProductVariant | null {
  if (wanted.variantId) {
    const byId = variants.find((v) => v.variantId === wanted.variantId);
    if (byId) return byId;
  }
  const codes = canonicalProductCodes([
    ...(wanted.productCodes ?? []),
    wanted.productCode,
  ]);
  if (codes.length > 0) {
    for (const code of codes) {
      const byCode = variants.find(
        (v) => v.productCode && canonicalProductCode(v.productCode) === code,
      );
      if (byCode) return byCode;
    }
    return null;
  }
  const spec = wanted.spec?.trim() ? wanted.spec : null;
  if (spec) {
    let named = variants.filter((v) => namesSpec(v.name, spec));
    if (named.length > 1 && wanted.packQty) {
      named = named.filter((v) => v.packQty === wanted.packQty);
    }
    if (named.length === 1) return named[0] ?? null;
  }
  const byDesignation = oneNamingDesignation(variants, wanted, spec);
  if (byDesignation) return byDesignation;
  if (variants.length === 1 && wanted.allowOnlyVariant !== false) {
    const only = variants[0] ?? null;
    if (only && spec) {
      const sizes = titleSizes(only.name);
      if (sizes.length > 0 && !namesSpec(only.name, spec)) return null;
    }
    return only;
  }
  return null;
}
