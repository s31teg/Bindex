import { randomBytes, scrypt as scryptCb } from "node:crypto";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeUser, TEST_PASSWORD } from "../../../test/helpers/factories";
import { sessions, users } from "../db/schema";
import { NotFoundError, UnauthorisedError, ValidationError } from "../errors";
import { clientIp } from "./client-ip";
import { isKnownDevice, issueDeviceToken } from "./device";
import { changePassword, createLoginRateLimiter, login, logout } from "./login";
import {
  needsRehash,
  preferredAlgorithm,
  verifyAgainstDummy,
  verifyPassword,
} from "./passwords";
import { RateLimitedError } from "./rate-limit";
import { createSession, validateSession } from "./sessions";

// Wrap (not replace) the dummy verification so the test can see when it runs.
vi.mock("./passwords", async (importOriginal) => {
  const original = await importOriginal<typeof import("./passwords")>();
  return {
    ...original,
    verifyAgainstDummy: vi.fn(original.verifyAgainstDummy),
  };
});

const t = setupTestDb();
beforeEach(() => resetData(t.db));

const scrypt = promisify(scryptCb) as (
  password: Buffer,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number },
) => Promise<Buffer>;

const T0 = new Date("2030-01-01T00:00:00.000Z");
const MINUTE = 60 * 1000;

function fakeClock() {
  let now = T0.getTime();
  return {
    now: () => new Date(now),
    advance: (ms: number) => {
      now += ms;
    },
  };
}

const IP = "192.0.2.10";

