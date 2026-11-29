import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appSettings, sessions } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { ForbiddenError, ValidationError } from "@/server/errors";
import { getSetting, setSetting } from "@/server/services/settings";
import { AUD, OTHER_AUD, TEAM } from "../../../test/helpers/access";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeUser } from "../../../test/helpers/factories";
import {
  ACCESS_ENV,
  accessRow,
  networkRow,
  OPEN_HOST,
  writeSignInRow,
} from "../../../test/helpers/sign-in";
import { createSession, validateSession } from "./sessions";
import {
  addOpenAddresses,
  addressCandidates,
  decideOpen,
  forgetOpenAddress,
  gatesAct,
  getSignInState,
  logMessage,
  mustConfirmStart,
  openSessionWithoutPassword,
  type SignInDeps,
  type SignInState,
  turnOffOffer,
  turnSignInOff,
  turnSignInOn,
} from "./sign-in";

const t = setupTestDb();
beforeEach(async () => {
  await resetData(t.db);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const NONE: Record<string, string | undefined> = {};
const hdrs = (init: Record<string, string>) => new Headers(init);
const at = (host: string, extra: Record<string, string> = {}) =>
  hdrs({ host, ...extra });
const sessionCount = async () =>
  (await t.db.select({ id: sessions.id }).from(sessions)).length;

async function owner() {
  return makeUser(t.db);
}

const verifyOk: NonNullable<SignInDeps["verifyAccess"]> = async () => ({
  ok: true,
  subject: "s",
});
const verifyBad =
  (
    failure: "missing" | "signature" = "signature",
  ): NonNullable<SignInDeps["verifyAccess"]> =>
  async () => ({ ok: false, failure });

describe("getSignInState", () => {
  it("is needed on a fresh database", async () => {
    expect(await getSignInState(t.db, NONE)).toEqual({ state: "needed" });
    await owner();
    expect(await getSignInState(t.db, NONE)).toEqual({ state: "needed" });
  });

  it("is off for a valid network row and one account", async () => {
    const user = await owner();
    await writeSignInRow(t.db, networkRow(user.id, [OPEN_HOST, "192.0.2.10"]));
    expect(await getSignInState(t.db, NONE)).toEqual({
      state: "off",
      mode: "network",
      ownerId: user.id,
      since: new Date("2026-11-29T10:00:00.000Z"),
      addresses: [OPEN_HOST, "192.0.2.10"],
    });
  });

  it("is off for a valid access row whose team and audience match", async () => {
    const user = await owner();
    await writeSignInRow(t.db, accessRow(user.id));
    expect(await getSignInState(t.db, ACCESS_ENV)).toMatchObject({
      state: "off",
      mode: "access",
      access: { teamDomain: TEAM, aud: AUD },
    });
  });

  it('is needed for an unparsable row ({"since":5}) and other invalid rows', async () => {
    const user = await owner();
    for (const value of [
      { since: 5 },
      { mode: "network", since: "yesterday", ownerId: user.id, addresses: [] },
      { ...networkRow(user.id), extra: true },
      { ...networkRow(user.id), addresses: ["Bindex.Example.com"] },
      { ...networkRow(user.id), access: { teamDomain: TEAM, aud: AUD } },
      { ...accessRow(user.id), access: undefined },
      "off",
      [],
    ]) {
      await writeSignInRow(t.db, value as Record<string, unknown>);
      expect(await getSignInState(t.db, NONE), JSON.stringify(value)).toEqual({
        state: "needed",
      });
    }
  });

  it("is needed when ownerId is not the account", async () => {
    await owner();
    await writeSignInRow(
      t.db,
      networkRow("00000000-0000-4000-8000-000000000001"),
    );
    expect(await getSignInState(t.db, NONE)).toEqual({ state: "needed" });
  });

  it("is needed with two users and with none", async () => {
    const first = await owner();
    await writeSignInRow(t.db, networkRow(first.id));
    await owner();
    expect(await getSignInState(t.db, NONE)).toEqual({ state: "needed" });
    await resetData(t.db);
    await writeSignInRow(t.db, networkRow(first.id));
    expect(await getSignInState(t.db, NONE)).toEqual({ state: "needed" });
  });

  it("is unknown when the database throws, and logs without a value", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      select: () => {
        throw new Error("the database is down");
      },
    } as unknown as Database;
    expect(await getSignInState(broken, NONE)).toEqual({ state: "unknown" });
    expect(log).toHaveBeenCalledWith(
      "[bindex] Could not read the sign-in setting, so nothing opens without a password:",
      "the database is down",
    );
  });

  it("logs a driver-shaped error as its first line and its cause, with no parameter", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      select: () => {
        throw new Error(
          'Failed query: select "id" from "users"\nparams: Mozilla/5.0 (X11),deadbeefhash',
          { cause: new Error("connection terminated") },
        );
      },
    } as unknown as Database;
    expect(await getSignInState(broken, NONE)).toEqual({ state: "unknown" });
    expect(log).toHaveBeenCalledWith(
      "[bindex] Could not read the sign-in setting, so nothing opens without a password:",
      'Failed query: select "id" from "users": connection terminated',
    );
  });

  it("is a mismatch for a network row with the Access pair set, with one variable set, or with an invalid pair", async () => {
    const user = await owner();
    await writeSignInRow(t.db, networkRow(user.id));
    for (const source of [
      ACCESS_ENV,
      { BINDEX_ACCESS_TEAM_DOMAIN: TEAM },
      { BINDEX_ACCESS_AUD: AUD },
      { BINDEX_ACCESS_TEAM_DOMAIN: "example.com", BINDEX_ACCESS_AUD: "x" },
    ]) {
      expect(await getSignInState(t.db, source)).toEqual({
        state: "mismatch",
        mode: "network",
      });
    }
  });

  it("is a mismatch for an access row with the variables removed, or another team or audience", async () => {
    const user = await owner();
    await writeSignInRow(t.db, accessRow(user.id));
    for (const source of [
      NONE,
      { BINDEX_ACCESS_TEAM_DOMAIN: TEAM },
      { ...ACCESS_ENV, BINDEX_ACCESS_AUD: OTHER_AUD },
      {
        ...ACCESS_ENV,
        BINDEX_ACCESS_TEAM_DOMAIN: "other-team.cloudflareaccess.com",
      },
      { BINDEX_ACCESS_TEAM_DOMAIN: "bad", BINDEX_ACCESS_AUD: AUD },
    ]) {
      expect(await getSignInState(t.db, source)).toEqual({
        state: "mismatch",
        mode: "access",
      });
    }
  });

  it("is forced for always, true, never and any non-empty value, row or no row; a blank counts as unset", async () => {
    const user = await owner();
    for (const row of [false, true]) {
      if (row) await writeSignInRow(t.db, networkRow(user.id));
      for (const value of ["always", "true", "never", "0", "x", " yes "]) {
        expect(
          await getSignInState(t.db, { BINDEX_SIGN_IN: value }),
          value,
        ).toEqual({ state: "forced" });
      }
    }
    expect(await getSignInState(t.db, { BINDEX_SIGN_IN: "  " })).toMatchObject({
      state: "off",
    });
  });

  it("never reads the database when forced", async () => {
    const broken = {
      select: () => {
        throw new Error("must not be read");
      },
    } as unknown as Database;
    expect(await getSignInState(broken, { BINDEX_SIGN_IN: "always" })).toEqual({
      state: "forced",
    });
  });
});

