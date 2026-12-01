import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * What flow 89 needs to ask the production build about its session cookie:
 * the list of addresses (read from the build's own manifests and from the files
 * under public/, so a static page or a public file added later is covered
 * without anyone remembering it), one probe of an address, and the rule.
 *
 * The rule: a response that sets or deletes the session cookie is never one a
 * shared cache may store. Its Cache-Control says "private" or "no-store", or the
 * cookie is not on it.
 *
 * Nothing here prints or keeps a session token: a probe records only whether
 * the response set the cookie, deleted it, or left it alone.
 */

const ROOT = resolve(__dirname, "..", "..");

const COOKIE_NAME = "bindex_session";

export type Variant =
  | "get"
  | "head"
  | "query"
  | "rsc"
  | "prefetch"
  | "segment"
  | "slash"
  | "conditional"
  | "range";

/** The variants measured before the fix, in the same order. */
export const VARIANTS: readonly Variant[] = [
  "get",
  "head",
  "query",
  "rsc",
  "prefetch",
];

/**
 * Every variant, with "segment": the segment prefetch the client router sends
 * for a link in view ("next-router-prefetch" and "next-router-segment-prefetch",
 * which Next answers from its prerender cache).
 */
export const ALL_VARIANTS: readonly Variant[] = [...VARIANTS, "segment"];

export type Row = {
  path: string;
  variant: string;
  /** "unknown": a well-formed token that is no live session. */
  cookie: "live" | "malformed" | "unknown" | "none";
  status: number;
  location: string;
  cacheControl: string;
  /** "set": a session cookie with a Max-Age; "delete": Max-Age=0; "-": none. */
  sessionCookie: "set" | "delete" | "-";
  vary: string;
  nextjsCache: string;
  nextjsPrerender: string;
};

/**
 * A well-formed session token (43 base64url characters) that no session owns.
 * Built from text, never written out, so no secret scanner mistakes it for a
 * real one, and it is nobody's token.
 */
export const UNKNOWN_TOKEN = Buffer.from(
  "not-a-live-session-0123456789abc",
).toString("base64url");

/** True when a shared cache may not store a response with this Cache-Control. */
export function forbidsSharedStorage(cacheControl: string): boolean {
  return /(?:^|[\s,])(?:private|no-store)(?:[\s,=]|$)/i.test(cacheControl);
}

/** The rule, for one row: a response that sets or deletes the cookie must forbid shared storage. */
export function violates(row: Row): boolean {
  return row.sessionCookie !== "-" && !forbidsSharedStorage(row.cacheControl);
}

type Manifest = {
  routes?: Record<string, unknown>;
  dynamicRoutes?: Record<string, unknown>;
  staticRoutes?: { page: string }[];
};

function readJson(path: string): Manifest {
  return JSON.parse(readFileSync(path, "utf8")) as Manifest;
}

function filesUnder(folder: string, prefix: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(folder)) {
    const full = join(folder, name);
    if (statSync(full).isDirectory()) {
      found.push(...filesUnder(full, `${prefix}${name}/`));
    } else {
      found.push(`${prefix}${name}`);
    }
  }
  return found;
}

export type Samples = {
  /** The short code of a real place and of a real item. */
  placeCode: string;
  itemCode: string;
};

/** Fills the `[param]` segments of a route with a real code or an id nobody has. */
function fill(route: string, samples: Samples): string {
  return route.replace(/\[(?:\.\.\.)?([A-Za-z]+)\]/g, (_all, name: string) => {
    if (name === "code" || name === "idOrCode") {
      return route.startsWith("/i/") ? samples.itemCode : samples.placeCode;
    }
    if (name === "variant") return "full.jpg";
    return "00000000-0000-4000-8000-000000000000";
  });
}

/**
 * Every address the build knows about, with a live session in mind: the
 * routes of the prerender and routes manifests (pages, files made by the app,
 * dynamic routes with a real code or an unknown id filled in), every file under
 * public/, a file from .next/static, and a few addresses no route owns. The
 * /api/v1 routes are left out: they are public, answer for themselves, and a
 * GET on some of them does work.
 */
