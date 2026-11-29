import "server-only";
import { createPublicKey, type KeyObject, verify } from "node:crypto";
import { z } from "zod";
import { type FetchLike, safeFetch } from "@/server/services/store/safe-fetch";

/**
 * The Cloudflare Access token, checked by Bindex itself.
 *
 * Cloudflare Access adds `Cf-Access-Jwt-Assertion` to every request it lets
 * through to the origin: a JSON Web Token signed with RS256 by the team's
 * key. Bindex verifies it as Cloudflare's documentation for origin validation
 * ("Validate JWTs") describes: the signature against the team's published
 * keys, `iss` the team domain, `aud` holding the application's Audience tag,
 * `exp` in the future and `nbf` not. The header is read, never the
 * `CF_Authorization` cookie. Nothing here was observed through a real tunnel;
 * the claims and the key address are from Cloudflare's documentation.
 *
 * Every failure means "not opened": an unreadable token, a key address that
 * does not answer, a key store that is empty. Nothing in this file throws to
 * its caller, and it imports nothing from env.ts (env.ts imports it).
 *
 * The keys are fetched from `https://<team domain>/cdn-cgi/access/certs`
 * through the guarded fetch of the supplier store (safe-fetch.ts), allowing
 * only the team's own host, and only when sign-in is off behind Access or the
 * owner presses a button that needs the token checked.
 */

export type AccessConfig = { teamDomain: string; aud: string };

const TEAM_DOMAIN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/;
const AUD = /^[0-9a-f]{64}$/;

/** "example-team.cloudflareaccess.com", also from "https://Example-Team.cloudflareaccess.com/"; null otherwise. */
export function normaliseTeamDomain(raw: string): string | null {
  let text = raw.trim().toLowerCase();
  if (text.startsWith("https://")) text = text.slice("https://".length);
  if (text.endsWith("/")) text = text.slice(0, -1);
  return TEAM_DOMAIN.test(text) ? text : null;
}

/** 64 hexadecimal characters, lower-cased; null otherwise. */
export function normaliseAud(raw: string): string | null {
  const text = raw.trim().toLowerCase();
  return AUD.test(text) ? text : null;
}

export const accessTeamDomainSchema: z.ZodType<string, string> = z
  .string()
  .refine((value) => normaliseTeamDomain(value) === value, {
    message: "Not a Cloudflare Access team domain.",
  });

export const accessAudSchema: z.ZodType<string, string> = z
  .string()
  .refine((value) => normaliseAud(value) === value, {
    message: "Not an Access application Audience tag.",
  });

/**
 * null: neither variable set (both blank count as unset); "invalid": either
 * set without a valid pair.
 */
export function accessConfig(
  source: Record<string, string | undefined> = process.env,
): AccessConfig | "invalid" | null {
  const rawTeam = source.BINDEX_ACCESS_TEAM_DOMAIN?.trim() ?? "";
  const rawAud = source.BINDEX_ACCESS_AUD?.trim() ?? "";
  if (rawTeam === "" && rawAud === "") return null;
  const teamDomain = normaliseTeamDomain(rawTeam);
  const aud = normaliseAud(rawAud);
  if (teamDomain === null || aud === null) return "invalid";
  return { teamDomain, aud };
}

export type AccessFailure =
  | "missing"
  | "malformed"
  | "algorithm"
  | "unknown-key"
  | "signature"
  | "issuer"
  | "audience"
  | "expired"
  | "not-yet-valid"
  | "keys-unavailable";

export type AccessCheck =
  | { ok: true; subject: string }
  | { ok: false; failure: AccessFailure };

const fail = (failure: AccessFailure): AccessCheck => ({ ok: false, failure });

/** Longer than any token Access issues; anything longer is refused unread. */
const MAX_TOKEN_LENGTH = 8192;
/** The leeway on exp and nbf, in seconds. */
const LEEWAY_SECONDS = 60;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

type Json = Record<string, unknown>;
type ParsedToken = {
  header: Json;
  payload: Json;
  signingInput: Buffer;
  signature: Buffer;
};

/** Strict base64url: only its alphabet, and the canonical form (no stray bits). */
function decodeBase64url(part: string): Buffer | null {
  if (!BASE64URL.test(part) || part.length % 4 === 1) return null;
  const bytes = Buffer.from(part, "base64url");
  return bytes.toString("base64url") === part ? bytes : null;
}

function decodeJsonObject(part: string): Json | null {
  const bytes = decodeBase64url(part);
  if (!bytes) return null;
  try {
    const value: unknown = JSON.parse(bytes.toString("utf8"));
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Json)
      : null;
  } catch {
    return null;
  }
}