describe("logMessage", () => {
  const driverMessage =
    'Failed query: insert into "sessions" ("id", "user_id", "token_hash", "created_at", "last_seen_at", "expires_at", "user_agent") values (default, $1, $2, $3, $4, $5, $6) returning "id"\nparams: 5b0c0f4e-0000-4000-8000-000000000001,10b51a91c0ffee,2026-11-29T10:00:00.000Z,2026-11-29T10:00:00.000Z,2027-02-27T10:00:00.000Z,Mozilla/5.0 (Macintosh) HeadlessChrome/158.0.0.0';

  it("holds the query and the cause, and never the parameters, the hash or the browser", () => {
    const line = logMessage(
      new Error(driverMessage, {
        cause: new Error("permission denied for table sessions"),
      }),
    );
    expect(line).toMatch(/^Failed query: insert into "sessions" \(/);
    expect(line).toMatch(/: permission denied for table sessions$/);
    expect(line).not.toContain("params");
    expect(line).not.toContain("10b51a91c0ffee");
    expect(line).not.toContain("Mozilla");
    expect(line).not.toContain("\n");
  });

  it("cuts each part at the first line break and at 300 characters", () => {
    expect(logMessage(new Error("one\r\ntwo"))).toBe("one");
    expect(logMessage(new Error("one\rtwo"))).toBe("one");
    const long = logMessage(
      new Error("a".repeat(500), { cause: new Error(`${"b".repeat(500)}\nx`) }),
    );
    expect(long).toBe(`${"a".repeat(300)}: ${"b".repeat(300)}`);
  });

  it("ignores a cause that is not an Error, and says so for a thrown value that is no Error", () => {
    expect(
      logMessage(new Error("boom", { cause: "text with params: 1" })),
    ).toBe("boom");
    expect(logMessage("a string")).toBe("unknown error");
    expect(logMessage(undefined)).toBe("unknown error");
  });

  it("removes a password from a postgres:// address, in the message and in the cause", () => {
    const line = logMessage(
      new Error("connect to postgres://bindex:s3cret@192.0.2.10:5432/bindex", {
        cause: new Error(
          "could not reach postgresql://u:hunter2@192.0.2.10/db",
        ),
      }),
    );
    expect(line).toContain("postgres://***@192.0.2.10");
    expect(line).toContain("postgresql://***@192.0.2.10");
    expect(line).not.toContain("s3cret");
    expect(line).not.toContain("hunter2");
  });

  it("a real failing query on the test database: the logged text holds the cause and not the parameter", async () => {
    const marker = "param-marker-4f9d2c-Mozilla/5.0";
    let caught: unknown;
    try {
      await t.db.insert(sessions).values({
        userId: "00000000-0000-4000-8000-0000000000aa",
        tokenHash: "hash-marker-77c1e0",
        expiresAt: new Date(),
        userAgent: marker,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    // The driver's own message does print the parameters, which is the reason for logMessage.
    expect((caught as Error).message).toContain(marker);
    const line = logMessage(caught);
    expect(line).toContain("Failed query");
    expect(line).not.toContain(marker);
    expect(line).not.toContain("hash-marker-77c1e0");
    expect(line).not.toContain("params");
    expect(line).toMatch(/foreign key|violates/);
  });
});

describe("gatesAct", () => {
  it("is true for off, mismatch and unknown, false for needed and forced", () => {
    const off: SignInState = {
      state: "off",
      mode: "network",
      ownerId: "x",
      since: new Date(),
      addresses: [],
    };
    expect(gatesAct(off)).toBe(true);
    expect(gatesAct({ state: "mismatch", mode: "access" })).toBe(true);
    expect(gatesAct({ state: "unknown" })).toBe(true);
    expect(gatesAct({ state: "needed" })).toBe(false);
    expect(gatesAct({ state: "forced" })).toBe(false);
  });
});

describe("decideOpen: a home network", () => {
  let ownerId: string;
  beforeEach(async () => {
    ownerId = (await owner()).id;
    await writeSignInRow(t.db, networkRow(ownerId));
  });
  const decide = (headers: Headers, deps: SignInDeps = {}) =>
    decideOpen(t.db, headers, { source: NONE, ...deps });

  it("opens for a listed Host with no Cf-Ray (M1 pinned: the list does not keep out anything that can reach the port)", async () => {
    expect(await decide(at(OPEN_HOST))).toEqual({ open: true, ownerId });
    expect(await decide(at(`${OPEN_HOST.toUpperCase()}.:3060`))).toEqual({
      open: true,
      ownerId,
    });
  });

  it("refuses an unlisted Host, naming it", async () => {
    expect(await decide(at("evil.example"))).toEqual({
      open: false,
      reason: "new-address",
      address: "evil.example",
    });
    for (const name of ["localhost", "127.0.0.1", "[::1]"]) {
      expect(await decide(at(name)), name).toMatchObject({
        open: false,
        reason: "new-address",
      });
    }
  });

  it("refuses when any X-Forwarded-Host value is unlisted", async () => {
    for (const extra of [
      { host: OPEN_HOST, "x-forwarded-host": "evil.example" },
      { host: "evil.example", "x-forwarded-host": OPEN_HOST },
      { host: OPEN_HOST, "x-forwarded-host": `${OPEN_HOST}, evil.example` },
    ]) {
      expect(await decide(hdrs(extra))).toMatchObject({
        open: false,
        reason: "new-address",
        address: "evil.example",
      });
    }
  });

  it("refuses a request that names no usable address, as 'this address'", async () => {
    expect(await decide(hdrs({}))).toEqual({
      open: false,
      reason: "new-address",
      address: "this address",
    });
    expect(await decide(at("bad host"))).toMatchObject({
      reason: "new-address",
      address: "this address",
    });
  });

  it("refuses Cf-Ray, with or without an Access header", async () => {
    expect(await decide(at(OPEN_HOST, { "cf-ray": "x" }))).toEqual({
      open: false,
      reason: "through-cloudflare",
    });
    expect(
      await decide(
        at(OPEN_HOST, { "cf-ray": "x", "cf-access-jwt-assertion": "y" }),
      ),
    ).toEqual({ open: false, reason: "through-cloudflare" });
  });

  it("never verifies an Access token on a home network", async () => {
    const verifyAccess = vi.fn(verifyOk);
    await decide(at(OPEN_HOST, { "cf-access-jwt-assertion": "y" }), {
      verifyAccess,
    });
    expect(verifyAccess).not.toHaveBeenCalled();
  });

  it("is mismatch-closed when the Access variables appear", async () => {
    expect(
      await decideOpen(t.db, at(OPEN_HOST), { source: ACCESS_ENV }),
    ).toEqual({ open: false, reason: "access-changed" });
  });

  it("is needed when forced", async () => {
    expect(
      await decideOpen(t.db, at(OPEN_HOST), {
        source: { BINDEX_SIGN_IN: "always" },
      }),
    ).toEqual({ open: false, reason: "needed" });
  });

  it("is needed when the state cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      select: () => {
        throw new Error("down");
      },
    } as unknown as Database;
    expect(await decideOpen(broken, at(OPEN_HOST), { source: NONE })).toEqual({
      open: false,
      reason: "needed",
    });
  });
});

describe("decideOpen: behind Cloudflare Access", () => {
  let ownerId: string;
  beforeEach(async () => {
    ownerId = (await owner()).id;
    await writeSignInRow(t.db, accessRow(ownerId));
  });
  const decide = (headers: Headers, deps: SignInDeps = {}) =>
    decideOpen(t.db, headers, { source: ACCESS_ENV, ...deps });

  it("opens for a listed Host and a verified token, with or without Cf-Ray", async () => {
    const verifyAccess = vi.fn(verifyOk);
    expect(await decide(at(OPEN_HOST), { verifyAccess })).toEqual({
      open: true,
      ownerId,
    });
    expect(
      await decide(at(OPEN_HOST, { "cf-ray": "x" }), { verifyAccess }),
    ).toEqual({ open: true, ownerId });
    expect(verifyAccess).toHaveBeenCalledWith(expect.any(Headers), {
      teamDomain: TEAM,
      aud: AUD,
    });
  });

  it("refuses a missing or bad token, after the address check", async () => {
    expect(
      await decide(at(OPEN_HOST), { verifyAccess: verifyBad("missing") }),
    ).toEqual({ open: false, reason: "no-access-token", check: "missing" });
    expect(
      await decide(at(OPEN_HOST), { verifyAccess: verifyBad("signature") }),
    ).toEqual({ open: false, reason: "no-access-token", check: "signature" });
  });

  it("does not verify the token for an unlisted address", async () => {
    const verifyAccess = vi.fn(verifyOk);
    expect(await decide(at("evil.example"), { verifyAccess })).toEqual({
      open: false,
      reason: "new-address",
      address: "evil.example",
    });
    expect(verifyAccess).not.toHaveBeenCalled();
  });

  it("is access-changed, with no token check, when the variables changed", async () => {
    const verifyAccess = vi.fn(verifyOk);
    for (const source of [
      NONE,
      { ...ACCESS_ENV, BINDEX_ACCESS_AUD: OTHER_AUD },
    ]) {
      expect(
        await decideOpen(t.db, at(OPEN_HOST), { source, verifyAccess }),
      ).toEqual({
        open: false,
        reason: "access-changed",
      });
    }
    expect(verifyAccess).not.toHaveBeenCalled();
  });
});

describe("openSessionWithoutPassword", () => {
  it("creates one session row for the owner", async () => {
    const user = await owner();
    await writeSignInRow(t.db, networkRow(user.id));
    const issued = await openSessionWithoutPassword(
      t.db,
      { headers: at(OPEN_HOST), userAgent: "Test UA" },
      { source: NONE },
    );
    expect(issued?.userId).toBe(user.id);
    expect(await sessionCount()).toBe(1);
    const valid = await validateSession(t.db, issued?.token);
    expect(valid?.user.id).toBe(user.id);
    const [row] = await t.db.select().from(sessions);
    expect(row?.userAgent).toBe("Test UA");
  });

  it("returns null and creates nothing when the row went away", async () => {
    const user = await owner();
    await writeSignInRow(t.db, networkRow(user.id));
    await t.db.delete(appSettings).where(eq(appSettings.key, "signInOff"));
    expect(
      await openSessionWithoutPassword(
        t.db,
        { headers: at(OPEN_HOST), userAgent: null },
        { source: NONE },
      ),
    ).toBeNull();
    expect(await sessionCount()).toBe(0);
  });

  it("returns null for an unlisted address and for Cf-Ray", async () => {
    const user = await owner();
    await writeSignInRow(t.db, networkRow(user.id));
    for (const headers of [
      at("evil.example"),
      at(OPEN_HOST, { "cf-ray": "1" }),
    ]) {
      expect(
        await openSessionWithoutPassword(
          t.db,
          { headers, userAgent: null },
          { source: NONE },
        ),
      ).toBeNull();
    }
    expect(await sessionCount()).toBe(0);
  });

  it("the race: /enter and turnSignInOn at once leave only the caller's session", async () => {
    const user = await owner();
    await writeSignInRow(t.db, networkRow(user.id));
    const caller = await createSession(t.db, user.id);
    for (let round = 0; round < 4; round++) {
      await writeSignInRow(t.db, networkRow(user.id));
      await Promise.allSettled([
        openSessionWithoutPassword(
          t.db,
          { headers: at(OPEN_HOST), userAgent: null },
          { source: NONE },
        ),
        turnSignInOn(t.db, { keepSessionId: caller.sessionId, source: NONE }),
        openSessionWithoutPassword(
          t.db,
          { headers: at(OPEN_HOST), userAgent: null },
          { source: NONE },
        ),
      ]);
      const left = await t.db.select({ id: sessions.id }).from(sessions);
      expect(left.map((row) => row.id)).toEqual([caller.sessionId]);
      expect(await getSetting(t.db, "signInOff")).toBeUndefined();
    }
  });

  it("forget and /enter at once: never on a half-written row", async () => {
    const user = await owner();
    await writeSignInRow(
      t.db,
      networkRow(user.id, [OPEN_HOST, "bindex.local"]),
    );
    const [forgotten, opened] = await Promise.all([
      forgetOpenAddress(t.db, { address: OPEN_HOST, source: NONE }),
      openSessionWithoutPassword(
        t.db,
        { headers: at(OPEN_HOST), userAgent: null },
        { source: NONE },
      ),
    ]);
    expect(forgotten.addresses).toEqual(["bindex.local"]);
    // Either it opened before the forget or it was refused after it.
    expect(await sessionCount()).toBe(opened ? 1 : 0);
    expect(
      await openSessionWithoutPassword(
        t.db,
        { headers: at(OPEN_HOST), userAgent: null },
        { source: NONE },
      ),
    ).toBeNull();
  });
});

describe("turnOffOffer", () => {
  const offer = (init: Record<string, string>, source = NONE) =>
    turnOffOffer(hdrs(init), source);

  it("is network without variables and without Cf-Ray", () => {
    expect(offer({ host: OPEN_HOST })).toEqual({ offer: "network" });
  });

  it("is none/through-cloudflare without variables but with Cf-Ray", () => {
    expect(offer({ "cf-ray": "x" })).toEqual({
      offer: "none",
      why: "through-cloudflare",
    });
  });

  it("is access with the variables and an Access header, access-needs-tunnel without one", () => {
    expect(offer({ "cf-access-jwt-assertion": "a.b.c" }, ACCESS_ENV)).toEqual({
      offer: "access",
      teamDomain: TEAM,
    });
    expect(offer({ "cf-ray": "x" }, ACCESS_ENV)).toEqual({
      offer: "none",
      why: "access-needs-tunnel",
    });
    expect(offer({}, ACCESS_ENV)).toEqual({
      offer: "none",
      why: "access-needs-tunnel",
    });
  });

  it("is none/access-invalid for one variable or a bad pair, and none/forced when forced", () => {
    expect(offer({}, { BINDEX_ACCESS_TEAM_DOMAIN: TEAM })).toEqual({
      offer: "none",
      why: "access-invalid",
    });
    expect(offer({}, { BINDEX_SIGN_IN: "always", ...ACCESS_ENV })).toEqual({
      offer: "none",
      why: "forced",
    });
  });
});

describe("addressCandidates", () => {
  it("ticks this page's address (an IP literal included) and a dotted label host; leaves local names unticked, this page's own included, and an IP-literal label host that is not this page's", async () => {
    await setSetting(t.db, "publicBaseUrl", "https://labels.example.com");
    expect(await addressCandidates(t.db, at("192.0.2.10:3060"))).toEqual([
      {
        address: "192.0.2.10",
        thisPage: true,
        labelAddress: false,
        kind: "ip",
        ticked: true,
      },
      {
        address: "labels.example.com",
        thisPage: false,
        labelAddress: true,
        kind: "name",
        ticked: true,
      },
    ]);

    const local = await addressCandidates(t.db, at("localhost:3060"));
    expect(local[0]).toMatchObject({
      address: "localhost",
      kind: "local",
      ticked: false,
    });

    await setSetting(t.db, "publicBaseUrl", "http://192.0.2.20:3060");
    const ipLabel = await addressCandidates(t.db, at(OPEN_HOST));
    expect(ipLabel).toEqual([
      {
        address: OPEN_HOST,
        thisPage: true,
        labelAddress: false,
        kind: "name",
        ticked: true,
      },
      {
        address: "192.0.2.20",
        thisPage: false,
        labelAddress: true,
        kind: "ip",
        ticked: false,
      },
    ]);
  });

  it("merges this page and the label host when they are one, and lists every forwarded name", async () => {
    await setSetting(t.db, "publicBaseUrl", `https://${OPEN_HOST}`);
    const list = await addressCandidates(
      t.db,
      hdrs({ host: "localhost:3060", "x-forwarded-host": OPEN_HOST }),
    );
    expect(list.map((c) => c.address)).toEqual(["localhost", OPEN_HOST]);
    expect(list[1]).toMatchObject({
      thisPage: true,
      labelAddress: true,
      ticked: true,
    });
  });

  it("is empty for a request with no usable address and no label address", async () => {
    expect(await addressCandidates(t.db, hdrs({}))).toEqual([]);
  });
});

describe("turnSignInOff", () => {
  it("stores network mode and the chosen addresses, revokes nothing", async () => {
    const user = await owner();
    const other = await createSession(t.db, user.id);
    const result = await turnSignInOff(
      t.db,
      {
        ownerId: user.id,
        headers: at(OPEN_HOST),
        chosen: [OPEN_HOST],
        now: new Date("2026-11-29T10:00:00Z"),
      },
      { source: NONE },
    );
    expect(result).toEqual({ addresses: [OPEN_HOST], mode: "network" });
    expect(await getSetting(t.db, "signInOff")).toEqual({
      mode: "network",
      since: "2026-11-29T10:00:00.000Z",
      ownerId: user.id,
      addresses: [OPEN_HOST],
    });
    expect(await validateSession(t.db, other.token)).not.toBeNull();
  });

  it("stores access mode with the team and audience when the token verifies", async () => {
    const user = await owner();
    const verifyAccess = vi.fn(verifyOk);
    const result = await turnSignInOff(
      t.db,
      {
        ownerId: user.id,
        headers: at(OPEN_HOST, { "cf-access-jwt-assertion": "a.b.c" }),
        chosen: [OPEN_HOST],
      },
      { source: ACCESS_ENV, verifyAccess },
    );
    expect(result.mode).toBe("access");
    expect(await getSetting(t.db, "signInOff")).toMatchObject({
      mode: "access",
      access: { teamDomain: TEAM, aud: AUD },
    });
    expect(verifyAccess).toHaveBeenCalledTimes(1);
  });

  it("turning off over a mismatched row signs out the other sessions and keeps the caller's", async () => {
    const user = await owner();
    await writeSignInRow(t.db, networkRow(user.id, [OPEN_HOST]));
    const here = await createSession(t.db, user.id);
    const lan = await createSession(t.db, user.id);
    const result = await turnSignInOff(
      t.db,
      {
        ownerId: user.id,
        headers: at(OPEN_HOST, { "cf-access-jwt-assertion": "a.b.c" }),
        chosen: [OPEN_HOST],
        keepSessionId: here.sessionId,
      },
      { source: ACCESS_ENV, verifyAccess: verifyOk },
    );
    expect(result.mode).toBe("access");
    expect(await getSetting(t.db, "signInOff")).toMatchObject({
      mode: "access",
    });
    expect(await validateSession(t.db, here.token)).not.toBeNull();
    expect(await validateSession(t.db, lan.token)).toBeNull();
  });

  it("turning off over a mismatched row with no session to keep signs every session out", async () => {
    const user = await owner();
    await writeSignInRow(t.db, accessRow(user.id));
    const lan = await createSession(t.db, user.id);
    await turnSignInOff(
      t.db,
      { ownerId: user.id, headers: at(OPEN_HOST), chosen: [OPEN_HOST] },
      { source: NONE },
    );
    expect(await validateSession(t.db, lan.token)).toBeNull();
  });

  it("turning off when needed or already off revokes nothing", async () => {
    const user = await owner();
    const first = await createSession(t.db, user.id);
    await turnSignInOff(
      t.db,
      { ownerId: user.id, headers: at(OPEN_HOST), chosen: [OPEN_HOST] },
      { source: NONE },
    );
    expect(await validateSession(t.db, first.token)).not.toBeNull();
    await turnSignInOff(
      t.db,
      { ownerId: user.id, headers: at(OPEN_HOST), chosen: [OPEN_HOST] },
      { source: NONE },
    );
    expect(await validateSession(t.db, first.token)).not.toBeNull();
  });

  it("refuses when forced", async () => {
    const user = await owner();
    await expect(
      turnSignInOff(
        t.db,
        { ownerId: user.id, headers: at(OPEN_HOST), chosen: [OPEN_HOST] },
        { source: { BINDEX_SIGN_IN: "always" } },
      ),
    ).rejects.toMatchObject({
      message: "This server is set to always need sign-in.",
      details: { signInForced: true },
    });
    expect(await getSetting(t.db, "signInOff")).toBeUndefined();
  });

  it("refuses Cf-Ray without the variables", async () => {
    const user = await owner();
    const error = await turnSignInOff(
      t.db,
      {
        ownerId: user.id,
        headers: at(OPEN_HOST, { "cf-ray": "x" }),
        chosen: [OPEN_HOST],
      },
      { source: NONE },
    ).catch((e) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.details.issues[0].path).toBe("addresses");
    expect(error.message).toMatch(
      /^This page came through Cloudflare, and Bindex is not set up/,
    );
    expect(await getSetting(t.db, "signInOff")).toBeUndefined();
  });

  it("refuses a request without a valid token when the variables are set", async () => {
    const user = await owner();
    const noHeader = await turnSignInOff(
      t.db,
      { ownerId: user.id, headers: at(OPEN_HOST), chosen: [OPEN_HOST] },
      { source: ACCESS_ENV, verifyAccess: verifyOk },
    ).catch((e) => e);
    expect(noHeader.message).toMatch(
      /^This page did not carry a valid Cloudflare Access token/,
    );

    const forged = await turnSignInOff(
      t.db,
      {
        ownerId: user.id,
        headers: at(OPEN_HOST, { "cf-access-jwt-assertion": "forged" }),
        chosen: [OPEN_HOST],
      },
      { source: ACCESS_ENV, verifyAccess: verifyBad() },
    ).catch((e) => e);
    expect(forged.message).toMatch(
      /^This page did not carry a valid Cloudflare Access token/,
    );
    expect(forged.details.issues[0].path).toBe("addresses");
    expect(await getSetting(t.db, "signInOff")).toBeUndefined();
  });

  it("refuses no address, an address not offered, and a pile of addresses", async () => {
    const user = await owner();
    for (const chosen of [[], ["evil.example"], [OPEN_HOST, "evil.example"]]) {
      const error = await turnSignInOff(
        t.db,
        { ownerId: user.id, headers: at(OPEN_HOST), chosen },
        { source: NONE },
      ).catch((e) => e);
      expect(error, JSON.stringify(chosen)).toBeInstanceOf(ValidationError);
      expect(error.message).toBe("Choose at least one address.");
      expect(error.details.issues[0].path).toBe("addresses");
    }
    expect(await getSetting(t.db, "signInOff")).toBeUndefined();
  });

  it("refuses an owner id that is not the one account", async () => {
    await owner();
    await expect(
      turnSignInOff(
        t.db,
        {
          ownerId: "00000000-0000-4000-8000-000000000001",
          headers: at(OPEN_HOST),
          chosen: [OPEN_HOST],
        },
        { source: NONE },
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("returns the stored addresses and mode, unchanged, when already off", async () => {
    const user = await owner();
    await writeSignInRow(t.db, networkRow(user.id, ["bindex.local"]));
    expect(
      await turnSignInOff(
        t.db,
        { ownerId: user.id, headers: at(OPEN_HOST), chosen: [OPEN_HOST] },
        { source: NONE },
      ),
    ).toEqual({ addresses: ["bindex.local"], mode: "network" });
  });

  it("overwrites a mismatched row", async () => {
    const user = await owner();
    await writeSignInRow(t.db, accessRow(user.id));
    const result = await turnSignInOff(
      t.db,
      { ownerId: user.id, headers: at(OPEN_HOST), chosen: [OPEN_HOST] },
      { source: NONE },
    );
    expect(result.mode).toBe("network");
    expect(await getSignInState(t.db, NONE)).toMatchObject({
      state: "off",
      mode: "network",
    });
  });
});

describe("turnSignInOn", () => {
  it("deletes the row and revokes the others", async () => {
    const user = await owner();
    await writeSignInRow(t.db, networkRow(user.id));
    const here = await createSession(t.db, user.id);
    await createSession(t.db, user.id);
    await createSession(t.db, user.id);
    const result = await turnSignInOn(t.db, {
      keepSessionId: here.sessionId,
      source: NONE,
    });
    expect(result).toEqual({ revokedSessions: 2, wasOff: true, cleared: true });
    expect(await getSetting(t.db, "signInOff")).toBeUndefined();
    expect(await validateSession(t.db, here.token)).not.toBeNull();
    expect(await sessionCount()).toBe(1);
  });

  it("keeps none when keepSessionId is null", async () => {
    const user = await owner();
    await writeSignInRow(t.db, networkRow(user.id));
    await createSession(t.db, user.id);
    await createSession(t.db, user.id);
    expect(
      await turnSignInOn(t.db, { keepSessionId: null, source: NONE }),
    ).toMatchObject({
      revokedSessions: 2,
    });
    expect(await sessionCount()).toBe(0);
  });

  it("with no row is 0 and wasOff false, and revokes nothing", async () => {
    const user = await owner();
    await createSession(t.db, user.id);
    expect(
      await turnSignInOn(t.db, { keepSessionId: null, source: NONE }),
    ).toEqual({
      revokedSessions: 0,
      wasOff: false,
      cleared: false,
    });
    expect(await sessionCount()).toBe(1);
  });

  it("deletes an unparsable row, and says wasOff is false", async () => {
    const user = await owner();
    await writeSignInRow(t.db, { since: 5 });
    await createSession(t.db, user.id);
    expect(
      await turnSignInOn(t.db, { keepSessionId: null, source: NONE }),
    ).toEqual({
      revokedSessions: 1,
      wasOff: false,
      cleared: true,
    });
    const rows = await t.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, "signInOff"));
    expect(rows).toHaveLength(0);
  });

  it("deletes a mismatched row, and says wasOff is false", async () => {
    const user = await owner();
    await writeSignInRow(t.db, accessRow(user.id));
    expect(
      await turnSignInOn(t.db, { keepSessionId: null, source: NONE }),
    ).toMatchObject({
      wasOff: false,
      cleared: true,
    });
  });
});

describe("addOpenAddresses", () => {
  let ownerId: string;
  beforeEach(async () => {
    ownerId = (await owner()).id;
  });

  it("adds this request's addresses, once", async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
    expect(
      await addOpenAddresses(
        t.db,
        { headers: at("bindex.local") },
        { source: NONE },
      ),
    ).toEqual({ addresses: [OPEN_HOST, "bindex.local"] });
    expect(
      await addOpenAddresses(
        t.db,
        { headers: at("bindex.local") },
        { source: NONE },
      ),
    ).toEqual({ addresses: [OPEN_HOST, "bindex.local"] });
    expect(await getSetting(t.db, "signInOff")).toMatchObject({
      since: "2026-11-29T10:00:00.000Z",
      addresses: [OPEN_HOST, "bindex.local"],
    });
    expect(
      await decideOpen(t.db, at("bindex.local"), { source: NONE }),
    ).toEqual({ open: true, ownerId });
  });

  it("adds every forwarded name of the request too", async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
    const result = await addOpenAddresses(
      t.db,
      { headers: hdrs({ host: "a.local", "x-forwarded-host": "b.local" }) },
      { source: NONE },
    );
    expect(result.addresses).toEqual([OPEN_HOST, "a.local", "b.local"]);
  });

  it("caps the list at 20", async () => {
    const full = Array.from({ length: 20 }, (_, i) => `h${i}.example.com`);
    await writeSignInRow(t.db, networkRow(ownerId, full));
    await expect(
      addOpenAddresses(
        t.db,
        { headers: at("one-more.example.com") },
        { source: NONE },
      ),
    ).rejects.toMatchObject({
      message: "This list is full: forget an address first.",
    });
    // An address already on the list is not a new one.
    expect(
      (
        await addOpenAddresses(
          t.db,
          { headers: at(full[3] as string) },
          { source: NONE },
        )
      ).addresses,
    ).toHaveLength(20);
  });

  it("refuses when not off: needed, forced, mismatched", async () => {
    await expect(
      addOpenAddresses(t.db, { headers: at("bindex.local") }, { source: NONE }),
    ).rejects.toMatchObject({ message: "Sign-in is not off." });
    await writeSignInRow(t.db, networkRow(ownerId));
    await expect(
      addOpenAddresses(
        t.db,
        { headers: at("bindex.local") },
        { source: { BINDEX_SIGN_IN: "always" } },
      ),
    ).rejects.toMatchObject({ message: "Sign-in is not off." });
    await expect(
      addOpenAddresses(
        t.db,
        { headers: at("bindex.local") },
        { source: ACCESS_ENV },
      ),
    ).rejects.toMatchObject({ message: "Sign-in is not off." });
  });

  it("refuses Cf-Ray in network mode", async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
    await expect(
      addOpenAddresses(
        t.db,
        { headers: at("bindex.local", { "cf-ray": "x" }) },
        { source: NONE },
      ),
    ).rejects.toMatchObject({
      message: expect.stringMatching(/^This page came through Cloudflare/),
    });
  });

  it("refuses a bad token in access mode, and adds with a good one", async () => {
    await writeSignInRow(t.db, accessRow(ownerId));
    await expect(
      addOpenAddresses(
        t.db,
        { headers: at("two.example.com") },
        { source: ACCESS_ENV, verifyAccess: verifyBad() },
      ),
    ).rejects.toMatchObject({
      message: expect.stringMatching(
        /^This page did not carry a valid Cloudflare Access token/,
      ),
    });
    expect(
      (
        await addOpenAddresses(
          t.db,
          { headers: at("two.example.com") },
          { source: ACCESS_ENV, verifyAccess: verifyOk },
        )
      ).addresses,
    ).toEqual([OPEN_HOST, "two.example.com"]);
  });

  it("refuses a request that names no usable address", async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
    await expect(
      addOpenAddresses(t.db, { headers: hdrs({}) }, { source: NONE }),
    ).rejects.toMatchObject({ message: "This address cannot be added." });
  });

  it("two at once from two names keep both", async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
    await Promise.all([
      addOpenAddresses(
        t.db,
        { headers: at("a.example.com") },
        { source: NONE },
      ),
      addOpenAddresses(
        t.db,
        { headers: at("b.example.com") },
        { source: NONE },
      ),
    ]);
    const row = await getSetting(t.db, "signInOff");
    expect([...(row?.addresses ?? [])].sort()).toEqual(
      [OPEN_HOST, "a.example.com", "b.example.com"].sort(),
    );
  });
});

