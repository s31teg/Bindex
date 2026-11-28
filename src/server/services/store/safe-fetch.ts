import "server-only";
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { UnavailableError } from "@/server/errors";
import pkg from "../../../../package.json";

/**
 * The application's only outbound HTTP for supplier pages, and so its SSRF
 * boundary. Every request, including each redirect hop, must be
 *
 *  - https, with no user-info and no explicit port;
 *  - to a host name (never an IP literal) that matches the allow-list;
 *  - answered by global unicast addresses only: not loopback, private,
 *    link-local, multicast, or an IPv6 form that carries an IPv4 address or a
 *    local scope (NAT64, 6to4, IPv4-mapped, compatible and translated, site-local).
 *
 * The address that is checked is the address that is connected to: the default
 * transport is `node:https` with a `lookup` function that resolves the name,
 * refuses a private answer and hands only the checked address to the socket,
 * so a name that changes its answer between a check and a connect (DNS
 * rebinding, TTL 0) gains nothing.
 *
 * Redirects are followed by hand, at most three, each hop re-checked. Body size
 * and total time are enforced while streaming, so a server that never stops
 * sending, or trickles bytes, is cut off. No cookies or credentials are ever
 * sent, and responses are never executed or rendered.
 */

export type SafeFetchReason =
  | "invalid_url"
  | "scheme"
  | "user_info"
  | "port"
  | "ip_literal"
  | "host"
  | "private_address"
  | "redirects"
  | "too_large"
  | "timeout"
  | "network";

/** A request was refused by the guard, or failed in transit. */
export class SafeFetchError extends UnavailableError {
  readonly reason: SafeFetchReason;
  constructor(reason: SafeFetchReason, message: string, cause?: unknown) {
    super(message, { details: { reason }, cause });
    this.reason = reason;
  }
}

export const MAX_REDIRECTS = 3;
export const USER_AGENT = `Bindex/${pkg.version}`;

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export type LookupLike = (
  hostname: string,
) => Promise<{ address: string; family: number }[]>;

export type SafeFetchOptions = {
  /** Exact host names, or "*.suffix" for any host under the suffix. */
  allowHosts: readonly string[];
  maxBytes: number;
  timeoutMs: number;
  /** Request header; defaults to anything. */
  accept?: string;
  /**
   * Replaces the transport. When given, name resolution is the transport's
   * concern and the address check is skipped unless `lookup` is also given, in
   * which case it is a separate check before each request (tests use this to
   * route https://store.example.com to a local server). The default transport
   * connects to the very address it checked.
   */
  fetch?: FetchLike;
  /** Replaces DNS resolution for the address check (and for the default transport's connection). */
  lookup?: LookupLike;
};

export type SafeFetchResult = {
  /** The URL that answered, after redirects. */
  url: string;
  status: number;
  contentType: string | null;
  /** The body as UTF-8 text, at most `maxBytes` bytes. */
  body: string;
  redirects: number;
};

/** True when `host` is one of the allow-list patterns. Patterns are compared lower case. */
export function hostAllowed(
  host: string,
  allowHosts: readonly string[],
): boolean {
  const name = host.toLowerCase();
  return allowHosts.some((raw) => {
    const pattern = raw.toLowerCase();
    if (pattern.startsWith("*.")) {
      const suffix = pattern.slice(1); // ".store.example.com"
      return (
        name.length > suffix.length &&
        name.endsWith(suffix) &&
        // Labels only: no empty label ("..x") in front of the suffix.
        /^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(name.slice(0, -suffix.length))
      );
    }
    return name === pattern;
  });
}

/**
 * Parses and checks a URL against the rules above (everything except DNS).
 * Throws `SafeFetchError` naming the rule that failed.
 */