/** Splits and decodes a token: three parts, base64url, a JSON header and payload. */
function parseToken(token: string): ParsedToken | null {
  if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signaturePart] = parts as [
    string,
    string,
    string,
  ];
  const header = decodeJsonObject(headerPart);
  const payload = decodeJsonObject(payloadPart);
  // An empty signature is how an unsigned ("alg": "none") token looks; it is
  // read, so that it is refused for its algorithm, and never verifies.
  const signature =
    signaturePart === "" ? Buffer.alloc(0) : decodeBase64url(signaturePart);
  if (!header || !payload || !signature) return null;
  return {
    header,
    payload,
    signingInput: Buffer.from(`${headerPart}.${payloadPart}`),
    signature,
  };
}

/** Everything after the key is known: signature, then the claims. */
function verifyParsed(
  parsed: ParsedToken,
  input: {
    config: AccessConfig;
    keys: ReadonlyMap<string, KeyObject>;
    now: Date;
  },
): AccessCheck {
  const { header, payload } = parsed;
  // Only RS256, whatever the header says: "none", HS256 and the rest are refused.
  if (header.alg !== "RS256") return fail("algorithm");
  const kid = header.kid;
  const key = typeof kid === "string" ? input.keys.get(kid) : undefined;
  if (!key) return fail("unknown-key");

  let signed = false;
  try {
    signed = verify("RSA-SHA256", parsed.signingInput, key, parsed.signature);
  } catch {
    signed = false;
  }
  if (!signed) return fail("signature");

  if (payload.iss !== `https://${input.config.teamDomain}`)
    return fail("issuer");

  const aud = payload.aud;
  const audiences =
    typeof aud === "string" ? [aud] : Array.isArray(aud) ? aud : [];
  if (!audiences.includes(input.config.aud)) return fail("audience");

  const nowSeconds = input.now.getTime() / 1000;
  const exp = payload.exp;
  if (typeof exp !== "number" || !Number.isFinite(exp)) return fail("expired");
  if (nowSeconds > exp + LEEWAY_SECONDS) return fail("expired");
  const nbf = payload.nbf;
  if (nbf !== undefined) {
    if (typeof nbf !== "number" || !Number.isFinite(nbf))
      return fail("malformed");
    if (nowSeconds < nbf - LEEWAY_SECONDS) return fail("not-yet-valid");
  }
  return { ok: true, subject: String(payload.sub ?? "") };
}

/** Pure: verifies one token against keys already imported. */
export function verifyAccessToken(
  token: string,
  input: {
    config: AccessConfig;
    keys: ReadonlyMap<string, KeyObject>;
    now: Date;
  },
): AccessCheck {
  const parsed = parseToken(token);
  if (!parsed) return fail("malformed");
  return verifyParsed(parsed, input);
}

const MIN_MODULUS_BITS = 2048;
const MAX_KEYS = 20;

/** Pure: the RSA keys of a certs answer ({ keys: [JWK, ...] }), by kid. */
export function importAccessKeys(body: unknown): Map<string, KeyObject> {
  const keys = new Map<string, KeyObject>();
  const list = (body as { keys?: unknown } | null)?.keys;
  if (!Array.isArray(list)) return keys;
  for (const entry of list.slice(0, MAX_KEYS)) {
    if (typeof entry !== "object" || entry === null) continue;
    const jwk = entry as Record<string, unknown>;
    if (jwk.kty !== "RSA" || typeof jwk.kid !== "string") continue;
    if (jwk.alg !== undefined && jwk.alg !== "RS256") continue;
    try {
      const key = createPublicKey({ key: jwk, format: "jwk" });
      if (key.asymmetricKeyType !== "rsa") continue;
      const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
      if (bits < MIN_MODULUS_BITS) continue;
      keys.set(jwk.kid, key);
    } catch {
      // a broken key is skipped
    }
  }
  return keys;
}

// --- The key store ------------------------------------------------------------

export type AccessKeyStore = {
  /**
   * The team's keys, for a token carrying `kid`: the cached ones when they are
   * younger than an hour and hold `kid`, otherwise freshly fetched (at most
   * once a minute). Null when no usable keys can be had.
   */
  keys(
    config: AccessConfig,
    kid: string,
  ): Promise<ReadonlyMap<string, KeyObject> | null>;
};