describe("forgetOpenAddress", () => {
  it("removes the address and revokes nothing", async () => {
    const user = await owner();
    await writeSignInRow(
      t.db,
      networkRow(user.id, [OPEN_HOST, "bindex.local"]),
    );
    const session = await createSession(t.db, user.id);
    expect(
      await forgetOpenAddress(t.db, { address: "bindex.local", source: NONE }),
    ).toEqual({ addresses: [OPEN_HOST] });
    expect(await validateSession(t.db, session.token)).not.toBeNull();
    expect(
      await decideOpen(t.db, at("bindex.local"), { source: NONE }),
    ).toMatchObject({ open: false, reason: "new-address" });
  });

  it("is quiet about an address that is not there, and refuses when not off", async () => {
    const user = await owner();
    await expect(
      forgetOpenAddress(t.db, { address: "x.example.com", source: NONE }),
    ).rejects.toMatchObject({ message: "Sign-in is not off." });
    await writeSignInRow(t.db, networkRow(user.id));
    expect(
      await forgetOpenAddress(t.db, { address: "x.example.com", source: NONE }),
    ).toEqual({ addresses: [OPEN_HOST] });
    await expect(
      forgetOpenAddress(t.db, {
        address: OPEN_HOST,
        source: { BINDEX_SIGN_IN: "1" },
      }),
    ).rejects.toMatchObject({ message: "Sign-in is not off." });
  });
});

