import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeUser } from "../../../test/helpers/factories";
import { appSettings, sessions, users } from "../db/schema";
import { ConflictError, ValidationError } from "../errors";
import { getSetting } from "../services/settings";
import { verifyPassword } from "./passwords";
import { FailureCounter, RateLimitedError } from "./rate-limit";
import { validateSession } from "./sessions";
import {
  completeSetup,
  ensureSetupCode,
  formatSetupCode,
  generateSetupCode,
  isSetupRequired,
  normaliseSetupCode,
  SETUP_CODE_TTL_MS,
  SETUP_UNKNOWN_FAILURE_LIMIT,
  setupBanner,
} from "./setup";
import { hashToken } from "./tokens";

const t = setupTestDb();
beforeEach(() => resetData(t.db));

const T0 = new Date("2030-01-01T00:00:00.000Z");
const clockAt = (ms: number) => () => new Date(T0.getTime() + ms);
const PASSWORD = "a long enough password";

function capture() {
  const chunks: string[] = [];
  return { write: (text: string) => void chunks.push(text), chunks };
}

/** Issues a code on the empty database and returns the code as printed. */
async function issue(now = T0) {
  const out = capture();
  const issued = await ensureSetupCode(t.db, { now, write: out.write });
  if (!issued) throw new Error("no code issued");
  return { ...issued, out };
}

async function userCount() {
  return (await t.db.select().from(users)).length;
}

describe("setup codes", () => {
  it("are 8 Crockford characters, shown as XXXX-XXXX", () => {
    for (let i = 0; i < 50; i++) {
      const code = generateSetupCode();
      expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
      expect(formatSetupCode(code)).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    }
    expect(generateSetupCode()).not.toBe(generateSetupCode());
  });

  it("accept forgiving input", () => {
    expect(normaliseSetupCode("abcd-0123")).toBe("ABCD0123");
    expect(normaliseSetupCode(" ABCD 0123 ")).toBe("ABCD0123");
    expect(normaliseSetupCode("ABCD-O123")).toBe("ABCD0123");
    expect(normaliseSetupCode("ABCD-012")).toBeNull();
    expect(normaliseSetupCode("ABCD-0123-9")).toBeNull();
    expect(normaliseSetupCode("")).toBeNull();
  });
});

describe("ensureSetupCode", () => {
  it("issues a code on an empty instance, storing only its hash and expiry", async () => {
    expect(await isSetupRequired(t.db)).toBe(true);
    const { code, expiresAt } = await issue();
    expect(code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    expect(expiresAt).toEqual(new Date(T0.getTime() + SETUP_CODE_TTL_MS));

    const [row] = await t.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, "setupCode"));
    expect(row?.value).toEqual({
      hash: hashToken(code.replace("-", "")),
      expiresAt: expiresAt.toISOString(),
    });
    expect(JSON.stringify(row?.value)).not.toContain(code.replace("-", ""));
  });

  it("prints a banner containing the code and no hash", async () => {
    const { code, out } = await issue();
    const text = out.chunks.join("");
    expect(text).toContain(code);
    expect(text).toContain("/setup");
    const stored = await getSetting(t.db, "setupCode");
    expect(stored).toBeDefined();
    expect(text).not.toContain(stored?.hash ?? "x");
    expect(text).not.toContain(hashToken(code.replace("-", "")));
    // Nothing that looks like a SHA-256 digest.
    expect(text).not.toMatch(/[0-9a-f]{32}/);
    expect(setupBanner("ABCD1234", T0)).toContain("ABCD-1234");
  });

  it("leaves a live code alone but replaces an expired one or a forced one", async () => {
    const first = await issue();
    const quiet = capture();
    expect(
      await ensureSetupCode(t.db, {
        now: new Date(T0.getTime() + 1000),
        write: quiet.write,
      }),
    ).toBeNull();
    expect(quiet.chunks).toEqual([]);
    expect((await getSetting(t.db, "setupCode"))?.hash).toBe(
      hashToken(first.code.replace("-", "")),
    );

    const afterExpiry = await ensureSetupCode(t.db, {
      now: new Date(T0.getTime() + SETUP_CODE_TTL_MS),
      write: quiet.write,
    });
    expect(afterExpiry?.code).not.toBe(first.code);
    expect(quiet.chunks.join("")).toContain(afterExpiry?.code);

    const forced = await ensureSetupCode(t.db, {
      now: T0,
      force: true,
      write: quiet.write,
    });
    expect(forced?.code).not.toBe(afterExpiry?.code);
  });

  it("issues nothing, and removes a leftover code, once a user exists", async () => {
    await issue();
    await makeUser(t.db);
    const out = capture();
    expect(
      await ensureSetupCode(t.db, { force: true, write: out.write }),
    ).toBeNull();
    expect(out.chunks).toEqual([]);
    expect(await getSetting(t.db, "setupCode")).toBeUndefined();
  });
});