export function assertFetchable(
  input: string,
  allowHosts: readonly string[],
): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new SafeFetchError("invalid_url", "That is not a valid URL.");
  }
  if (url.protocol !== "https:") {
    throw new SafeFetchError("scheme", "Only https:// addresses are allowed.");
  }
  if (url.username !== "" || url.password !== "") {
    throw new SafeFetchError(
      "user_info",
      "Addresses with a user name or password are not allowed.",
    );
  }
  if (url.port !== "") {
    throw new SafeFetchError("port", "Addresses with a port are not allowed.");
  }
  const bare = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(bare) !== 0) {
    throw new SafeFetchError(
      "ip_literal",
      "Addresses made of an IP number are not allowed.",
    );
  }
  if (!hostAllowed(url.hostname, allowHosts)) {
    throw new SafeFetchError(
      "host",
      `${url.hostname} is not an allowed store host.`,
    );
  }
  return url;
}

function ipv4Private(address: string): boolean {
  const parts = address.split(".").map(Number);
  const [a = 0, b = 0, c = 0] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** The eight 16-bit groups of an IPv6 address (any notation, including a dotted tail), or null. */
function ipv6Groups(address: string): number[] | null {
  let text = address.toLowerCase();
  const zone = text.indexOf("%");
  if (zone !== -1) text = text.slice(0, zone);
  const dotted = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const octets = [dotted[2], dotted[3], dotted[4], dotted[5]].map(Number);
    if (octets.some((o) => o > 255)) return null;
    const hi = ((octets[0] ?? 0) << 8) | (octets[1] ?? 0);
    const lo = ((octets[2] ?? 0) << 8) | (octets[3] ?? 0);
    text = `${dotted[1]}${hi.toString(16)}:${lo.toString(16)}`;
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
    ...Array(halves.length === 2 ? fill : 0).fill(0),
    ...tail,
  ];
  if (groups.length !== 8) return null;
  if (groups.some((g) => !Number.isInteger(g) || g < 0 || g > 0xffff)) {
    return null;
  }
  return groups;
}

/** The IPv4 address in the last 32 bits of an IPv6 address, as a dotted quad. */
function embeddedIpv4(groups: number[]): string {
  const hi = groups[6] ?? 0;
  const lo = groups[7] ?? 0;
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

/**
 * True unless `address` is a global unicast address. For IPv4 that means none
 * of the reserved, private, loopback, link-local, multicast and similar
 * ranges. For IPv6 only 2000::/3 is global unicast, minus the transition and
 * tunnel ranges that carry another protocol's address (6to4 2002::/16,
 * Teredo 2001::/32), and the forms that embed an IPv4 address (IPv4-mapped
 * ::ffff:0:0/96, IPv4-translated ::ffff:0:0:0/96, NAT64 64:ff9b::/96) are
 * judged by that IPv4 address. Everything else (loopback, unspecified,
 * IPv4-compatible ::/96, discard 100::/64, unique-local, link-local,
 * site-local, multicast) is refused, and so is anything unparseable.
 */
export function isPrivateAddress(address: string): boolean {
  const family = isIP(address.replace(/%.*$/, ""));
  if (family === 4) return ipv4Private(address);
  if (family !== 6) return true; // not an address we understand: refuse
  const groups = ipv6Groups(address);
  if (!groups) return true;
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0] = groups;
  const firstFiveZero =
    g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  // ::ffff:a.b.c.d (IPv4-mapped)
  if (firstFiveZero && g5 === 0xffff) return ipv4Private(embeddedIpv4(groups));
  // ::ffff:0:a.b.c.d (IPv4-translated)
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0xffff &&
    g5 === 0
  ) {
    return ipv4Private(embeddedIpv4(groups));
  }
  // 64:ff9b::a.b.c.d (NAT64)
  if (
    g0 === 0x64 &&
    g1 === 0xff9b &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0
  ) {
    return ipv4Private(embeddedIpv4(groups));
  }
  if ((g0 & 0xe000) !== 0x2000) return true; // not 2000::/3
  if (g0 === 0x2002) return true; // 6to4
  if (g0 === 0x2001 && g1 === 0) return true; // Teredo
  return false;
}

