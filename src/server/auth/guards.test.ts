import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RETURN_TO_HEADER, SESSION_COOKIE_NAME } from "@/lib/auth-paths";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeUser } from "../../../test/helpers/factories";
import type { Database } from "../db/types";
import { ForbiddenError, UnauthorisedError, UnavailableError } from "../errors";
import { createApiToken, revokeApiToken } from "./api-tokens";
import { createSession } from "./sessions";

// next/headers only works inside a request, so the cookie jar is a stand-in.
const request = vi.hoisted(() => ({
  cookie: undefined as string | undefined,
  cookieReads: 0,
  /** How many times a page guard opted into request time. */
  connectionCalls: 0,
  /** What headers() returns: the proxy's return-to header, for example. */
  headers: {} as Record<string, string>,
  db: undefined as unknown,
  /** Bumped to start a new "request": the cache() stand-in forgets its memo. */
  epoch: 0,
}));

vi.mock("next/headers", () => ({
  cookies: async () => {
    request.cookieReads += 1;
    return {
      get: (name: string) =>
        request.cookie !== undefined && name === "bindex_session"
          ? { name, value: request.cookie }
          : undefined,
    };
  },
  headers: async () => new Headers(request.headers),
}));

// connection() only works inside a request; the guard calls it so that session
// validation (which reads the clock) runs at request time under Cache Components.
vi.mock("next/server", () => ({
  connection: async () => {
    request.connectionCalls += 1;
  },
}));

vi.mock("@/server/db/client", () => ({
  getDb: () => request.db,
}));

// React's cache() memoises only while a request renders. Outside one it is a
// pass-through, so stand in a per-"request" memoiser to check the guard is
// wrapped in it.
vi.mock("react", () => ({
  cache: <A extends unknown[], R>(fn: (...args: A) => R) => {
    let memo: { epoch: number; value: R } | undefined;
    return (...args: A) => {
      if (memo?.epoch !== request.epoch) {
        memo = { epoch: request.epoch, value: fn(...args) };
      }
      return memo.value;
    };
  },
}));

const t = setupTestDb();
beforeEach(async () => {
  await resetData(t.db);
  request.db = t.db as Database;
  request.cookie = undefined;
  request.cookieReads = 0;
  request.connectionCalls = 0;
  request.headers = {};
});

const HOST = "bindex.example.com";
const URL_ = `https://${HOST}/api/v1/things`;

function req(
  method: string,
  headers: Record<string, string> = {},
  url = URL_,
): Request {
  return new Request(url, { method, headers });
}

const withCookie = (token: string, extra: Record<string, string> = {}) => ({
  cookie: `theme=dark; ${SESSION_COOKIE_NAME}=${token}; other=1`,
  ...extra,
});

async function signedInUser() {
  const user = await makeUser(t.db, { username: "owner" });
  const session = await createSession(t.db, user.id);
  return { user, session };
}

/** Starts a new "request" and returns the guards. */
async function load() {
  request.epoch += 1;
  return import("./guards");
}

describe("getCurrentUser and requireUser", () => {
  it("return the user for a valid session cookie", async () => {
    const { user, session } = await signedInUser();
    request.cookie = session.token;
    const { getCurrentUser, requireUser, getCurrentSession } = await load();
    expect(await getCurrentUser()).toEqual({ id: user.id, username: "owner" });
    expect(await requireUser()).toEqual({ id: user.id, username: "owner" });
    expect((await getCurrentSession())?.session.id).toBe(session.sessionId);
  });

  it("return null (and requireUser throws) when signed out", async () => {
    const { getCurrentUser, requireUser } = await load();
    expect(await getCurrentUser()).toBeNull();
    await expect(requireUser()).rejects.toBeInstanceOf(UnauthorisedError);
  });

  it("treat an unknown or revoked cookie as signed out", async () => {
    const { session } = await signedInUser();
    request.cookie = "forged-token";
    let guards = await load();
    expect(await guards.getCurrentUser()).toBeNull();

    request.cookie = session.token;
    const { revokeSessionByToken } = await import("./sessions");
    await revokeSessionByToken(t.db, session.token);
    guards = await load();
    expect(await guards.getCurrentUser()).toBeNull();
  });

  it("read the cookie once per request however many callers ask", async () => {
    const { session } = await signedInUser();
    request.cookie = session.token;
    const { getCurrentUser, requireUser } = await load();
    await Promise.all([getCurrentUser(), requireUser(), getCurrentUser()]);
    expect(request.cookieReads).toBe(1);
  });
});