describe("login", () => {
  it("signs in with the right password and records the user agent", async () => {
    const user = await makeUser(t.db, { username: "owner" });
    const result = await login(t.db, {
      username: "owner",
      password: TEST_PASSWORD,
      ip: IP,
      userAgent: "Phone",
    });
    expect(result.userId).toBe(user.id);
    expect(result.username).toBe("owner");
    const valid = await validateSession(t.db, result.token);
    expect(valid?.user.id).toBe(user.id);
    const [row] = await t.db.select().from(sessions);
    expect(row?.userAgent).toBe("Phone");
  });

  it("treats the username case-insensitively and ignores surrounding space", async () => {
    await makeUser(t.db, { username: "owner" });
    const result = await login(t.db, {
      username: "  OWNER ",
      password: TEST_PASSWORD,
      ip: IP,
    });
    expect(result.username).toBe("owner");
  });

  it("rejects a wrong password with a generic error and creates no session", async () => {
    await makeUser(t.db, { username: "owner" });
    const error = await login(t.db, {
      username: "owner",
      password: "wrong password",
      ip: IP,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(UnauthorisedError);
    expect(await t.db.select().from(sessions)).toHaveLength(0);
  });

  it("gives an unknown user the same error as a wrong password", async () => {
    await makeUser(t.db, { username: "owner" });
    const unknown = await login(t.db, {
      username: "nobody",
      password: "wrong password",
      ip: IP,
    }).catch((e) => e);
    const wrong = await login(t.db, {
      username: "owner",
      password: "wrong password",
      ip: IP,
    }).catch((e) => e);
    expect(unknown).toBeInstanceOf(UnauthorisedError);
    expect(unknown.message).toBe(wrong.message);
    expect(unknown.status).toBe(wrong.status);
  });

  it("runs the dummy verification for an unknown user, and only then", async () => {
    await makeUser(t.db, { username: "owner" });
    vi.mocked(verifyAgainstDummy).mockClear();
    await login(t.db, { username: "owner", password: "wrong", ip: IP }).catch(
      () => undefined,
    );
    expect(verifyAgainstDummy).not.toHaveBeenCalled();
    await login(t.db, { username: "nobody", password: "wrong", ip: IP }).catch(
      () => undefined,
    );
    expect(verifyAgainstDummy).toHaveBeenCalledTimes(1);
    expect(verifyAgainstDummy).toHaveBeenCalledWith("wrong");
  });

  it("does not let an over-long password burn CPU or crash", async () => {
    await makeUser(t.db, { username: "owner" });
    await expect(
      login(t.db, { username: "owner", password: "x".repeat(5000), ip: IP }),
    ).rejects.toBeInstanceOf(UnauthorisedError);
  });

  it("upgrades an out-of-date password hash after a successful login", async () => {
    const salt = randomBytes(16);
    const weak = await scrypt(Buffer.from("legacy password"), salt, 32, {
      N: 1024,
      r: 8,
      p: 1,
    });
    const weakHash = `$scrypt$n=1024,r=8,p=1$${salt.toString("base64").replace(/=+$/, "")}$${weak.toString("base64").replace(/=+$/, "")}`;
    expect(needsRehash(weakHash)).toBe(true);
    const user = await makeUser(t.db, {
      username: "legacy",
      passwordHash: weakHash,
    });

    // A failed login must not rewrite the hash.
    await login(t.db, {
      username: "legacy",
      password: "not it",
      ip: IP,
    }).catch(() => undefined);
    const [unchanged] = await t.db
      .select()
      .from(users)
      .where(eq(users.id, user.id));
    expect(unchanged?.passwordHash).toBe(weakHash);

    await login(t.db, {
      username: "legacy",
      password: "legacy password",
      ip: IP,
    });
    const [row] = await t.db.select().from(users).where(eq(users.id, user.id));
    expect(row?.passwordHash).not.toBe(weakHash);
    expect(row?.passwordHash.startsWith(`$${preferredAlgorithm()}$`)).toBe(
      true,
    );
    expect(needsRehash(row?.passwordHash ?? "")).toBe(false);
    expect(
      await verifyPassword("legacy password", row?.passwordHash ?? ""),
    ).toBe(true);
  });

  it("leaves a current hash untouched", async () => {
    const user = await makeUser(t.db, { username: "owner" });
    await login(t.db, { username: "owner", password: TEST_PASSWORD, ip: IP });
    const [row] = await t.db.select().from(users).where(eq(users.id, user.id));
    expect(row?.passwordHash).toBe(user.passwordHash);
  });
});

describe("login rate limiting", () => {
  it("blocks a pair after 5 failures, even with the right password", async () => {
    const clock = fakeClock();
    const limiter = createLoginRateLimiter({ now: clock.now });
    await makeUser(t.db, { username: "owner" });
    const deps = { limiter, now: clock.now };
    for (let i = 0; i < 5; i++) {
      await expect(
        login(t.db, { username: "owner", password: "wrong", ip: IP }, deps),
      ).rejects.toBeInstanceOf(UnauthorisedError);
    }
    const blocked = await login(
      t.db,
      { username: "owner", password: TEST_PASSWORD, ip: IP },
      deps,
    ).catch((e) => e);
    expect(blocked).toBeInstanceOf(RateLimitedError);
    expect(blocked.status).toBe(429);
    expect(blocked.retryAfterSeconds).toBe(15 * 60);
    expect(await t.db.select().from(sessions)).toHaveLength(0);

    // Another IP, or another username from the same IP, is unaffected.
    await login(
      t.db,
      { username: "owner", password: TEST_PASSWORD, ip: "192.0.2.77" },
      deps,
    );
  });

  it("releases the pair after 15 minutes", async () => {
    const clock = fakeClock();
    const limiter = createLoginRateLimiter({ now: clock.now });
    await makeUser(t.db, { username: "owner" });
    const deps = { limiter, now: clock.now };
    for (let i = 0; i < 5; i++) {
      await login(
        t.db,
        { username: "owner", password: "wrong", ip: IP },
        deps,
      ).catch(() => undefined);
    }
    clock.advance(15 * MINUTE - 1);
    await expect(
      login(t.db, { username: "owner", password: TEST_PASSWORD, ip: IP }, deps),
    ).rejects.toBeInstanceOf(RateLimitedError);
    clock.advance(1);
    const ok = await login(
      t.db,
      { username: "owner", password: TEST_PASSWORD, ip: IP },
      deps,
    );
    expect(ok.username).toBe("owner");
  });

  it("a successful login clears the pair's failures", async () => {
    const clock = fakeClock();
    const limiter = createLoginRateLimiter({ now: clock.now });
    await makeUser(t.db, { username: "owner" });
    const deps = { limiter, now: clock.now };
    const wrong = () =>
      login(t.db, { username: "owner", password: "wrong", ip: IP }, deps).catch(
        (e) => e,
      );
    for (let i = 0; i < 4; i++) await wrong();
    await login(
      t.db,
      { username: "owner", password: TEST_PASSWORD, ip: IP },
      deps,
    );
    // Four more failures are fine again (would have been blocked at the fifth).
    for (let i = 0; i < 4; i++) {
      expect(await wrong()).toBeInstanceOf(UnauthorisedError);
    }
  });

  it("blocks an IP after 20 failures across different usernames", async () => {
    const clock = fakeClock();
    const limiter = createLoginRateLimiter({ now: clock.now });
    await makeUser(t.db, { username: "owner" });
    const deps = { limiter, now: clock.now };
    for (let i = 0; i < 20; i++) {
      await expect(
        login(t.db, { username: `guess${i}`, password: "wrong", ip: IP }, deps),
      ).rejects.toBeInstanceOf(UnauthorisedError);
    }
    await expect(
      login(t.db, { username: "owner", password: TEST_PASSWORD, ip: IP }, deps),
    ).rejects.toBeInstanceOf(RateLimitedError);
    // A different IP still works.
    await login(
      t.db,
      { username: "owner", password: TEST_PASSWORD, ip: "192.0.2.99" },
      deps,
    );
  });

  it("counts an unknown username like a known one", async () => {
    const clock = fakeClock();
    const limiter = createLoginRateLimiter({ now: clock.now });
    const deps = { limiter, now: clock.now };
    for (let i = 0; i < 5; i++) {
      await login(
        t.db,
        { username: "ghost", password: "x", ip: IP },
        deps,
      ).catch(() => undefined);
    }
    await expect(
      login(t.db, { username: "ghost", password: "x", ip: IP }, deps),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });

  it("does not pool requests with an unknown IP into one bucket with real clients", async () => {
    const clock = fakeClock();
    const limiter = createLoginRateLimiter({ now: clock.now });
    await makeUser(t.db, { username: "owner" });
    const deps = { limiter, now: clock.now };
    // Far more bad guesses with no address than the per-IP limit (20) allows,
    // spread over usernames so no per-username limit is reached.
    for (let i = 0; i < 40; i++) {
      await expect(
        login(
          t.db,
          {
            username: `ghost${i}`,
            password: "x",
            ip: i % 2 ? null : undefined,
          },
          deps,
        ),
      ).rejects.toBeInstanceOf(UnauthorisedError);
    }
    // A real client, and the owner from the same kind of unknown address, are
    // not locked out by them.
    await login(
      t.db,
      { username: "owner", password: TEST_PASSWORD, ip: IP },
      deps,
    );
    await login(t.db, { username: "owner", password: TEST_PASSWORD }, deps);
  });

  it("still brakes guessing against one username when the IP is unknown", async () => {
    const clock = fakeClock();
    const limiter = createLoginRateLimiter({ now: clock.now });
    await makeUser(t.db, { username: "owner" });
    const deps = { limiter, now: clock.now };
    for (let i = 0; i < 10; i++) {
      await login(t.db, { username: "owner", password: "wrong" }, deps).catch(
        () => undefined,
      );
    }
    const blocked = await login(
      t.db,
      { username: "owner", password: TEST_PASSWORD },
      deps,
    ).catch((e) => e);
    expect(blocked).toBeInstanceOf(RateLimitedError);
    expect(blocked.retryAfterSeconds).toBe(60);
    expect(blocked.code).toBe("rate_limited");
  });

  it("keys IPv6 clients by their /64, so a prefix cannot mint fresh keys", async () => {
    const clock = fakeClock();
    const limiter = createLoginRateLimiter({
      now: clock.now,
      ipLimit: 2,
      pairLimit: 100,
    });
    await makeUser(t.db, { username: "owner" });
    const deps = { limiter, now: clock.now };
    for (const ip of ["2001:db8::1", "2001:db8::2"]) {
      await login(
        t.db,
        { username: `guess-${ip}`, password: "x", ip },
        deps,
      ).catch(() => undefined);
    }
    await expect(
      login(
        t.db,
        { username: "owner", password: TEST_PASSWORD, ip: "2001:db8::3" },
        deps,
      ),
    ).rejects.toBeInstanceOf(RateLimitedError);
    // Another /64 is a different client.
    await login(
      t.db,
      { username: "owner", password: TEST_PASSWORD, ip: "2001:db8:0:1::3" },
      deps,
    );
  });

  it("accepts the key clientIp() returns", async () => {
    const clock = fakeClock();
    const limiter = createLoginRateLimiter({
      now: clock.now,
      ipLimit: 1,
      pairLimit: 100,
    });
    await makeUser(t.db, { username: "owner" });
    const deps = { limiter, now: clock.now };
    const key = clientIp(
      new Headers({ "x-forwarded-for": "6.6.6.6, 2001:db8::1" }),
      1,
    );
    await login(t.db, { username: "g", password: "x", ip: key }, deps).catch(
      () => undefined,
    );
    await expect(
      login(
        t.db,
        { username: "owner", password: TEST_PASSWORD, ip: "2001:db8::77" },
        deps,
      ),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });

  it("an attacker who rotates IPs is still stopped by the per-username limit", async () => {
    const clock = fakeClock();
    const limiter = createLoginRateLimiter({ now: clock.now });
    await makeUser(t.db, { username: "owner" });
    const deps = { limiter, now: clock.now };
    // 50 wrong guesses, each from a fresh address and spaced out so that the
    // per-minute tier never trips: only the hourly count can stop this.
    for (let i = 0; i < 50; i++) {
      await expect(
        login(
          t.db,
          { username: "owner", password: "wrong", ip: `198.51.100.${i + 1}` },
          deps,
        ),
      ).rejects.toBeInstanceOf(UnauthorisedError);
      clock.advance(10_000);
    }
    // The 51st attempt, from yet another address and with the right password,
    // is refused before any password work.
    const blocked = await login(
      t.db,
      { username: "owner", password: TEST_PASSWORD, ip: "203.0.113.9" },
      deps,
    ).catch((e) => e);
    expect(blocked).toBeInstanceOf(RateLimitedError);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(60);
    expect(await t.db.select().from(sessions)).toHaveLength(0);

    // The window slides: an hour after the first failure, guessing resumes.
    clock.advance(60 * MINUTE);
    await login(
      t.db,
      { username: "owner", password: TEST_PASSWORD, ip: "203.0.113.9" },
      deps,
    );
  });

  it("a different username is not affected by another's failures", async () => {
    const limiter = createLoginRateLimiter({ userBurstLimit: 3 });
    for (let i = 0; i < 3; i++) limiter.fail("192.0.2.1", "owner");
    expect(() => limiter.check("192.0.2.2", "owner")).toThrow(RateLimitedError);
    expect(() => limiter.check("192.0.2.2", "someone")).not.toThrow();
  });

  it("a successful login does not wipe the per-username count", async () => {
    const limiter = createLoginRateLimiter({ userBurstLimit: 3 });
    limiter.fail("192.0.2.1", "owner");
    limiter.fail("192.0.2.1", "owner");
    limiter.succeed("192.0.2.1", "owner");
    limiter.fail("192.0.2.1", "owner");
    expect(() => limiter.check(null, "owner")).toThrow(RateLimitedError);
  });
});

describe("a forged X-Forwarded-For under the default settings", () => {
  it("cannot lock the owner out, and gives nobody a fresh per-address allowance", async () => {
    const saved = process.env.TRUSTED_PROXY_HOPS;
    delete process.env.TRUSTED_PROXY_HOPS;
    try {
      const clock = fakeClock();
      const limiter = createLoginRateLimiter({ now: clock.now });
      await makeUser(t.db, { username: "owner" });
      const deps = { limiter, now: clock.now };
      const forged = new Headers({ "x-forwarded-for": "192.0.2.10" });
      // An attacker claims the owner's address and fails 20 times with other names.
      for (let i = 0; i < 20; i++) {
        await login(
          t.db,
          { username: `ghost${i}`, password: "x", ip: clientIp(forged) },
          deps,
        ).catch(() => undefined);
      }
      // The owner, whose request carries no header, still signs in.
      const result = await login(
        t.db,
        {
          username: "owner",
          password: TEST_PASSWORD,
          ip: clientIp(new Headers()),
        },
        deps,
      );
      expect(result.username).toBe("owner");
      // And a 21st failure under a new claimed address is not a new allowance:
      // the header changes nothing, so the key is the same (none) every time.
      expect(clientIp(new Headers({ "x-forwarded-for": "198.51.100.8" }))).toBe(
        clientIp(forged),
      );
    } finally {
      if (saved !== undefined) process.env.TRUSTED_PROXY_HOPS = saved;
    }
  });
});

describe("a known device", () => {
  it("signs in with the right password while an attacker holds the username's limit down", async () => {
    const clock = fakeClock();
    const limiter = createLoginRateLimiter({ now: clock.now });
    await makeUser(t.db, { username: "owner" });
    const deps = { limiter, now: clock.now };
    // The owner signs in once on their phone and keeps the device token.
    const first = await login(
      t.db,
      { username: "owner", password: TEST_PASSWORD, ip: IP },
      deps,
    );
    expect(first.deviceToken).toBeTruthy();
    // 50 failures an hour from rotating addresses keep the username blocked.
    for (let i = 0; i < 50; i++) {
      await login(
        t.db,
        { username: "owner", password: "wrong", ip: `198.51.100.${i + 1}` },
        deps,
      ).catch(() => undefined);
      clock.advance(10_000);
    }
    // An unknown browser (no token, or somebody else's) is refused.
    for (const deviceToken of [undefined, "owner.1.x", "junk"]) {
      const blocked = await login(
        t.db,
        { username: "owner", password: TEST_PASSWORD, ip: IP, deviceToken },
        deps,
      ).catch((e) => e);
      expect(blocked).toBeInstanceOf(RateLimitedError);
    }
    // The owner's phone is not.
    const again = await login(
      t.db,
      {
        username: "owner",
        password: TEST_PASSWORD,
        ip: IP,
        deviceToken: first.deviceToken,
      },
      deps,
    );
    expect(again.username).toBe("owner");
    // A known device is still held to the password, and to its own limit.
    for (let i = 0; i < 30; i++) {
      await expect(
        login(
          t.db,
          {
            username: "owner",
            password: "wrong",
            deviceToken: first.deviceToken,
          },
          deps,
        ),
      ).rejects.toBeInstanceOf(UnauthorisedError);
    }
    await expect(
      login(
        t.db,
        {
          username: "owner",
          password: TEST_PASSWORD,
          deviceToken: first.deviceToken,
        },
        deps,
      ),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });

  it("is only recognised for its own user, under the password it was issued for, for a year", async () => {
    const owner = await makeUser(t.db, { username: "owner" });
    const other = await makeUser(t.db, { username: "other" });
    const now = new Date("2030-01-01T00:00:00Z");
    const token = issueDeviceToken(owner, now);
    expect(isKnownDevice(token, owner, now)).toBe(true);
    expect(isKnownDevice(token, other, now)).toBe(false);
    expect(
      isKnownDevice(token, { ...owner, passwordHash: "changed" }, now),
    ).toBe(false);
    expect(isKnownDevice(token, owner, new Date("2030-12-31T00:00:00Z"))).toBe(
      true,
    );
    expect(isKnownDevice(token, owner, new Date("2031-01-02T00:00:00Z"))).toBe(
      false,
    );
    expect(isKnownDevice(`${token}x`, owner, now)).toBe(false);
    expect(isKnownDevice(null, owner, now)).toBe(false);
    expect(isKnownDevice(token, undefined, now)).toBe(false);
  });
});

describe("logout", () => {
  it("revokes that session only", async () => {
    const user = await makeUser(t.db);
    const a = await createSession(t.db, user.id);
    const b = await createSession(t.db, user.id);
    await logout(t.db, a.token);
    expect(await validateSession(t.db, a.token)).toBeNull();
    expect(await validateSession(t.db, b.token)).not.toBeNull();
    // Logging out twice, or with junk, is harmless.
    await logout(t.db, a.token);
    await logout(t.db, "junk");
  });
});

describe("changePassword", () => {
  it("changes the hash and revokes the other sessions but not the current one", async () => {
    const user = await makeUser(t.db, { username: "owner" });
    const current = await createSession(t.db, user.id);
    const other = await createSession(t.db, user.id);

    const result = await changePassword(
      t.db,
      user.id,
      TEST_PASSWORD,
      "a brand new password",
      { keepSessionId: current.sessionId },
    );
    expect(result.revokedSessions).toBe(1);
    expect(await validateSession(t.db, current.token)).not.toBeNull();
    expect(await validateSession(t.db, other.token)).toBeNull();

    // New password works for login, old one does not.
    await login(
      t.db,
      { username: "owner", password: "a brand new password", ip: IP },
      { limiter: createLoginRateLimiter() },
    );
    await expect(
      login(
        t.db,
        { username: "owner", password: TEST_PASSWORD, ip: IP },
        { limiter: createLoginRateLimiter() },
      ),
    ).rejects.toBeInstanceOf(UnauthorisedError);
  });

  it("revokes every session when no current session is given", async () => {
    const user = await makeUser(t.db);
    const a = await createSession(t.db, user.id);
    const b = await createSession(t.db, user.id);
    await changePassword(t.db, user.id, TEST_PASSWORD, "a brand new password");
    expect(await validateSession(t.db, a.token)).toBeNull();
    expect(await validateSession(t.db, b.token)).toBeNull();
  });

  it("does not touch another user's sessions", async () => {
    const user = await makeUser(t.db);
    const other = await makeUser(t.db);
    const theirs = await createSession(t.db, other.id);
    await changePassword(t.db, user.id, TEST_PASSWORD, "a brand new password");
    expect(await validateSession(t.db, theirs.token)).not.toBeNull();
  });

  it("rejects a wrong current password and changes nothing", async () => {
    const user = await makeUser(t.db);
    const session = await createSession(t.db, user.id);
    await expect(
      changePassword(t.db, user.id, "not the password", "a brand new password"),
    ).rejects.toBeInstanceOf(ValidationError);
    const [row] = await t.db.select().from(users).where(eq(users.id, user.id));
    expect(row?.passwordHash).toBe(user.passwordHash);
    expect(await validateSession(t.db, session.token)).not.toBeNull();
  });

  it("rejects a new password that is too short or too long", async () => {
    const user = await makeUser(t.db);
    for (const next of ["short", "p".repeat(201)]) {
      await expect(
        changePassword(t.db, user.id, TEST_PASSWORD, next),
      ).rejects.toBeInstanceOf(ValidationError);
    }
  });

  it("reports an unknown user", async () => {
    await expect(
      changePassword(
        t.db,
        "00000000-0000-4000-8000-000000000000",
        "x",
        "a brand new password",
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("stores a hash the new password verifies against", async () => {
    const user = await makeUser(t.db);
    await changePassword(t.db, user.id, TEST_PASSWORD, "a brand new password");
    const [row] = await t.db.select().from(users).where(eq(users.id, user.id));
    expect(
      await verifyPassword("a brand new password", row?.passwordHash ?? ""),
    ).toBe(true);
  });
});