/**
 * The lookup the pinned transport gives to `node:https`: it resolves the name
 * through `resolve`, refuses the connection when any answer is not a public
 * address, and otherwise returns only the addresses it checked. The socket
 * connects to exactly what was checked. `onRefusal` receives the reason.
 */
export function pinnedLookup(
  resolve: LookupLike,
  onRefusal?: (error: SafeFetchError) => void,
) {
  return (
    hostname: string,
    options: { all?: boolean; family?: number | string } | number | undefined,
    callback: (
      error: Error | null,
      address?: string | { address: string; family: number }[],
      family?: number,
    ) => void,
  ): void => {
    const wantsAll = typeof options === "object" && options?.all === true;
    resolve(hostname).then(
      (addresses) => {
        if (
          addresses.length === 0 ||
          addresses.some((a) => isPrivateAddress(a.address))
        ) {
          const refusal = new SafeFetchError(
            "private_address",
            `${hostname} does not resolve to a public address.`,
          );
          onRefusal?.(refusal);
          callback(refusal);
          return;
        }
        if (wantsAll) {
          callback(
            null,
            addresses.map((a) => ({ address: a.address, family: a.family })),
          );
        } else {
          const first = addresses[0];
          callback(null, first?.address ?? "", first?.family);
        }
      },
      (error: unknown) => {
        const failure = new SafeFetchError(
          "network",
          `Could not look up ${hostname}.`,
          error,
        );
        onRefusal?.(failure);
        callback(failure);
      },
    );
  };
}

async function assertPublicAddress(
  host: string,
  lookup: LookupLike,
): Promise<void> {
  let addresses: { address: string }[];
  try {
    addresses = await lookup(host);
  } catch (error) {
    throw new SafeFetchError("network", `Could not look up ${host}.`, error);
  }
  if (
    addresses.length === 0 ||
    addresses.some((a) => isPrivateAddress(a.address))
  ) {
    throw new SafeFetchError(
      "private_address",
      `${host} does not resolve to a public address.`,
    );
  }
}

const defaultLookup: LookupLike = (hostname) =>
  dnsLookup(hostname, { all: true });

type RequestLike = typeof httpsRequest;

/**
 * A `FetchLike` over `node:https` whose connection is pinned to the checked
 * address (see `pinnedLookup`). It never follows redirects (safeFetch does,
 * hop by hop), sends no cookies, and returns the response as a `Response`
 * whose body streams, so the size and time limits still apply.
 * `request` is replaceable for tests only.
 */
export function createPinnedFetch(
  resolve: LookupLike,
  request: RequestLike = httpsRequest,
): FetchLike {
  return (input, init) =>
    new Promise<Response>((resolvePromise, reject) => {
      let refusal: SafeFetchError | undefined;
      const headers: Record<string, string> = {};
      new Headers(init.headers).forEach((value, key) => {
        headers[key] = value;
      });
      const req = request(
        input,
        {
          method: init.method ?? "GET",
          headers,
          signal: init.signal ?? undefined,
          lookup: pinnedLookup(resolve, (error) => {
            refusal = error;
          }) as never,
        },
        (res) => {
          const status = res.statusCode ?? 0;
          const responseHeaders = new Headers();
          for (const [name, value] of Object.entries(res.headers)) {
            if (Array.isArray(value)) {
              for (const v of value) responseHeaders.append(name, v);
            } else if (value !== undefined) {
              responseHeaders.set(name, value);
            }
          }
          const bodyless =
            status < 200 || status === 204 || status === 205 || status === 304;
          if (bodyless) res.resume();
          resolvePromise(
            new Response(
              bodyless
                ? null
                : (Readable.toWeb(res) as ReadableStream<Uint8Array>),
              { status, headers: responseHeaders },
            ),
          );
        },
      );
      req.on("error", (error) => reject(refusal ?? error));
      req.end();
    });
}