/** Where a guard redirected to, or null when it returned normally. */
async function redirectedTo(
  run: () => Promise<unknown>,
): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    if (!isRedirectError(error)) throw error;
    return getURLFromRedirectError(error);
  }
}

describe("requireUserOrRedirect", () => {
  it("returns the user for a valid session", async () => {
    const { user } = await signedInUser();
    request.cookie = (await createSession(t.db, user.id)).token;
    const { requireUserOrRedirect } = await load();
    expect(await requireUserOrRedirect()).toEqual({
      id: user.id,
      username: "owner",
    });
  });

  it("redirects a signed-out visitor to /login with where they were", async () => {
    request.headers = { [RETURN_TO_HEADER]: "/inventory?q=m3" };
    const { requireUserOrRedirect } = await load();
    expect(await redirectedTo(() => requireUserOrRedirect())).toBe(
      "/login?next=%2Finventory%3Fq%3Dm3",
    );
  });

  it("redirects, not throws, when the session was revoked on another device", async () => {
    const { session } = await signedInUser();
    request.cookie = session.token;
    request.headers = { [RETURN_TO_HEADER]: "/places" };
    const { revokeSessionByToken } = await import("./sessions");
    await revokeSessionByToken(t.db, session.token);
    const { requireUserOrRedirect } = await load();
    expect(await redirectedTo(() => requireUserOrRedirect())).toBe(
      "/login?next=%2Fplaces",
    );
  });

  it("redirects on a cookie that is not a session at all", async () => {
    request.cookie = "garbage";
    const { requireUserOrRedirect } = await load();
    expect(await redirectedTo(() => requireUserOrRedirect())).toBe(
      "/login?next=%2F",
    );
  });

  it("takes an explicit path over the header", async () => {
    request.headers = { [RETURN_TO_HEADER]: "/places" };
    const { requireUserOrRedirect } = await load();
    expect(
      await redirectedTo(() => requireUserOrRedirect("/scan?mode=check")),
    ).toBe("/login?next=%2Fscan%3Fmode%3Dcheck");
  });

  it("never redirects to an off-site next, whatever the header says", async () => {
    const { requireUserOrRedirect } = await load();
    for (const value of ["//evil.example.org", "https://evil.example.org/x"]) {
      request.headers = { [RETURN_TO_HEADER]: value };
      request.epoch += 1;
      expect(await redirectedTo(() => requireUserOrRedirect())).toBe(
        "/login?next=%2F",
      );
    }
  });

  it("requireSessionOrRedirect returns the session for pages that need its id", async () => {
    const { session } = await signedInUser();
    request.cookie = session.token;
    const { requireSessionOrRedirect } = await load();
    expect((await requireSessionOrRedirect()).session.id).toBe(
      session.sessionId,
    );
  });

  it("opts the page into request time before it reads the clock", async () => {
    const { session } = await signedInUser();
    request.cookie = session.token;
    const { requireUserOrRedirect } = await load();
    await requireUserOrRedirect();
    expect(request.connectionCalls).toBe(1);
  });
});