describe("completeSetup", () => {
  it("creates the owner, signs them in, and consumes the code", async () => {
    const { code } = await issue();
    const result = await completeSetup(
      t.db,
      {
        code: code.toLowerCase(),
        username: "  Owner.One ",
        password: PASSWORD,
        userAgent: "Test UA",
      },
      { now: clockAt(5000) },
    );
    expect(result.username).toBe("owner.one");

    const [user] = await t.db.select().from(users);
    expect(user?.username).toBe("owner.one");
    expect(user?.passwordHash).not.toContain(PASSWORD);
    expect(await verifyPassword(PASSWORD, user?.passwordHash ?? "")).toBe(true);

    const valid = await validateSession(t.db, result.token, clockAt(6000)());
    expect(valid?.user.username).toBe("owner.one");
    const [session] = await t.db.select().from(sessions);
    expect(session?.userAgent).toBe("Test UA");

    expect(await getSetting(t.db, "setupCode")).toBeUndefined();
    expect(await isSetupRequired(t.db)).toBe(false);
  });

  it("can be used only once: a second submission with the same code fails", async () => {
    const { code } = await issue();
    await completeSetup(
      t.db,
      { code, username: "first", password: PASSWORD },
      { now: clockAt(1000) },
    );
    await expect(
      completeSetup(
        t.db,
        { code, username: "second", password: PASSWORD },
        { now: clockAt(2000) },
      ),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await userCount()).toBe(1);
  });

  it("is impossible once any user exists, even with a valid-looking code", async () => {
    const { code } = await issue();
    await makeUser(t.db);
    await expect(
      completeSetup(t.db, { code, username: "intruder", password: PASSWORD }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await userCount()).toBe(1);
  });

  it("creates exactly one user when two submissions race", async () => {
    const { code } = await issue();
    const results = await Promise.allSettled([
      completeSetup(
        t.db,
        { code, username: "alice", password: PASSWORD },
        { now: clockAt(1000) },
      ),
      completeSetup(
        t.db,
        { code, username: "bob", password: PASSWORD },
        { now: clockAt(1000) },
      ),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failure = results.find((r) => r.status === "rejected");
    expect(failure?.status === "rejected" && failure.reason).toBeInstanceOf(
      ConflictError,
    );
    expect(await userCount()).toBe(1);
    expect(await t.db.select().from(sessions)).toHaveLength(1);
  });

  it("creates exactly one user when many submissions race", async () => {
    const { code } = await issue();
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) =>
        completeSetup(
          t.db,
          { code, username: `racer${i}`, password: PASSWORD },
          { now: clockAt(1000) },
        ),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await userCount()).toBe(1);
  });

  it("rejects an expired code", async () => {
    const { code } = await issue();
    await expect(
      completeSetup(
        t.db,
        { code, username: "owner", password: PASSWORD },
        { now: clockAt(SETUP_CODE_TTL_MS) },
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await userCount()).toBe(0);
    // The last moment it is still valid.
    const ok = await completeSetup(
      t.db,
      { code, username: "owner", password: PASSWORD },
      { now: clockAt(SETUP_CODE_TTL_MS - 1) },
    );
    expect(ok.username).toBe("owner");
  });

  it("rejects a wrong code, a missing code and a malformed code, and keeps the real one valid", async () => {
    const { code } = await issue();
    for (const wrong of ["AAAA-AAAA", "", "short", `${code}9`]) {
      await expect(
        completeSetup(
          t.db,
          { code: wrong, username: "owner", password: PASSWORD },
          { now: clockAt(1000) },
        ),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await userCount()).toBe(0);
    expect(await getSetting(t.db, "setupCode")).toBeDefined();
    await completeSetup(
      t.db,
      { code, username: "owner", password: PASSWORD },
      { now: clockAt(1000) },
    );
  });

  it("rejects when no code was ever issued", async () => {
    await expect(
      completeSetup(t.db, {
        code: "ABCD-EFGH",
        username: "owner",
        password: PASSWORD,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("enforces username and password rules without consuming the code", async () => {
    const { code } = await issue();
    const cases: Array<[string, string]> = [
      ["ab", PASSWORD],
      ["x".repeat(33), PASSWORD],
      ["has space", PASSWORD],
      ["bad/char", PASSWORD],
      ["ünïcode", PASSWORD],
      ["owner", "short"],
      ["owner", "p".repeat(201)],
    ];
    for (const [username, password] of cases) {
      await expect(
        completeSetup(
          t.db,
          { code, username, password },
          { now: clockAt(1000) },
        ),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await userCount()).toBe(0);
    expect(await getSetting(t.db, "setupCode")).toBeDefined();

    // Boundaries are accepted: 3 and 32 characters, 10 and 200.
    const ok = await completeSetup(
      t.db,
      { code, username: "a.b", password: "p".repeat(10) },
      { now: clockAt(1000) },
    );
    expect(ok.username).toBe("a.b");
  });

  it("accepts a 32-character username and a 200-character password", async () => {
    const { code } = await issue();
    const username = `${"a".repeat(30)}._`;
    const result = await completeSetup(
      t.db,
      { code, username, password: "p".repeat(200) },
      { now: clockAt(1000) },
    );
    expect(result.username).toBe(username);
  });

  it("stops accepting guesses after repeated wrong codes", async () => {
    await issue();
    const failures = new FailureCounter(3, 15 * 60 * 1000, clockAt(0));
    for (let i = 0; i < 3; i++) {
      await expect(
        completeSetup(
          t.db,
          { code: "AAAA-AAAA", username: "owner", password: PASSWORD },
          { now: clockAt(0), unknownFailures: failures },
        ),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    await expect(
      completeSetup(
        t.db,
        { code: "AAAA-AAAA", username: "owner", password: PASSWORD },
        { now: clockAt(0), unknownFailures: failures },
      ),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });

  it("cannot lock out requests with no address by 10 wrong codes", async () => {
    const { code } = await issue();
    // The default deployment knows no client address; everybody shares one bucket.
    for (let i = 0; i < 25; i++) {
      await expect(
        completeSetup(
          t.db,
          { code: "AAAA-AAAA", username: "owner", password: PASSWORD },
          { now: clockAt(0) },
        ),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    expect(SETUP_UNKNOWN_FAILURE_LIMIT).toBeGreaterThanOrEqual(500);
    const result = await completeSetup(
      t.db,
      { code, username: "owner", password: PASSWORD },
      { now: clockAt(0) },
    );
    expect(result.username).toBe("owner");
  });

  it("counts wrong codes per client, so one address cannot lock the owner out", async () => {
    const { code } = await issue();
    const failures = new FailureCounter(3, 15 * 60 * 1000, clockAt(0));
    const deps = { now: clockAt(0), failures };
    const attacker = "198.51.100.7";
    for (let i = 0; i < 3; i++) {
      await completeSetup(
        t.db,
        {
          code: "AAAA-AAAA",
          username: "owner",
          password: PASSWORD,
          ip: attacker,
        },
        deps,
      ).catch(() => undefined);
    }
    // The attacker is now refused, even with the right code...
    await expect(
      completeSetup(
        t.db,
        { code, username: "owner", password: PASSWORD, ip: attacker },
        deps,
      ),
    ).rejects.toBeInstanceOf(RateLimitedError);
    expect(await userCount()).toBe(0);

    // ...but the owner, from another address, is not.
    const result = await completeSetup(
      t.db,
      { code, username: "owner", password: PASSWORD, ip: "192.0.2.10" },
      deps,
    );
    expect(result.username).toBe("owner");
    expect(await userCount()).toBe(1);
  });

  it("keys IPv6 clients by their /64", async () => {
    await issue();
    const failures = new FailureCounter(2, 15 * 60 * 1000, clockAt(0));
    const deps = { now: clockAt(0), failures };
    for (const ip of ["2001:db8::1", "2001:db8::2"]) {
      await completeSetup(
        t.db,
        { code: "AAAA-AAAA", username: "owner", password: PASSWORD, ip },
        deps,
      ).catch(() => undefined);
    }
    await expect(
      completeSetup(
        t.db,
        {
          code: "AAAA-AAAA",
          username: "owner",
          password: PASSWORD,
          ip: "2001:db8::3",
        },
        deps,
      ),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });

  it("does not let an unknown address use up a known client's allowance", async () => {
    const { code } = await issue();
    const failures = new FailureCounter(2, 15 * 60 * 1000, clockAt(0));
    const deps = { now: clockAt(0), failures, unknownFailures: failures };
    for (let i = 0; i < 2; i++) {
      await completeSetup(
        t.db,
        { code: "AAAA-AAAA", username: "owner", password: PASSWORD },
        deps,
      ).catch(() => undefined);
    }
    const result = await completeSetup(
      t.db,
      { code, username: "owner", password: PASSWORD, ip: "192.0.2.10" },
      deps,
    );
    expect(result.username).toBe("owner");
  });
});