async function readCapped(
  response: Response,
  maxBytes: number,
  deadline: { signal: AbortSignal; expired: () => boolean },
): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => {});
    throw new SafeFetchError(
      "too_large",
      `The response is larger than ${maxBytes} bytes.`,
    );
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const abortRead = () => {
    reader.cancel().catch(() => {});
  };
  deadline.signal.addEventListener("abort", abortRead, { once: true });
  try {
    for (;;) {
      let step: ReadableStreamReadResult<Uint8Array>;
      try {
        step = await reader.read();
      } catch (error) {
        if (deadline.expired()) {
          throw new SafeFetchError(
            "timeout",
            "The store took too long to answer.",
            error,
          );
        }
        throw new SafeFetchError(
          "network",
          "The connection to the store failed.",
          error,
        );
      }
      if (step.done) break;
      total += step.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new SafeFetchError(
          "too_large",
          `The response is larger than ${maxBytes} bytes.`,
        );
      }
      chunks.push(step.value);
    }
  } finally {
    deadline.signal.removeEventListener("abort", abortRead);
  }
  if (deadline.expired()) {
    throw new SafeFetchError("timeout", "The store took too long to answer.");
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}

/**
 * GETs `url` under the guard described at the top of this file. Returns the
 * final response whatever its status (the caller decides what a 404 means);
 * throws `SafeFetchError` for a refused address, too many redirects, an
 * over-size body, a timeout or a network failure.
 */
export async function safeFetch(
  url: string,
  options: SafeFetchOptions,
): Promise<SafeFetchResult> {
  // With the default transport the address check happens inside the
  // connection (pinned); a replaced `fetch` keeps the separate pre-check.
  const doFetch =
    options.fetch ?? createPinnedFetch(options.lookup ?? defaultLookup);
  const lookup = options.fetch ? options.lookup : undefined;

  const controller = new AbortController();
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    controller.abort();
  }, options.timeoutMs);
  // Fires on timeout even when a fetch ignores the abort signal.
  const timedOut = new Promise<never>((_, reject) => {
    controller.signal.addEventListener(
      "abort",
      () =>
        reject(
          new SafeFetchError("timeout", "The store took too long to answer."),
        ),
      { once: true },
    );
  });
  timedOut.catch(() => {});

  const deadline = { signal: controller.signal, expired: () => expired };

  try {
    let current = assertFetchable(url, options.allowHosts);
    for (let hop = 0; ; hop++) {
      if (lookup) await assertPublicAddress(current.hostname, lookup);
      let response: Response;
      try {
        response = await Promise.race([
          doFetch(current.toString(), {
            method: "GET",
            redirect: "manual",
            credentials: "omit",
            referrerPolicy: "no-referrer",
            signal: controller.signal,
            headers: {
              "User-Agent": USER_AGENT,
              Accept:
                options.accept ?? "text/html,application/xml;q=0.9,*/*;q=0.5",
            },
          }),
          timedOut,
        ]);
      } catch (error) {
        if (error instanceof SafeFetchError) throw error;
        if (expired) {
          throw new SafeFetchError(
            "timeout",
            "The store took too long to answer.",
            error,
          );
        }
        throw new SafeFetchError(
          "network",
          "Could not reach the store.",
          error,
        );
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel().catch(() => {});
        if (!location) {
          throw new SafeFetchError(
            "network",
            "The store sent a redirect with no destination.",
          );
        }
        if (hop >= MAX_REDIRECTS) {
          throw new SafeFetchError(
            "redirects",
            "The store redirected too many times.",
          );
        }
        let next: string;
        try {
          next = new URL(location, current).toString();
        } catch {
          throw new SafeFetchError(
            "invalid_url",
            "The store redirected to an invalid address.",
          );
        }
        current = assertFetchable(next, options.allowHosts);
        continue;
      }

      const body = await Promise.race([
        readCapped(response, options.maxBytes, deadline),
        timedOut,
      ]);
      return {
        url: current.toString(),
        status: response.status,
        contentType: response.headers.get("content-type"),
        body,
        redirects: hop,
      };
    }
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
