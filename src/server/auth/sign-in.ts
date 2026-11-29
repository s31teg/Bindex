import "server-only";
import { eq, sql } from "drizzle-orm";
import { appSettings, users } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { getEnv } from "@/server/env";
import { ForbiddenError, ValidationError } from "@/server/errors";
import {
  getPublicBaseUrl,
  getSetting,
  type SettingValue,
  setSetting,
  settingDefinitions,
} from "@/server/services/settings";
import {
  type AccessCheck,
  type AccessConfig,
  type AccessFailure,
  accessConfig,
  checkAccessToken,
} from "./cloudflare-access";
import {
  cameThroughCloudflare,
  carriesAccessHeader,
  isIpLiteral,
  isLocalName,
  isSameOriginClick,
  normaliseAddress,
  requestAddresses,
} from "./request-addresses";
import {
  createSession,
  revokeOtherSessions,
  type SessionIssue,
} from "./sessions";

/**
 * Sign-in off. Bindex keeps checking who you are; it stops asking for the
 * password before it starts a session. While the setting `signInOff` is valid,
 * a browser that opens Bindex at an address the owner chose, and passes the
 * extra condition of the kind of off in force, is given an ordinary session by
 * GET /enter (src/app/enter/route.ts). Everything else (the cookie, the proxy,
 * the guards, the actor) is as for a signed-in owner.
 *
 * Two kinds of off, decided by the server's environment:
 *  - behind Cloudflare Access (BINDEX_ACCESS_TEAM_DOMAIN and BINDEX_ACCESS_AUD
 *    set): only a request with an Access token that Bindex verifies itself
 *    opens (cloudflare-access.ts);
 *  - on a home network (neither set): a request that did not come through
 *    Cloudflare opens, which is every device that can reach Bindex's port.
 *
 * The address list decides which names a session may start at, never who gets
 * in: a request names its own address. No value of any environment variable
 * turns sign-in off, and every failure ends in "sign-in needed".
 *
 * This file is the only writer of the `signInOff` setting (apart from the
 * start-up clean-up). Every write is serialised under one advisory lock.
 * Nothing caches the state: every reader asks again.
 */

export const MAX_OPEN_ADDRESSES = 20;
/** pg_advisory_xact_lock(hashtext(SIGN_IN_LOCK)) serialises every write of the row and /enter. */
export const SIGN_IN_LOCK = "bindex.sign-in";

type Source = Record<string, string | undefined>;

export type SignInMode = "access" | "network";

export type SignInState =
  | { state: "needed" }
  | { state: "forced" }
  | { state: "unknown" }
  | {
      state: "off";
      ownerId: string;
      since: Date;
      addresses: string[];
      mode: "network";
    }
  | {
      state: "off";
      ownerId: string;
      since: Date;
      addresses: string[];
      mode: "access";
      access: AccessConfig;
    }
  /** A valid row whose mode no longer matches the Access variables: nothing opens, the gates act. */
  | { state: "mismatch"; mode: SignInMode };

type OffState = Extract<SignInState, { state: "off" }>;

const MAX_LOG_PART = 300;

/** The first line of a message, a password in a postgres:// address removed, at most 300 characters. */
function firstLine(text: string): string {
  const line = text.split(/\r\n|\r|\n/, 1)[0] ?? "";
  return line
    .replace(/\b(postgres(?:ql)?:\/\/)[^\s/@]*@/gi, "$1***@")
    .slice(0, MAX_LOG_PART);
}

/**
 * What to log about an error: the first line of its message and, when it has
 * one, the first line of its cause's message ("Failed query: insert ...:
 * permission denied for table sessions"). Never more: the driver's message
 * goes on to list the query's parameters, which can hold a session token's
 * hash and the browser's User-Agent, and a log line never prints a token, a
 * hash of one or a header's value. A password in a postgres:// address is
 * removed (a database error can quote the address it tried).
 */
export function logMessage(error: unknown): string {
  if (!(error instanceof Error)) return "unknown error";
  const line = firstLine(error.message);
  const cause = error.cause;
  return cause instanceof Error ? `${line}: ${firstLine(cause.message)}` : line;
}

