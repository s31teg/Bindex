import "server-only";
import { isIPv6 } from "node:net";
import { z } from "zod";

/**
 * The names a request gives for the address it was sent to, and the plain
 * header readers the sign-in-off feature needs (src/server/auth/sign-in.ts).
 *
 * A request names its address in its `Host` header, and anything that can
 * reach Bindex's port can write any name there. So these names say which
 * address a browser used, not who it is: the list of open addresses chooses
 * the names the owner uses and stops a website that points a name of its own
 * at Bindex; it does not keep out a device that can reach the port.
 */

type HeaderReader = { get(name: string): string | null };

const DOTTED_IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** A dotted IPv4 literal: four decimal parts, 0 to 255, no leading zeros. */
function isDottedIpv4(value: string): boolean {
  const match = DOTTED_IPV4.exec(value);
  if (!match) return false;
  return match.slice(1).every((part) => {
    if (part.length > 1 && part.startsWith("0")) return false;
    return Number(part) <= 255;
  });
}

/**
 * Lower-case, no port, no trailing dot; a DNS name, a dotted IPv4 literal or
 * a bracketed IPv6 literal. Null when it is none of these.
 */
export function normaliseAddress(raw: string): string | null {
  const text = raw.trim().toLowerCase();
  if (text.length === 0 || text.length > 300) return null;

  if (text.startsWith("[")) {
    const end = text.indexOf("]");
    if (end === -1) return null;
    const inside = text.slice(1, end);
    if (!isIPv6(inside)) return null;
    const rest = text.slice(end + 1);
    if (rest !== "" && !/^:\d{1,5}$/.test(rest)) return null;
    return `[${inside}]`;
  }

  let host = text;
  const colons = text.split(":").length - 1;
  if (colons > 1) return null;
  if (colons === 1) {
    const [name, port] = text.split(":") as [string, string];
    if (!/^\d{1,5}$/.test(port)) return null;
    host = name;
  }
  if (host.endsWith(".")) host = host.slice(0, -1);
  if (host.length === 0) return null;

  if (isDottedIpv4(host)) return host;

  if (host.length > 253) return null;
  const labels = host.split(".");
  if (labels.length === 0 || !labels.every((label) => LABEL.test(label))) {
    return null;
  }
  return host;
}

/** True for a dotted IPv4 literal or a bracketed IPv6 literal. */
export function isIpLiteral(address: string): boolean {
  if (address.startsWith("[") && address.endsWith("]")) {
    return isIPv6(address.slice(1, -1));
  }
  return isDottedIpv4(address);
}

/** The eight 16-bit groups of an IPv6 address in any spelling, or null. */
function ipv6Groups(address: string): number[] | null {
  let text = address.toLowerCase();
  const zone = text.indexOf("%");
  if (zone !== -1) text = text.slice(0, zone);
  const dotted = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const octets = [dotted[2], dotted[3], dotted[4], dotted[5]].map(Number);
    if (octets.some((o) => !(o >= 0 && o <= 255))) return null;
    const [a = 0, b = 0, c = 0, d = 0] = octets;
    text = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const toGroups = (part: string) =>
    part === "" ? [] : part.split(":").map((g) => Number.parseInt(g, 16));
  const head = toGroups(halves[0] ?? "");
  const tail = halves.length === 2 ? toGroups(halves[1] ?? "") : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : fill < 1) return null;
  const groups = [
    ...head,
    ...new Array<number>(halves.length === 2 ? fill : 0).fill(0),
    ...tail,
  ];
  if (groups.length !== 8) return null;
  if (groups.some((g) => !Number.isInteger(g) || g < 0 || g > 0xffff)) {
    return null;
  }
  return groups;
}

/** ::1, :: and the IPv4-mapped or IPv4-compatible forms of 127.0.0.0/8 and 0.0.0.0, in any spelling. */
function isLocalIpv6(inside: string): boolean {
  const groups = ipv6Groups(inside);
  if (groups === null) return false;
  const firstFiveZero = groups.slice(0, 5).every((g) => g === 0);
  if (!firstFiveZero) return false;
  const [, , , , , g5 = 0, g6 = 0, g7 = 0] = groups;
  if (g5 === 0 && g6 === 0) return g7 <= 1; // :: and ::1
  if (g5 === 0xffff || g5 === 0) {
    return g6 >> 8 === 127 || (g6 === 0 && g7 === 0);
  }
  return false;
}