export function listAddresses(samples: Samples, root: string = ROOT): string[] {
  const next = join(root, ".next");
  const prerender = readJson(join(next, "prerender-manifest.json"));
  const routes = readJson(join(next, "routes-manifest.json"));

  const pages = new Set<string>();
  for (const route of Object.keys(prerender.routes ?? {})) pages.add(route);
  for (const route of Object.keys(prerender.dynamicRoutes ?? {})) {
    pages.add(route);
  }
  for (const route of routes.staticRoutes ?? []) pages.add(route.page);
  const dynamic = (routes as { dynamicRoutes?: { page: string }[] })
    .dynamicRoutes;
  for (const route of dynamic ?? []) pages.add(route.page);

  const addresses = new Set<string>();
  for (const page of pages) {
    if (page.startsWith("/api/v1/")) continue;
    addresses.add(fill(page, samples));
  }

  for (const file of filesUnder(join(root, "public"), "/")) {
    addresses.add(file);
  }
  const chunks = join(next, "static", "chunks");
  const chunk = readdirSync(chunks).find((name) => name.endsWith(".js"));
  if (chunk) addresses.add(`/_next/static/chunks/${chunk}`);

  addresses.add("/");
  addresses.add("/?");
  addresses.add("/api/v1/items");
  addresses.add("/robots.txt");
  addresses.add("/dev");
  addresses.add("/.well-known/oauth-protected-resource");
  addresses.add(`/media/${"00000000-0000-4000-8000-000000000000"}/thumb.webp`);
  addresses.add("/media/x.jpg");
  addresses.add("/nope");
  for (const section of [
    "add",
    "check",
    "inventory",
    "labels",
    "more",
    "places",
    "reorder",
    "scan",
    "settings",
    "i",
    "media",
    "dev",
  ]) {
    addresses.add(`/${section}/no-such-page`);
  }
  return [...addresses].sort();
}

/** True for an address that names a file: the last segment has an extension. */
function isFileAddress(path: string): boolean {
  return /\/[^/]*\.[A-Za-z0-9]+$/.test(path.split("?")[0] ?? "");
}

/**
 * The addresses that are files, not pages: every file under public/ and the
 * icon, manifest and robots routes, as the build lists them. Next gives these
 * an ETag, so they can be asked conditionally, and they can be asked for a
 * range. The files Next serves from /_next/static are outside the gate.
 */
export function fileAddresses(addresses: readonly string[]): string[] {
  return addresses.filter(
    (path) =>
      isFileAddress(path) &&
      !path.startsWith("/_next/") &&
      !path.startsWith("/api/") &&
      !path.startsWith("/media/"),
  );
}

/** The addresses that are pages the gate would send to /login: asked with a trailing slash too. */
export function pageAddresses(addresses: readonly string[]): string[] {
  return addresses.filter(
    (path) =>
      path !== "/" &&
      !path.includes("?") &&
      !isFileAddress(path) &&
      !path.startsWith("/_next/") &&
      !path.startsWith("/api/"),
  );
}

/** The public paths a malformed cookie is deleted on, plus two private ones that redirect. */
export const MALFORMED_COOKIE_PATHS = [
  "/login",
  "/setup",
  "/enter",
  "/api/health",
  "/mcp",
  "/api/v1/items",
  "/.well-known/oauth-protected-resource",
  "/icons/icon-192.png",
  "/brand/lockup.svg",
  "/favicon.ico",
  "/icon.svg",
  "/apple-icon.png",
  "/manifest.webmanifest",
  "/robots.txt",
  "/media/00000000-0000-4000-8000-000000000000/full.jpg",
  "/dev/ui",
  "/inventory",
  "/",
];

function sessionCookieOf(headers: Headers): Row["sessionCookie"] {
  for (const line of headers.getSetCookie()) {
    if (!line.startsWith(`${COOKIE_NAME}=`)) continue;
    return /max-age=0(?:;|$)/i.test(line) ? "delete" : "set";
  }
  return "-";
}

