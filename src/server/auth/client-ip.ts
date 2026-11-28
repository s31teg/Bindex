import "server-only";
import { isIPv4, isIPv6 } from "node:net";

/**
 * Who is connecting, for rate limiting.
 *
 * The only source of a client address available to a route handler or server
 * action is the `x-forwarded-for` header. A client can write anything in it,
 * so what may be believed depends on how many reverse proxies sit in front of
 * the app, each of which appends the address of the peer it saw:
 *
 *   x-forwarded-for: <whatever the client claimed>, <client>, <proxy 1>, ...
 *
 * `TRUSTED_PROXY_HOPS` is that number of proxies N. The client is the Nth
 * entry from the right; everything to its left is client-controlled and is
 * ignored (taking the leftmost entry would let an attacker choose a fresh
 * address on every request).
 *
 * - 0 (default): no proxy is trusted. The header is ignored and no address
 *   is known. This is right when the app is reached directly, as it is on the
 *   default Compose deployment: Next fills the header with the socket address
 *   only when the client sent none, so a client that sends its own value would
 *   choose its own throttling key (and could use another address's key to lock
 *   that address out). Sign-in then relies on its per-username limits.
 * - 1: one proxy in front that appends to x-forwarded-for (Caddy, nginx,
 *   Traefik, cloudflared). The right-most entry is the real client. Use it
 *   only when the app's port cannot be reached except through that proxy
 *   (bind it to loopback, or leave it unpublished).
 * - n: that many proxies in a chain.
 *
 * An address that cannot be determined is `null`. Callers must not put those
 * requests into one shared bucket with real clients.
 *
 * Addresses are reduced to a rate-limit key: an IPv4 address as is, an IPv6
 * address to its /64 (one subscriber's whole prefix, so rotating the low 64
 * bits does not mint fresh keys), and an IPv4-mapped IPv6 address as the IPv4
 * address it carries.
 */

export const DEFAULT_TRUSTED_PROXY_HOPS = 0;
const MAX_TRUSTED_PROXY_HOPS = 10;

type HeaderReader = { get(name: string): string | null };

/**
 * `TRUSTED_PROXY_HOPS` from the environment: a whole number from 0 to 10.
 * Unset, empty or invalid means the default (0). It is read on every call so a
 * test can change it; parsing is trivial.
 */
export function trustedProxyHops(
  source: Record<string, string | undefined> = process.env,
): number {
  const raw = source.TRUSTED_PROXY_HOPS?.trim();
  if (!raw || !/^\d{1,2}$/.test(raw)) return DEFAULT_TRUSTED_PROXY_HOPS;
  const value = Number(raw);
  return value <= MAX_TRUSTED_PROXY_HOPS ? value : DEFAULT_TRUSTED_PROXY_HOPS;
}

/** Expands an IPv6 address (already known valid) into its 8 groups. */
function ipv6Groups(address: string): number[] | null {
  let text = address;
  const zone = text.indexOf("%");
  if (zone !== -1) text = text.slice(0, zone);

  // A dotted IPv4 tail ("::ffff:192.0.2.1") stands for two groups.
  const tail = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (tail) {
    const octets = (tail[2] as string).split(".").map(Number);
    if (octets.length !== 4 || octets.some((o) => !(o >= 0 && o <= 255))) {
      return null;
    }
    const [a, b, c, d] = octets as [number, number, number, number];
    text = `${tail[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }

  const halves = text.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string): number[] | null => {
    if (part === "") return [];
    const groups = part.split(":").map((g) => Number.parseInt(g, 16));
    return groups.some((g) => Number.isNaN(g)) ? null : groups;
  };
  const head = parse(halves[0] as string);
  const rest = halves.length === 2 ? parse(halves[1] as string) : [];
  if (!head || !rest) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - rest.length;
  if (missing < 1) return null;
  return [...head, ...new Array<number>(missing).fill(0), ...rest];
}

/**
 * The rate-limit key for one address, or null when `value` is not an IP
 * address. Accepts the forms seen in forwarding headers: a bare address, an
 * IPv4 address with a port, an IPv6 address in brackets with or without a
 * port, and an IPv6 zone suffix. It is idempotent: a key it returned
 * canonicalises to itself.
 */
export function canonicaliseClientIp(
  value: string | null | undefined,
): string | null {
  if (typeof value !== "string") return null;
  let text = value.trim();
  if (text.length === 0 || text.length > 64) return null;

  // A key this function produced ("2001:db8:0:0::/64") canonicalises to itself.
  if (text.endsWith("/64") && text.includes(":")) text = text.slice(0, -3);

  const bracketed = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(text);
  if (bracketed) text = bracketed[1] as string;
  else {
    const withPort = /^(\d+\.\d+\.\d+\.\d+):\d{1,5}$/.exec(text);
    if (withPort) text = withPort[1] as string;
  }

  if (isIPv4(text)) {
    // Normalise "192.000.002.010"-style input the parser may have accepted.
    return text.split(".").map(Number).join(".");
  }
  const bare = text.includes("%") ? text.slice(0, text.indexOf("%")) : text;
  if (!isIPv6(bare)) return null;
  const groups = ipv6Groups(bare);
  if (!groups) return null;

  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0xffff
  ) {
    return `${g6 >> 8}.${g6 & 255}.${g7 >> 8}.${g7 & 255}`;
  }
  return `${[g0, g1, g2, g3].map((g) => g.toString(16)).join(":")}::/64`;
}

/**
 * The client's rate-limit key from request headers, or null when it cannot be
 * told. `trustedHops` defaults to `trustedProxyHops()`.
 */
export function clientIp(
  headers: HeaderReader,
  trustedHops: number = trustedProxyHops(),
): string | null {
  if (!Number.isInteger(trustedHops) || trustedHops < 1) return null;
  const header = headers.get("x-forwarded-for");
  if (!header) return null;
  const hops = header.split(",");
  // Fewer entries than trusted proxies: the header does not look like what
  // the proxies would have produced, so no entry can be believed.
  if (hops.length < trustedHops) return null;
  return canonicaliseClientIp(hops[hops.length - trustedHops]);
}
