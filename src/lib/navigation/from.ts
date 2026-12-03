/*
 * Where the visitor came from, carried in an address as `?from=` and checked
 * on arrival. A page that reads it names a Back that goes there. The value is
 * never trusted: it is accepted only when it is one relative address of this
 * app, of a kind on the allow-list below, and it is rebuilt from its parts, so
 * what comes out is always a page of Bindex that opening writes nothing to.
 * Browser-safe: nothing here knows about the server or the window.
 */

import { normaliseCode } from "@/lib/codes";

/** The parameter's name. */
export const FROM = "from";

/** The longest `from` accepted, in characters. */
export const FROM_MAX = 1024;

export type FromKind =
  | "inventory"
  | "places"
  | "place"
  | "scan"
  | "reorder"
  | "labels"
  | "item"
  | "run-done"
  | "add";

/** A short code, or an id when a row has no code (`placeHref` and `itemHref` fall back to the id). */
const CODE = "[A-Za-z0-9-]{4,36}";

type Rule = {
  kind: FromKind;
  path: RegExp;
  /** The parameters kept; every other one is dropped. */
  keep: readonly string[];
};

/** The pages a `from` may name. Anything else is refused. */
const RULES: readonly Rule[] = [
  {
    kind: "inventory",
    path: /^\/inventory$/,
    keep: ["q", "filter", "size", "category", "pages", "item"],
  },
  { kind: "places", path: /^\/places$/, keep: [] },
  {
    kind: "place",
    path: new RegExp(`^/places/${CODE}$`),
    keep: ["cell", "bin"],
  },
  { kind: "scan", path: /^\/scan$/, keep: ["mode"] },
  { kind: "reorder", path: /^\/reorder$/, keep: ["show"] },
  { kind: "labels", path: /^\/labels$/, keep: [] },
  { kind: "item", path: new RegExp(`^/i/${CODE}$`), keep: [FROM] },
  {
    kind: "run-done",
    path: /^\/inventory\/run\/done$/,
    keep: ["added", "had", "place", "retry"],
  },
  { kind: "add", path: /^\/add$/, keep: ["place", "back"] },
];

const BASE = "http://bindex.invalid";
// A control character, anywhere: a line break must never reach a header or a link.
// biome-ignore lint/suspicious/noControlCharactersInRegex: that is the check
const CONTROL = /[\u0000-\u001f\u007f]/;

function ruleFor(pathname: string): Rule | undefined {
  return RULES.find((rule) => rule.path.test(pathname));
}

/** The first value, when a page's search parameter arrives as an array. */
function first(raw: string | string[] | null | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" ? value : null;
}

function rebuild(raw: string, depth: number): string | null {
  if (raw.length < 1 || raw.length > FROM_MAX) return null;
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  if (raw.includes("\\") || raw.includes("#") || CONTROL.test(raw)) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(raw, BASE);
  } catch {
    return null;
  }
  if (url.origin !== BASE) return null;
  const rule = ruleFor(url.pathname);
  if (!rule) return null;
  const kept = new URLSearchParams();
  for (const [name, value] of url.searchParams) {
    if (value === "" || !rule.keep.includes(name)) continue;
    if (name === FROM) {
      // An item reached from another item: one level of it is kept, a second is dropped.
      if (depth >= 1) continue;
      const inner = rebuild(value, depth + 1);
      if (inner !== null) kept.append(name, inner);
      continue;
    }
    kept.append(name, value);
  }
  const text = kept.toString();
  return text ? `${url.pathname}?${text}` : url.pathname;
}

/** Whether two paths name the same page: a code resolves in any case, with or without hyphens. */
function samePage(a: string, b: string): boolean {
  return normaliseCode(a) === normaliseCode(b);
}

/**
 * The checked, canonical `from`, or null. The first value of an array; one
 * to FROM_MAX characters, relative to this app, with no backslash, control
 * character or `#`; its path one of the allow-list's and only that kind's
 * parameters, in their original order, empty ones dropped. `not` is the
 * arriving page's own paths: a `from` that names the page itself is refused
 * (Back to the page one is on only reloads it). The page is the same page
 * however its code is spelt (any case, with or without hyphens, I and L as 1,
 * O as 0: the address resolves them all), so the paths are compared that way.
 */
export function readFrom(
  raw: string | string[] | null | undefined,
  options: { not?: readonly string[] } = {},
): string | null {
  const text = first(raw);
  if (text === null) return null;
  const value = rebuild(text, 0);
  if (value === null) return null;
  const path = new URL(value, BASE).pathname;
  if (options.not?.some((own) => samePage(own, path))) return null;
  return value;
}

/**
 * `href` with `?from=` (or `&from=`) added, before any `#`. Unchanged when
 * `from` is null, equals `omitWhen`, or is one `readFrom` refuses.
 */
export function withFrom(
  href: string,
  from: string | null | undefined,
  omitWhen?: string,
): string {
  if (from === null || from === undefined || from === omitWhen) return href;
  const value = readFrom(from);
  if (value === null) return href;
  const hash = href.indexOf("#");
  const path = hash === -1 ? href : href.slice(0, hash);
  const tail = hash === -1 ? "" : href.slice(hash);
  const joined = path.includes("?") ? "&" : "?";
  return `${path}${joined}${FROM}=${encodeURIComponent(value)}${tail}`;
}

/** Which kind of page an accepted `from` names. */
export function fromKind(from: string): FromKind {
  const rule = ruleFor(new URL(from, BASE).pathname);
  if (!rule) throw new Error(`Not a page a from may name: ${from}`);
  return rule.kind;
}

/**
 * The `from` an item address carries (the `from` of `/i/<code>?from=…`, as the
 * item's own page would read it), for a label or a sheet drawn on a page the
 * address names: checked, or null.
 */
export function fromOfHref(href: string): string | null {
  try {
    return readFrom(new URL(href, BASE).searchParams.get(FROM));
  } catch {
    return null;
  }
}