/**
 * One request to the app at `base`, the way a browser or a cache would send it.
 * "rsc" and "prefetch" are client navigations (the "rsc: 1" header, and with
 * "next-router-prefetch: 1"); "segment" adds the segment prefetch header. Next
 * answers such a request that has no `_rsc` hash with a 307 to the URL that has
 * it; the probe follows that one step, as the browser does, and reports both
 * answers, the redirect first. "slash" asks for the address with a trailing
 * slash, "range" for its first ten bytes, and "conditional" asks again with the
 * ETag of a first GET (no row when the address sends no ETag).
 */
export async function probe(
  base: string,
  path: string,
  variant: Variant,
  cookie: { kind: Row["cookie"]; header?: string },
  headers: Record<string, string> = {},
): Promise<Row[]> {
  const client =
    variant === "rsc" || variant === "prefetch" || variant === "segment";
  const send = async (target: string, more: Record<string, string> = {}) => {
    const init: RequestInit = {
      method: variant === "head" ? "HEAD" : "GET",
      redirect: "manual",
      // A conditional fetch() adds "Cache-Control: no-cache" to the request,
      // and Next's file server then answers 200 instead of 304: "force-cache"
      // sends only the headers set here.
      cache: "force-cache",
      headers: {
        ...(cookie.header ? { cookie: cookie.header } : {}),
        ...(client ? { rsc: "1" } : {}),
        ...(client && variant !== "rsc" ? { "next-router-prefetch": "1" } : {}),
        ...(variant === "segment"
          ? { "next-router-segment-prefetch": "/_tree" }
          : {}),
        ...(variant === "range" ? { range: "bytes=0-9" } : {}),
        ...headers,
        ...more,
      },
    };
    return fetch(target, init);
  };
  const url = new URL(path, base);
  if (variant === "query") {
    url.search = url.search ? `${url.search}&x=1` : "?x=1";
  }
  if (variant === "slash" && !url.pathname.endsWith("/")) {
    url.pathname = `${url.pathname}/`;
  }
  const rows: Row[] = [];
  const record = (label: string, response: Response) => {
    rows.push({
      path,
      variant: label,
      cookie: cookie.kind,
      status: response.status,
      location: response.headers.get("location") ?? "",
      cacheControl: response.headers.get("cache-control") ?? "",
      sessionCookie: sessionCookieOf(response.headers),
      vary: response.headers.get("vary") ?? "",
      nextjsCache: response.headers.get("x-nextjs-cache") ?? "",
      nextjsPrerender: response.headers.get("x-nextjs-prerender") ?? "",
    });
  };
  if (variant === "conditional") {
    // Ask again with the ETag of a first GET. An address that sends none has
    // nothing to ask about: no row.
    const first = await send(url.toString());
    const etag = first.headers.get("etag");
    await first.arrayBuffer();
    if (!etag) return rows;
    record(variant, await send(url.toString(), { "if-none-match": etag }));
    return rows;
  }
  let response = await send(url.toString());
  record(variant, response);
  if (
    client &&
    response.status === 307 &&
    /[?&]_rsc(?:=|&|$)/.test(response.headers.get("location") ?? "")
  ) {
    const next = new URL(response.headers.get("location") ?? "", base);
    response = await send(next.toString());
    record(`${variant}+_rsc`, response);
  }
  return rows;
}

export const TSV_HEADER = [
  "path",
  "variant",
  "cookie",
  "status",
  "location",
  "cache-control",
  "session-cookie",
  "vary",
  "x-nextjs-cache",
  "x-nextjs-prerender",
  "rule",
].join("\t");

export function tsvLine(row: Row): string {
  return [
    row.path,
    row.variant,
    row.cookie,
    row.status,
    row.location,
    row.cacheControl,
    row.sessionCookie,
    row.vary,
    row.nextjsCache,
    row.nextjsPrerender,
    violates(row) ? "VIOLATION" : "ok",
  ].join("\t");
}