describe("mustConfirmStart", () => {
  const click = hdrs({
    host: OPEN_HOST,
    referer: `https://${OPEN_HOST}/places/AB12`,
    "sec-fetch-site": "same-origin",
  });
  const outside = hdrs({ host: OPEN_HOST, "sec-fetch-site": "cross-site" });

  it("is false for a same-origin click without reading the database", async () => {
    const broken = {
      select: () => {
        throw new Error("must not be read");
      },
    } as unknown as Database;
    expect(await mustConfirmStart(broken, click, NONE)).toBe(false);
  });

  it("is true while off, mismatched or unknown, otherwise", async () => {
    const user = await owner();
    await writeSignInRow(t.db, networkRow(user.id));
    expect(await mustConfirmStart(t.db, outside, NONE)).toBe(true);
    expect(await mustConfirmStart(t.db, hdrs({ host: OPEN_HOST }), NONE)).toBe(
      true,
    );
    expect(await mustConfirmStart(t.db, outside, ACCESS_ENV)).toBe(true);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      select: () => {
        throw new Error("down");
      },
    } as unknown as Database;
    expect(await mustConfirmStart(broken, outside, NONE)).toBe(true);
  });

  it("is false while needed or forced", async () => {
    const user = await owner();
    expect(await mustConfirmStart(t.db, outside, NONE)).toBe(false);
    await writeSignInRow(t.db, networkRow(user.id));
    expect(
      await mustConfirmStart(t.db, outside, { BINDEX_SIGN_IN: "always" }),
    ).toBe(false);
  });
});

describe("nothing fetches from Cloudflare while needed", () => {
  it("never calls verifyAccess when sign-in is needed, with the Access variables set or not", async () => {
    await owner();
    const verifyAccess = vi.fn(verifyOk);
    for (const source of [NONE, ACCESS_ENV]) {
      await decideOpen(
        t.db,
        at(OPEN_HOST, { "cf-access-jwt-assertion": "a.b.c" }),
        {
          source,
          verifyAccess,
        },
      );
    }
    expect(verifyAccess).not.toHaveBeenCalled();
  });
});