/**
 * localhost, *.localhost, 127.0.0.0/8, [::1] and [::] in any spelling
 * (including the IPv4-mapped forms such as [::ffff:7f00:1]), 0.0.0.0, or a
 * name with no dot. A reverse proxy on this computer may write such a name on
 * every request, so none of them is ever offered ticked.
 */
export function isLocalName(address: string): boolean {
  if (address.startsWith("[")) {
    const end = address.indexOf("]");
    return isLocalIpv6(address.slice(1, end === -1 ? undefined : end));
  }
  if (address === "localhost" || address.endsWith(".localhost")) return true;
  if (address === "0.0.0.0") return true;
  if (isDottedIpv4(address)) return address.startsWith("127.");
  return !address.includes(".");
}

/**
 * The Host header and every comma-separated X-Forwarded-Host value,
 * normalised and deduplicated in that order. Null when Host is missing or any
 * value does not normalise (the request names an address that cannot be one).
 */
export function requestAddresses(headers: HeaderReader): string[] | null {
  const host = headers.get("host");
  if (host === null) return null;
  const values = [host];
  const forwarded = headers.get("x-forwarded-host");
  if (forwarded !== null) values.push(...forwarded.split(","));
  const result: string[] = [];
  for (const value of values) {
    const normal = normaliseAddress(value);
    if (normal === null) return null;
    if (!result.includes(normal)) result.push(normal);
  }
  return result;
}

/** A string that is already in the form `normaliseAddress` returns. */
export const openAddressSchema: z.ZodType<string, string> = z
  .string()
  .max(300)
  .refine((value) => normaliseAddress(value) === value, {
    message: "That is not an address Bindex can open at.",
  });

/** Cf-Ray present (any value): the request came through Cloudflare. */
export function cameThroughCloudflare(headers: HeaderReader): boolean {
  return headers.get("cf-ray") !== null;
}

/** Cf-Access-Jwt-Assertion present and non-empty (whether it is valid is cloudflare-access.ts). */
export function carriesAccessHeader(headers: HeaderReader): boolean {
  return (headers.get("cf-access-jwt-assertion") ?? "").trim() !== "";
}

const NOT_A_START_PAGE = /^\/(?:login|enter|setup)(?:\/|$)/;

/**
 * The path as a person would read it, for the check against the pages that
 * redirect: percent-escapes decoded, lower-case, each segment cut at a `;`,
 * empty and "." segments dropped, ".." resolved. Null when it cannot be
 * decoded (a Referer that is not a plain path is not a click on a page).
 * Next.js already routes only /login and /login/ to the sign-in page, so this
 * does not rely on that: no spelling of those paths counts as a click.
 */
function readablePath(pathname: string): string | null {
  let decoded = pathname;
  for (let round = 0; round < 3; round += 1) {
    let next: string;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      return null;
    }
    if (next === decoded) break;
    decoded = next;
  }
  const segments: string[] = [];
  for (const raw of decoded.replaceAll("\\", "/").toLowerCase().split("/")) {
    const segment = raw.split(";")[0] ?? "";
    if (segment === "" || segment === ".") continue;
    if (segment === "..") segments.pop();
    else segments.push(segment);
  }
  return `/${segments.join("/")}`;
}

/**
 * A click on a page of this Bindex: `Sec-Fetch-Site` is same-origin or
 * absent, and `Referer` (which the app's own `Referrer-Policy: same-origin`
 * makes the browser send, and no other site can forge) is a page at this
 * request's address other than /login, /enter and /setup, the only pages that
 * redirect to a path taken from the request.
 */
export function isSameOriginClick(headers: HeaderReader): boolean {
  const site = headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return false;
  const referer = headers.get("referer");
  if (referer === null || referer.length === 0 || referer.length > 4096) {
    return false;
  }
  let url: URL;
  try {
    url = new URL(referer);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const refererHost = normaliseAddress(url.host);
  const addresses = requestAddresses(headers);
  if (refererHost === null || addresses === null) return false;
  if (!addresses.includes(refererHost)) return false;
  const path = readablePath(url.pathname);
  if (path === null) return false;
  return !NOT_A_START_PAGE.test(path);
}