const KEY_LIFETIME_MS = 60 * 60 * 1000;
const FETCH_INTERVAL_MS = 60 * 1000;
const LOG_INTERVAL_MS = 60 * 1000;

type TeamState = {
  keys: Map<string, KeyObject> | null;
  storedAt: number;
  lastAttempt: number | null;
  inflight: Promise<ReadonlyMap<string, KeyObject> | null> | null;
};

export function createAccessKeyStore(
  options: {
    fetch?: FetchLike;
    now?: () => Date;
    log?: (line: string) => void;
  } = {},
): AccessKeyStore {
  const clock = options.now ?? (() => new Date());
  const log = options.log ?? ((line: string) => console.warn(line));
  const teams = new Map<string, TeamState>();
  let lastLogged = Number.NEGATIVE_INFINITY;

  const report = (teamDomain: string, reason: string) => {
    const at = clock().getTime();
    if (at - lastLogged < LOG_INTERVAL_MS) return;
    lastLogged = at;
    log(
      `[bindex] Could not fetch Cloudflare Access's signing keys from ${teamDomain}, so Bindex asks for the password: ${reason}`,
    );
  };

  async function fetchKeys(
    config: AccessConfig,
    state: TeamState,
  ): Promise<ReadonlyMap<string, KeyObject> | null> {
    try {
      const result = await safeFetch(
        `https://${config.teamDomain}/cdn-cgi/access/certs`,
        {
          allowHosts: [config.teamDomain],
          maxBytes: 65_536,
          timeoutMs: 5_000,
          accept: "application/json",
          fetch: options.fetch,
        },
      );
      if (result.status !== 200) {
        report(config.teamDomain, `the answer was status ${result.status}`);
        return null;
      }
      let body: unknown;
      try {
        body = JSON.parse(result.body);
      } catch {
        report(config.teamDomain, "the answer was not JSON");
        return null;
      }
      const keys = importAccessKeys(body);
      if (keys.size === 0) {
        report(config.teamDomain, "the answer held no usable key");
        return null;
      }
      state.keys = keys;
      state.storedAt = clock().getTime();
      return keys;
    } catch (error) {
      report(
        config.teamDomain,
        error instanceof Error ? error.message : "unknown error",
      );
      return null;
    }
  }

  return {
    async keys(config, kid) {
      let state = teams.get(config.teamDomain);
      if (!state) {
        state = { keys: null, storedAt: 0, lastAttempt: null, inflight: null };
        teams.set(config.teamDomain, state);
      }
      const now = clock().getTime();
      const cached =
        state.keys && now - state.storedAt < KEY_LIFETIME_MS
          ? state.keys
          : null;
      if (cached?.has(kid)) return cached;
      if (state.inflight) return state.inflight;
      if (
        state.lastAttempt !== null &&
        now - state.lastAttempt < FETCH_INTERVAL_MS
      ) {
        return cached;
      }
      state.lastAttempt = now;
      const current = state;
      current.inflight = fetchKeys(config, current).finally(() => {
        current.inflight = null;
      });
      return current.inflight;
    },
  };
}

const globalForStore = globalThis as typeof globalThis & {
  __bindexAccessKeyStore?: AccessKeyStore;
};

/** The process-wide store, on globalThis like the sign-in limiter, so every bundle shares it. */
export function getAccessKeyStore(): AccessKeyStore {
  globalForStore.__bindexAccessKeyStore ??= createAccessKeyStore();
  return globalForStore.__bindexAccessKeyStore;
}

/**
 * Reads Cf-Access-Jwt-Assertion and verifies it against the team's keys; any
 * failure is { ok: false }. Never throws.
 */
export async function checkAccessToken(
  headers: { get(name: string): string | null },
  config: AccessConfig,
  options: { store?: AccessKeyStore; now?: Date } = {},
): Promise<AccessCheck> {
  try {
    const token = (headers.get("cf-access-jwt-assertion") ?? "").trim();
    if (token === "") return fail("missing");
    const parsed = parseToken(token);
    if (!parsed) return fail("malformed");
    // Cheap refusals first: nothing is fetched for a token that cannot pass.
    if (parsed.header.alg !== "RS256") return fail("algorithm");
    const kid = parsed.header.kid;
    if (typeof kid !== "string" || kid === "") return fail("unknown-key");
    const store = options.store ?? getAccessKeyStore();
    const keys = await store.keys(config, kid);
    if (!keys) return fail("keys-unavailable");
    return verifyParsed(parsed, {
      config,
      keys,
      now: options.now ?? new Date(),
    });
  } catch {
    return fail("keys-unavailable");
  }
}