describe("authenticateRequest with a bearer token", () => {
  it("returns a token actor with the token's scopes and label", async () => {
    const user = await makeUser(t.db);
    const token = await createApiToken(t.db, user.id, {
      name: "claude",
      scopes: ["read", "write"],
    });
    const { authenticateRequest } = await load();
    const actor = await authenticateRequest(
      req("POST", { authorization: `Bearer ${token.token}` }),
      { scope: "write", db: t.db },
    );
    expect(actor).toEqual({
      kind: "token",
      userId: user.id,
      tokenId: token.id,
      scopes: ["read", "write"],
      label: `token:${token.id}`,
    });
  });

  it("does not need a same-origin check (no browser, no ambient credentials)", async () => {
    const user = await makeUser(t.db);
    const token = await createApiToken(t.db, user.id, {
      name: "x",
      scopes: ["write"],
    });
    const { authenticateRequest } = await load();
    await expect(
      authenticateRequest(
        req("DELETE", {
          authorization: `bearer ${token.token}`,
          origin: "https://evil.example.org",
        }),
        { scope: "write", db: t.db },
      ),
    ).resolves.toMatchObject({ kind: "token" });
  });

  it("answers 401 for a missing, malformed, unknown, revoked or expired token", async () => {
    const user = await makeUser(t.db);
    const revoked = await createApiToken(t.db, user.id, {
      name: "r",
      scopes: ["read"],
    });
    await revokeApiToken(t.db, user.id, revoked.id);
    const expiring = await createApiToken(t.db, user.id, {
      name: "e",
      scopes: ["read"],
      expiresAt: new Date(Date.now() + 60_000),
    });
    const { authenticateRequest } = await load();
    const attempts = [
      "Bearer",
      "Bearer ",
      "Bearer not-a-token",
      "Bearer bdx_00000000_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      `Bearer ${revoked.token}`,
    ];
    for (const authorization of attempts) {
      const error = await authenticateRequest(req("GET", { authorization }), {
        scope: "read",
        db: t.db,
      }).catch((e) => e);
      expect(error).toBeInstanceOf(UnauthorisedError);
    }
    await expect(
      authenticateRequest(
        req("GET", { authorization: `Bearer ${expiring.token}` }),
        { scope: "read", db: t.db, now: new Date(Date.now() + 120_000) },
      ),
    ).rejects.toBeInstanceOf(UnauthorisedError);
  });

  it("answers 403 for a valid token without the scope", async () => {
    const user = await makeUser(t.db);
    const token = await createApiToken(t.db, user.id, {
      name: "ro",
      scopes: ["read"],
    });
    const { authenticateRequest } = await load();
    const error = await authenticateRequest(
      req("POST", { authorization: `Bearer ${token.token}` }),
      { scope: "write", db: t.db },
    ).catch((e) => e);
    expect(error).toBeInstanceOf(ForbiddenError);
    expect(error.status).toBe(403);
    expect(error.details).toEqual({ requiredScope: "write" });
  });

  it("lets an admin token use any scope", async () => {
    const user = await makeUser(t.db);
    const token = await createApiToken(t.db, user.id, {
      name: "admin",
      scopes: ["admin"],
    });
    const { authenticateRequest } = await load();
    for (const scope of ["read", "write", "print", "admin"] as const) {
      await expect(
        authenticateRequest(
          req("GET", { authorization: `Bearer ${token.token}` }),
          { scope, db: t.db },
        ),
      ).resolves.toMatchObject({ kind: "token" });
    }
  });

  it("never falls back to the cookie when a bearer header is present", async () => {
    const { session } = await signedInUser();
    const { authenticateRequest } = await load();
    const error = await authenticateRequest(
      req("GET", withCookie(session.token, { authorization: "Bearer junk" })),
      { scope: "read", db: t.db },
    ).catch((e) => e);
    expect(error).toBeInstanceOf(UnauthorisedError);
  });

  it("does not accept a session token as a bearer token", async () => {
    const { session } = await signedInUser();
    const { authenticateRequest } = await load();
    await expect(
      authenticateRequest(
        req("GET", { authorization: `Bearer ${session.token}` }),
        { scope: "read", db: t.db },
      ),
    ).rejects.toBeInstanceOf(UnauthorisedError);
  });

  it("ignores a non-bearer Authorization header and uses the cookie", async () => {
    const { user, session } = await signedInUser();
    const { authenticateRequest } = await load();
    const actor = await authenticateRequest(
      req("GET", withCookie(session.token, { authorization: "Basic dTpw" })),
      { scope: "read", db: t.db },
    );
    expect(actor.userId).toBe(user.id);
  });
});