/** True when the environment keeps sign-in on. Any non-empty value counts: no typo can open anything. */
function isForced(source: Source): boolean {
  return (source.BINDEX_SIGN_IN?.trim() ?? "") !== "";
}

/**
 * What the database and the environment say. Needed unless the environment
 * forces it, or a valid `signInOff` row names the one account and its mode
 * still matches the Access variables. A read that throws is "unknown".
 */
export async function getSignInState(
  db: Database,
  source: Source = process.env,
): Promise<SignInState> {
  if (isForced(source)) return { state: "forced" };
  try {
    const row = await getSetting(db, "signInOff");
    if (!row) return { state: "needed" };
    const owners = await db.select({ id: users.id }).from(users).limit(2);
    if (owners.length !== 1 || owners[0]?.id !== row.ownerId) {
      return { state: "needed" };
    }
    const config = accessConfig(source);
    if (row.mode === "network") {
      if (config !== null) return { state: "mismatch", mode: "network" };
      return {
        state: "off",
        mode: "network",
        ownerId: row.ownerId,
        since: new Date(row.since),
        addresses: row.addresses,
      };
    }
    if (
      config === null ||
      config === "invalid" ||
      config.teamDomain !== row.access.teamDomain ||
      config.aud !== row.access.aud
    ) {
      return { state: "mismatch", mode: "access" };
    }
    return {
      state: "off",
      mode: "access",
      ownerId: row.ownerId,
      since: new Date(row.since),
      addresses: row.addresses,
      access: row.access,
    };
  } catch (error) {
    console.error(
      "[bindex] Could not read the sign-in setting, so nothing opens without a password:",
      logMessage(error),
    );
    return { state: "unknown" };
  }
}

/**
 * "off", "mismatch" or "unknown": the gates that protect something while off
 * act (sessions from the off period may still exist).
 */
export function gatesAct(state: SignInState): boolean {
  return (
    state.state === "off" ||
    state.state === "mismatch" ||
    state.state === "unknown"
  );
}

// --- Deciding whether a request opens ------------------------------------------

export type OpenDecision =
  | { open: true; ownerId: string }
  /** Not off: needed, forced, unclaimed or unknown. */
  | { open: false; reason: "needed" }
  | { open: false; reason: "access-changed" }
  | { open: false; reason: "through-cloudflare" }
  | { open: false; reason: "no-access-token"; check: AccessFailure }
  | { open: false; reason: "new-address"; address: string };

export type SignInDeps = {
  verifyAccess?: (
    headers: Headers,
    config: AccessConfig,
  ) => Promise<AccessCheck>;
  source?: Source;
};

const verifier = (deps: SignInDeps | undefined) =>
  deps?.verifyAccess ??
  ((headers: Headers, config: AccessConfig) =>
    checkAccessToken(headers, config));

/** Shared by /enter, /login and the Account page, so they can never disagree. */
export async function decideOpen(
  db: Database,
  headers: Headers,
  deps: SignInDeps = {},
): Promise<OpenDecision> {
  return decideFor(await getSignInState(db, deps.source), headers, deps);
}

async function decideFor(
  state: SignInState,
  headers: Headers,
  deps: SignInDeps,
): Promise<OpenDecision> {
  if (state.state === "mismatch") {
    return { open: false, reason: "access-changed" };
  }
  if (state.state !== "off") return { open: false, reason: "needed" };
  if (state.mode === "network" && cameThroughCloudflare(headers)) {
    return { open: false, reason: "through-cloudflare" };
  }
  const addresses = requestAddresses(headers);
  if (addresses === null) {
    return { open: false, reason: "new-address", address: "this address" };
  }
  const unlisted = addresses.find(
    (address) => !state.addresses.includes(address),
  );
  if (unlisted !== undefined) {
    return { open: false, reason: "new-address", address: unlisted };
  }
  if (state.mode === "access") {
    const check = await verifier(deps)(headers, state.access);
    if (!check.ok) {
      return { open: false, reason: "no-access-token", check: check.failure };
    }
  }
  return { open: true, ownerId: state.ownerId };
}