describe("authenticateRequest with the session cookie", () => {
  it("returns a user actor holding every scope", async () => {
    const { user, session } = await signedInUser();
    const { authenticateRequest } = await load();
    const actor = await authenticateRequest(
      req("GET", withCookie(session.token)),
      { scope: "admin", db: t.db },
    );
    expect(actor).toEqual({
      kind: "user",
      userId: user.id,
      scopes: ["read", "write", "print", "admin"],
      label: `user:${user.id}`,
    });
    expect(actor.tokenId).toBeUndefined();
  });

  it("answers 401 without a cookie, with a junk cookie, or with a revoked session", async () => {
    const { session } = await signedInUser();
    const { revokeSessionByToken } = await import("./sessions");
    await revokeSessionByToken(t.db, session.token);
    const { authenticateRequest } = await load();
    for (const headers of [
      {},
      { cookie: `${SESSION_COOKIE_NAME}=junk` },
      { cookie: `${SESSION_COOKIE_NAME}=` },
      withCookie(session.token),
    ]) {
      await expect(
        authenticateRequest(req("GET", headers), { scope: "read", db: t.db }),
      ).rejects.toBeInstanceOf(UnauthorisedError);
    }
  });

  it("allows GET, HEAD and OPTIONS without any origin information", async () => {
    const { session } = await signedInUser();
    const { authenticateRequest } = await load();
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      await expect(
        authenticateRequest(req(method, withCookie(session.token)), {
          scope: "read",
          db: t.db,
        }),
      ).resolves.toMatchObject({ kind: "user" });
    }
  });

  describe("same-origin rule for writes", () => {
    const writes = ["POST", "PUT", "PATCH", "DELETE"];

    it("accepts an Origin whose host equals the Host header", async () => {
      const { session } = await signedInUser();
      const { authenticateRequest } = await load();
      for (const method of writes) {
        await expect(
          authenticateRequest(
            req(
              method,
              withCookie(session.token, {
                origin: `https://${HOST}`,
                host: HOST,
              }),
            ),
            { scope: "write", db: t.db },
          ),
        ).resolves.toMatchObject({ kind: "user" });
      }
    });

    it("compares ports and ignores case", async () => {
      const { session } = await signedInUser();
      const { authenticateRequest } = await load();
      await expect(
        authenticateRequest(
          req(
            "POST",
            withCookie(session.token, {
              origin: "http://192.0.2.10:3060",
              host: "192.0.2.10:3060",
            }),
          ),
          { scope: "write", db: t.db },
        ),
      ).resolves.toBeDefined();
      await expect(
        authenticateRequest(
          req(
            "POST",
            withCookie(session.token, {
              origin: "https://Bindex.Example.com",
              host: "bindex.example.com",
            }),
          ),
          { scope: "write", db: t.db },
        ),
      ).resolves.toBeDefined();
    });

    it("rejects a different host", async () => {
      const { session } = await signedInUser();
      const { authenticateRequest } = await load();
      await expect(
        authenticateRequest(
          req(
            "POST",
            withCookie(session.token, {
              origin: "https://evil.example.org",
              host: HOST,
            }),
          ),
          { scope: "write", db: t.db },
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it("rejects the same host on a different port", async () => {
      const { session } = await signedInUser();
      const { authenticateRequest } = await load();
      await expect(
        authenticateRequest(
          req(
            "POST",
            withCookie(session.token, {
              origin: "http://192.0.2.10:9999",
              host: "192.0.2.10:3060",
            }),
          ),
          { scope: "write", db: t.db },
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it("rejects a look-alike host that merely contains the real one", async () => {
      const { session } = await signedInUser();
      const { authenticateRequest } = await load();
      await expect(
        authenticateRequest(
          req(
            "POST",
            withCookie(session.token, {
              origin: `https://${HOST}.evil.example.org`,
              host: HOST,
            }),
          ),
          { scope: "write", db: t.db },
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it("rejects a null or malformed Origin", async () => {
      const { session } = await signedInUser();
      const { authenticateRequest } = await load();
      for (const origin of ["null", "not a url", ""]) {
        await expect(
          authenticateRequest(
            req("POST", withCookie(session.token, { origin, host: HOST })),
            { scope: "write", db: t.db },
          ),
        ).rejects.toBeInstanceOf(ForbiddenError);
      }
    });

    it("rejects a missing Origin unless Sec-Fetch-Site is same-origin", async () => {
      const { session } = await signedInUser();
      const { authenticateRequest } = await load();
      const missing: Array<Record<string, string>> = [
        {},
        { "sec-fetch-site": "cross-site" },
        { "sec-fetch-site": "same-site" },
        { "sec-fetch-site": "none" },
      ];
      for (const extra of missing) {
        await expect(
          authenticateRequest(
            req("POST", withCookie(session.token, { host: HOST, ...extra })),
            { scope: "write", db: t.db },
          ),
        ).rejects.toBeInstanceOf(ForbiddenError);
      }
      await expect(
        authenticateRequest(
          req(
            "POST",
            withCookie(session.token, {
              host: HOST,
              "sec-fetch-site": "same-origin",
            }),
          ),
          { scope: "write", db: t.db },
        ),
      ).resolves.toMatchObject({ kind: "user" });
    });

    it("uses x-forwarded-host in preference to Host behind a reverse proxy", async () => {
      const { session } = await signedInUser();
      const { authenticateRequest } = await load();
      const headers = (origin: string) =>
        withCookie(session.token, {
          origin,
          host: "app:3000",
          "x-forwarded-host": HOST,
        });
      await expect(
        authenticateRequest(req("POST", headers(`https://${HOST}`)), {
          scope: "write",
          db: t.db,
        }),
      ).resolves.toBeDefined();
      // The internal host no longer matches once a forwarded host is given.
      await expect(
        authenticateRequest(req("POST", headers("http://app:3000")), {
          scope: "write",
          db: t.db,
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it("rejects when the request carries no host at all", async () => {
      const { session } = await signedInUser();
      const { authenticateRequest } = await load();
      // Request() fills no Host header for us; nothing to compare against.
      await expect(
        authenticateRequest(
          req("POST", withCookie(session.token, { origin: `https://${HOST}` })),
          { scope: "write", db: t.db },
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it("answers 401, not 403, when there is no cookie at all", async () => {
      const { authenticateRequest } = await load();
      await expect(
        authenticateRequest(
          req("POST", { origin: "https://evil.example.org", host: HOST }),
          { scope: "write", db: t.db },
        ),
      ).rejects.toBeInstanceOf(UnauthorisedError);
    });
  });
});

describe("authenticateRequest while sign-in is off", () => {
  const offRow = (ownerId: string) => ({
    mode: "network",
    since: "2026-11-29T10:00:00.000Z",
    ownerId,
    addresses: [HOST],
  });
  const turnOff = async (ownerId: string) => {
    const { appSettings } = await import("@/server/db/schema");
    await t.db
      .insert(appSettings)
      .values({ key: "signInOff", value: offRow(ownerId) });
  };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("a cookie asking for admin while off is refused with signInOff", async () => {
    const { user, session } = await signedInUser();
    await turnOff(user.id);
    const { authenticateRequest } = await load();
    const error = await authenticateRequest(
      req("GET", withCookie(session.token)),
      { scope: "admin", db: t.db },
    ).catch((e) => e);
    expect(error).toBeInstanceOf(ForbiddenError);
    expect(error.message).toBe(
      "Sign-in is off, so a browser session cannot use this endpoint. Use an API token.",
    );
    expect(error.details).toEqual({ signInOff: true });
  });

  it("the same while mismatched", async () => {
    const { user, session } = await signedInUser();
    await turnOff(user.id);
    vi.stubEnv(
      "BINDEX_ACCESS_TEAM_DOMAIN",
      "example-team.cloudflareaccess.com",
    );
    vi.stubEnv("BINDEX_ACCESS_AUD", "a".repeat(64));
    const { authenticateRequest } = await load();
    await expect(
      authenticateRequest(req("GET", withCookie(session.token)), {
        scope: "admin",
        db: t.db,
      }),
    ).rejects.toMatchObject({ details: { signInOff: true } });
  });

  it("503 unavailable while the state read throws", async () => {
    const { session } = await signedInUser();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const real = t.db;
    // The session check works; reading the setting fails.
    const flaky = new Proxy(real, {
      get(target, property, receiver) {
        if (property === "select") {
          return (...args: unknown[]) => {
            const fields = args[0] as Record<string, unknown> | undefined;
            if (fields && "value" in fields) throw new Error("down");
            return (target.select as (...a: unknown[]) => unknown)(...args);
          };
        }
        return Reflect.get(target, property, receiver);
      },
    }) as Database;
    const { authenticateRequest } = await load();
    const error = await authenticateRequest(
      req("GET", withCookie(session.token)),
      { scope: "admin", db: flaky },
    ).catch((e) => e);
    expect(error).toBeInstanceOf(UnavailableError);
    expect(error.status).toBe(503);
    expect(error.message).toBe(
      "Could not check the sign-in setting. Try again.",
    );
  });

  it("read, write and print with a cookie while off are allowed", async () => {
    const { user, session } = await signedInUser();
    await turnOff(user.id);
    const { authenticateRequest } = await load();
    for (const scope of ["read", "write", "print"] as const) {
      await expect(
        authenticateRequest(
          req(
            "POST",
            withCookie(session.token, {
              origin: `https://${HOST}`,
              host: HOST,
            }),
          ),
          { scope, db: t.db },
        ),
      ).resolves.toMatchObject({ kind: "user" });
    }
  });

  it("an admin token while off is allowed", async () => {
    const { user } = await signedInUser();
    await turnOff(user.id);
    const { token } = await createApiToken(t.db, user.id, {
      name: "admin",
      scopes: ["admin"],
    });
    const { authenticateRequest } = await load();
    await expect(
      authenticateRequest(req("GET", { authorization: `Bearer ${token}` }), {
        scope: "admin",
        db: t.db,
      }),
    ).resolves.toMatchObject({ kind: "token" });
  });

  it("a cookie asking for admin while needed is allowed (fresh database)", async () => {
    const { session } = await signedInUser();
    const { authenticateRequest } = await load();
    await expect(
      authenticateRequest(req("GET", withCookie(session.token)), {
        scope: "admin",
        db: t.db,
      }),
    ).resolves.toMatchObject({ kind: "user" });
  });

  it("a cookie asking for admin while forced is allowed, row or no row", async () => {
    const { user, session } = await signedInUser();
    await turnOff(user.id);
    vi.stubEnv("BINDEX_SIGN_IN", "always");
    const { authenticateRequest } = await load();
    await expect(
      authenticateRequest(req("GET", withCookie(session.token)), {
        scope: "admin",
        db: t.db,
      }),
    ).resolves.toMatchObject({ kind: "user" });
  });

  it("the state is read fresh each time, never cached", async () => {
    const { user, session } = await signedInUser();
    const { authenticateRequest } = await load();
    const ask = () =>
      authenticateRequest(req("GET", withCookie(session.token)), {
        scope: "admin",
        db: t.db,
      });
    await expect(ask()).resolves.toBeDefined();
    await turnOff(user.id);
    await expect(ask()).rejects.toBeInstanceOf(ForbiddenError);
    const { appSettings } = await import("@/server/db/schema");
    await t.db.delete(appSettings);
    await expect(ask()).resolves.toBeDefined();
  });

  it("a revoked session is still 401, not 403", async () => {
    const { user, session } = await signedInUser();
    await turnOff(user.id);
    const { revokeSessionByToken } = await import("./sessions");
    await revokeSessionByToken(t.db, session.token);
    const { authenticateRequest } = await load();
    await expect(
      authenticateRequest(req("GET", withCookie(session.token)), {
        scope: "admin",
        db: t.db,
      }),
    ).rejects.toBeInstanceOf(UnauthorisedError);
  });
});