/** Takes the sign-in lock for the rest of this transaction. */
async function lock(tx: Database): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${SIGN_IN_LOCK}))`,
  );
}

/**
 * Starts a session for the owner without a password, or returns null when it
 * should not open (any more). Decides again under the lock, so it can never
 * open on an address that is being forgotten or after sign-in was turned on.
 */
export async function openSessionWithoutPassword(
  db: Database,
  input: { headers: Headers; userAgent: string | null; now?: Date },
  deps: SignInDeps = {},
): Promise<SessionIssue | null> {
  return db.transaction(async (tx) => {
    await lock(tx);
    const decision = await decideOpen(tx, input.headers, deps);
    if (!decision.open) return null;
    return createSession(tx, decision.ownerId, {
      userAgent: input.userAgent,
      now: input.now,
    });
  });
}

// --- What the Account page may offer --------------------------------------------

export type AddressCandidate = {
  address: string;
  thisPage: boolean;
  labelAddress: boolean;
  /** local: localhost, a loopback literal, or a single-label name. */
  kind: "name" | "ip" | "local";
  /** The default state of its box in the turn-off dialog. */
  ticked: boolean;
};

async function labelHost(db: Database): Promise<string | null> {
  let base: string | null;
  try {
    let env: { PUBLIC_BASE_URL?: string | undefined };
    try {
      env = getEnv();
    } catch {
      env = {};
    }
    base = await getPublicBaseUrl(db, env);
  } catch {
    return null;
  }
  if (!base) return null;
  try {
    return normaliseAddress(new URL(base).host);
  } catch {
    return null;
  }
}

/** The boxes the turn-off dialog shows: this request's addresses, then the label address's host, deduplicated. */
export async function addressCandidates(
  db: Database,
  headers: Headers,
): Promise<AddressCandidate[]> {
  const here = requestAddresses(headers) ?? [];
  const label = await labelHost(db);
  const all = [...here];
  if (label !== null && !all.includes(label)) all.push(label);
  return all.map((address) => {
    const thisPage = here.includes(address);
    const labelAddress = address === label;
    const kind = isLocalName(address)
      ? "local"
      : isIpLiteral(address)
        ? "ip"
        : "name";
    return {
      address,
      thisPage,
      labelAddress,
      kind,
      ticked:
        (thisPage && kind !== "local") || (labelAddress && kind === "name"),
    };
  });
}

export type TurnOffOffer =
  | { offer: "access"; teamDomain: string }
  | { offer: "network" }
  | {
      offer: "none";
      why:
        | "through-cloudflare"
        | "access-needs-tunnel"
        | "access-invalid"
        | "forced";
    };

/** What the Account page may offer for turning off, from the environment and this request. Fetches nothing. */
export function turnOffOffer(
  headers: Headers,
  source: Source = process.env,
): TurnOffOffer {
  if (isForced(source)) return { offer: "none", why: "forced" };
  const config = accessConfig(source);
  if (config === "invalid") return { offer: "none", why: "access-invalid" };
  if (config !== null) {
    return carriesAccessHeader(headers)
      ? { offer: "access", teamDomain: config.teamDomain }
      : { offer: "none", why: "access-needs-tunnel" };
  }
  return cameThroughCloudflare(headers)
    ? { offer: "none", why: "through-cloudflare" }
    : { offer: "network" };
}

// --- Writing the row --------------------------------------------------------------

const THROUGH_CLOUDFLARE_MESSAGE =
  "This page came through Cloudflare, and Bindex is not set up to check Cloudflare Access's token, so sign-in stays on. Set BINDEX_ACCESS_TEAM_DOMAIN and BINDEX_ACCESS_AUD and restart Bindex, or turn sign-in off from a device at home.";
const NO_TOKEN_MESSAGE =
  "This page did not carry a valid Cloudflare Access token, so sign-in stays on. Open Settings > Account through Cloudflare Access and try again.";
const FORCED_MESSAGE = "This server is set to always need sign-in.";
const NOT_OFF_MESSAGE = "Sign-in is not off.";

function fieldError(path: string, message: string): ValidationError {
  return new ValidationError(message, {
    details: { issues: [{ path, message }] },
  });
}

async function readSingleOwner(tx: Database): Promise<string | null> {
  const owners = await tx.select({ id: users.id }).from(users).limit(2);
  return owners.length === 1 ? (owners[0]?.id ?? null) : null;
}

export async function turnSignInOff(
  db: Database,
  input: {
    ownerId: string;
    headers: Headers;
    chosen: string[];
    now?: Date;
    /** The caller's own session, which stays; none given means none stays. */
    keepSessionId?: string | null;
  },
  deps: SignInDeps = {},
): Promise<{ addresses: string[]; mode: SignInMode }> {
  const source = deps.source ?? process.env;
  return db.transaction(async (tx) => {
    await lock(tx);
    if (isForced(source)) {
      throw new ForbiddenError(FORCED_MESSAGE, {
        details: { signInForced: true },
      });
    }
    const state = await getSignInState(tx, source);
    if (state.state === "off") {
      return { addresses: state.addresses, mode: state.mode };
    }
    const offer = turnOffOffer(input.headers, source);
    if (offer.offer === "none") {
      throw fieldError(
        "addresses",
        offer.why === "through-cloudflare"
          ? THROUGH_CLOUDFLARE_MESSAGE
          : offer.why === "access-needs-tunnel"
            ? NO_TOKEN_MESSAGE
            : offer.why === "forced"
              ? FORCED_MESSAGE
              : "Bindex's Cloudflare Access settings are not valid, so sign-in stays on.",
      );
    }
    let access: AccessConfig | null = null;
    if (offer.offer === "access") {
      const config = accessConfig(source);
      if (config === null || config === "invalid") {
        throw fieldError("addresses", NO_TOKEN_MESSAGE);
      }
      const check = await verifier(deps)(input.headers, config);
      if (!check.ok) throw fieldError("addresses", NO_TOKEN_MESSAGE);
      access = config;
    }
    const candidates = await addressCandidates(tx, input.headers);
    const chosen = [...new Set(input.chosen)];
    if (
      chosen.length === 0 ||
      chosen.length > MAX_OPEN_ADDRESSES ||
      !chosen.every((address) =>
        candidates.some((candidate) => candidate.address === address),
      )
    ) {
      throw fieldError("addresses", "Choose at least one address.");
    }
    if ((await readSingleOwner(tx)) !== input.ownerId) {
      throw new ForbiddenError(
        "Sign-in can only be turned off for the one account.",
      );
    }
    // A mismatched row is the end of an off period whose sessions may still be
    // alive (any device that could reach a home-network Bindex could have one).
    // Turning sign-in on revokes them; so does overwriting that row here, or
    // they would carry over into the new off period.
    if (state.state === "mismatch") {
      await revokeOtherSessions(tx, input.ownerId, input.keepSessionId ?? null);
    }
    const since = (input.now ?? new Date()).toISOString();
    if (access) {
      await setSetting(tx, "signInOff", {
        mode: "access",
        since,
        ownerId: input.ownerId,
        addresses: chosen,
        access,
      });
      return { addresses: chosen, mode: "access" };
    }
    await setSetting(tx, "signInOff", {
      mode: "network",
      since,
      ownerId: input.ownerId,
      addresses: chosen,
    });
    return { addresses: chosen, mode: "network" };
  });
}

/** Does the row's mode still match the Access variables? */
function rowMatches(row: SettingValue<"signInOff">, source: Source): boolean {
  const config = accessConfig(source);
  if (row.mode === "network") return config === null;
  return (
    config !== null &&
    config !== "invalid" &&
    config.teamDomain === row.access.teamDomain &&
    config.aud === row.access.aud
  );
}

/**
 * Turns sign-in on: deletes the raw row (valid or not, so a later release that
 * relaxes the schema cannot bring an old "off" back) and signs out every other
 * session. `keepSessionId` null keeps none (the command line).
 */
export async function turnSignInOn(
  db: Database,
  input: { keepSessionId: string | null; now?: Date; source?: Source },
): Promise<{ revokedSessions: number; wasOff: boolean; cleared: boolean }> {
  const source = input.source ?? process.env;
  return db.transaction(async (tx) => {
    await lock(tx);
    const deleted = await tx
      .delete(appSettings)
      .where(eq(appSettings.key, "signInOff"))
      .returning({ value: appSettings.value });
    const row = deleted[0];
    if (!row) return { revokedSessions: 0, wasOff: false, cleared: false };
    const parsed = settingDefinitions.signInOff.safeParse(row.value);
    const wasOff = parsed.success && rowMatches(parsed.data, source);
    let revokedSessions = 0;
    const owners = await tx.select({ id: users.id }).from(users);
    for (const owner of owners) {
      revokedSessions += await revokeOtherSessions(
        tx,
        owner.id,
        input.keepSessionId,
      );
    }
    return { revokedSessions, wasOff, cleared: true };
  });
}

/** Under the lock: the stored row when sign-in is off (and not mismatched), else a refusal. */
async function requireOff(
  tx: Database,
  source: Source,
): Promise<{ state: OffState; row: SettingValue<"signInOff"> }> {
  const state = await getSignInState(tx, source);
  if (state.state !== "off") throw new ValidationError(NOT_OFF_MESSAGE);
  const row = await getSetting(tx, "signInOff");
  if (!row) throw new ValidationError(NOT_OFF_MESSAGE);
  return { state, row };
}

function store(
  tx: Database,
  row: SettingValue<"signInOff">,
  addresses: string[],
) {
  return setSetting(tx, "signInOff", { ...row, addresses });
}

/** Adds this request's addresses to the list. Behind Access the request must carry a valid token. */
export async function addOpenAddresses(
  db: Database,
  input: { headers: Headers },
  deps: SignInDeps = {},
): Promise<{ addresses: string[] }> {
  const source = deps.source ?? process.env;
  return db.transaction(async (tx) => {
    await lock(tx);
    const { state, row } = await requireOff(tx, source);
    if (state.mode === "network" && cameThroughCloudflare(input.headers)) {
      throw fieldError("addresses", THROUGH_CLOUDFLARE_MESSAGE);
    }
    if (state.mode === "access") {
      const check = await verifier(deps)(input.headers, state.access);
      if (!check.ok) throw fieldError("addresses", NO_TOKEN_MESSAGE);
    }
    const here = requestAddresses(input.headers);
    if (here === null) {
      throw new ValidationError("This address cannot be added.");
    }
    const next = [...state.addresses];
    for (const address of here) if (!next.includes(address)) next.push(address);
    if (next.length > MAX_OPEN_ADDRESSES) {
      throw new ValidationError("This list is full: forget an address first.");
    }
    if (next.length !== state.addresses.length) await store(tx, row, next);
    return { addresses: next };
  });
}

/** Removes an address from the list. Revokes nothing: sessions carry no address. */
export async function forgetOpenAddress(
  db: Database,
  input: { address: string; source?: Source },
): Promise<{ addresses: string[] }> {
  const source = input.source ?? process.env;
  return db.transaction(async (tx) => {
    await lock(tx);
    const { state, row } = await requireOff(tx, source);
    const next = state.addresses.filter((address) => address !== input.address);
    if (next.length !== state.addresses.length) await store(tx, row, next);
    return { addresses: next };
  });
}

/**
 * While the gates act (off, mismatch, unknown), true unless the request is a
 * click on a page of this Bindex: starting a stock check from a link opened
 * outside Bindex asks first. Reads nothing for a click.
 */
export async function mustConfirmStart(
  db: Database,
  headers: Headers,
  source?: Source,
): Promise<boolean> {
  if (isSameOriginClick(headers)) return false;
  return gatesAct(await getSignInState(db, source));
}
