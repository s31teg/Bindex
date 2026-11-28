import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeUser } from "../../../test/helpers/factories";
import { sessions } from "../db/schema";
import {
  createSession,
  listSessions,
  purgeExpiredSessions,
  revokeOtherSessions,
  revokeSession,
  revokeSessionByToken,
  SESSION_LIFETIME_MS,
  SESSION_TOUCH_INTERVAL_MS,
  validateSession,
} from "./sessions";
import { hashToken } from "./tokens";

const t = setupTestDb();
beforeEach(() => resetData(t.db));

const T0 = new Date("2030-01-01T00:00:00.000Z");
const after = (base: Date, ms: number) => new Date(base.getTime() + ms);
const HOUR = SESSION_TOUCH_INTERVAL_MS;
const DAY = 24 * HOUR;

async function storedRow(token: string) {
  const [row] = await t.db
    .select()
    .from(sessions)
    .where(eq(sessions.tokenHash, hashToken(token)));
  return row;
}

describe("createSession", () => {
  it("stores only the SHA-256, a 90-day expiry and the user agent", async () => {
    const user = await makeUser(t.db);
    const issued = await createSession(t.db, user.id, {
      userAgent: "Mozilla/5.0 (Test)",
      now: T0,
    });
    expect(issued.expiresAt).toEqual(after(T0, 90 * DAY));
    expect(SESSION_LIFETIME_MS).toBe(90 * DAY);

    const row = await storedRow(issued.token);
    expect(row?.id).toBe(issued.sessionId);
    expect(row?.tokenHash).toBe(hashToken(issued.token));
    expect(row?.tokenHash).not.toContain(issued.token);
    expect(row?.userAgent).toBe("Mozilla/5.0 (Test)");
    expect(row?.expiresAt).toEqual(after(T0, 90 * DAY));
    expect(row?.lastSeenAt).toEqual(T0);
  });

  it("gives every session its own token", async () => {
    const user = await makeUser(t.db);
    const a = await createSession(t.db, user.id, { now: T0 });
    const b = await createSession(t.db, user.id, { now: T0 });
    expect(a.token).not.toBe(b.token);
  });

  it("truncates an absurdly long user agent", async () => {
    const user = await makeUser(t.db);
    const issued = await createSession(t.db, user.id, {
      userAgent: "x".repeat(5000),
      now: T0,
    });
    expect((await storedRow(issued.token))?.userAgent).toHaveLength(512);
  });
});

describe("validateSession", () => {
  it("returns the user for a valid token", async () => {
    const user = await makeUser(t.db, { username: "owner" });
    const issued = await createSession(t.db, user.id, { now: T0 });
    const result = await validateSession(t.db, issued.token, after(T0, 1000));
    expect(result?.user).toEqual({ id: user.id, username: "owner" });
    expect(result?.session.id).toBe(issued.sessionId);
  });

  it("rejects unknown, empty and oversized tokens", async () => {
    expect(await validateSession(t.db, "not-a-real-token", T0)).toBeNull();
    expect(await validateSession(t.db, "", T0)).toBeNull();
    expect(await validateSession(t.db, undefined, T0)).toBeNull();
    expect(await validateSession(t.db, "a".repeat(1000), T0)).toBeNull();
  });

  it("rejects a token whose hash was presented instead of the token", async () => {
    const user = await makeUser(t.db);
    const issued = await createSession(t.db, user.id, { now: T0 });
    expect(await validateSession(t.db, hashToken(issued.token), T0)).toBeNull();
  });

  it("rejects an expired session, exactly at the expiry instant too", async () => {
    const user = await makeUser(t.db);
    // Each check gets its own session, because a successful check slides it.
    const check = async (offset: number) => {
      const issued = await createSession(t.db, user.id, { now: T0 });
      return validateSession(t.db, issued.token, after(T0, offset));
    };
    expect(await check(90 * DAY - 1)).not.toBeNull();
    expect(await check(90 * DAY)).toBeNull();
    expect(await check(91 * DAY)).toBeNull();
  });

  it("does not write within the hour", async () => {
    const user = await makeUser(t.db);
    const issued = await createSession(t.db, user.id, { now: T0 });
    await validateSession(t.db, issued.token, after(T0, HOUR - 1));
    const row = await storedRow(issued.token);
    expect(row?.lastSeenAt).toEqual(T0);
    expect(row?.expiresAt).toEqual(after(T0, 90 * DAY));
  });

  it("slides the expiry and last_seen_at once an hour has passed", async () => {
    const user = await makeUser(t.db);
    const issued = await createSession(t.db, user.id, { now: T0 });
    const later = after(T0, 10 * DAY);
    const result = await validateSession(t.db, issued.token, later);
    expect(result?.session.expiresAt).toEqual(after(later, 90 * DAY));
    const row = await storedRow(issued.token);
    expect(row?.lastSeenAt).toEqual(later);
    expect(row?.expiresAt).toEqual(after(later, 90 * DAY));

    // And again within the hour: untouched.
    await validateSession(t.db, issued.token, after(later, 30 * 60 * 1000));
    expect((await storedRow(issued.token))?.lastSeenAt).toEqual(later);
  });

  it("keeps a regularly used session alive past the original 90 days", async () => {
    const user = await makeUser(t.db);
    const issued = await createSession(t.db, user.id, { now: T0 });
    let now = T0;
    for (let week = 1; week <= 20; week++) {
      now = after(T0, week * 7 * DAY);
      expect(await validateSession(t.db, issued.token, now)).not.toBeNull();
    }
    expect(after(T0, 140 * DAY).getTime()).toBeGreaterThan(
      after(T0, 90 * DAY).getTime(),
    );
  });

  it("does not resurrect an expired session by touching it", async () => {
    const user = await makeUser(t.db);
    const issued = await createSession(t.db, user.id, { now: T0 });
    await validateSession(t.db, issued.token, after(T0, 100 * DAY));
    expect((await storedRow(issued.token))?.expiresAt).toEqual(
      after(T0, 90 * DAY),
    );
  });
});

describe("revoking", () => {
  it("revokeSession removes one session of that user only", async () => {
    const user = await makeUser(t.db);
    const other = await makeUser(t.db);
    const mine = await createSession(t.db, user.id, { now: T0 });
    const theirs = await createSession(t.db, other.id, { now: T0 });

    expect(await revokeSession(t.db, user.id, theirs.sessionId)).toBe(false);
    expect(await validateSession(t.db, theirs.token, T0)).not.toBeNull();

    expect(await revokeSession(t.db, user.id, mine.sessionId)).toBe(true);
    expect(await validateSession(t.db, mine.token, T0)).toBeNull();
    expect(await revokeSession(t.db, user.id, mine.sessionId)).toBe(false);
  });

  it("revokeSessionByToken signs a browser out", async () => {
    const user = await makeUser(t.db);
    const issued = await createSession(t.db, user.id, { now: T0 });
    expect(await revokeSessionByToken(t.db, issued.token)).toBe(true);
    expect(await validateSession(t.db, issued.token, T0)).toBeNull();
    expect(await revokeSessionByToken(t.db, issued.token)).toBe(false);
    expect(await revokeSessionByToken(t.db, "")).toBe(false);
  });

  it("revokeOtherSessions keeps the current session and other users' sessions", async () => {
    const user = await makeUser(t.db);
    const other = await makeUser(t.db);
    const current = await createSession(t.db, user.id, { now: T0 });
    const a = await createSession(t.db, user.id, { now: T0 });
    const b = await createSession(t.db, user.id, { now: T0 });
    const stranger = await createSession(t.db, other.id, { now: T0 });

    expect(await revokeOtherSessions(t.db, user.id, current.sessionId)).toBe(2);
    expect(await validateSession(t.db, current.token, T0)).not.toBeNull();
    expect(await validateSession(t.db, a.token, T0)).toBeNull();
    expect(await validateSession(t.db, b.token, T0)).toBeNull();
    expect(await validateSession(t.db, stranger.token, T0)).not.toBeNull();
  });

  it("revokeOtherSessions with no current session revokes them all", async () => {
    const user = await makeUser(t.db);
    await createSession(t.db, user.id, { now: T0 });
    await createSession(t.db, user.id, { now: T0 });
    expect(await revokeOtherSessions(t.db, user.id, null)).toBe(2);
  });
});

describe("listSessions", () => {
  it("lists live sessions with the current one marked and no hashes", async () => {
    const user = await makeUser(t.db);
    const old = await createSession(t.db, user.id, {
      userAgent: "Old phone",
      now: T0,
    });
    const current = await createSession(t.db, user.id, {
      userAgent: "Laptop",
      now: after(T0, HOUR),
    });
    const expired = await createSession(t.db, user.id, {
      now: after(T0, -100 * DAY),
    });
    const now = after(T0, 2 * HOUR);

    const list = await listSessions(t.db, user.id, {
      currentSessionId: current.sessionId,
      now,
    });
    expect(list.map((s) => s.id)).toEqual([current.sessionId, old.sessionId]);
    expect(list.map((s) => s.current)).toEqual([true, false]);
    expect(list.map((s) => s.userAgent)).toEqual(["Laptop", "Old phone"]);
    expect(list.map((s) => s.id)).not.toContain(expired.sessionId);
    expect(JSON.stringify(list)).not.toContain("tokenHash");
    expect(JSON.stringify(list)).not.toContain(hashToken(current.token));
  });
});

describe("purgeExpiredSessions", () => {
  it("deletes only expired rows", async () => {
    const user = await makeUser(t.db);
    const live = await createSession(t.db, user.id, { now: T0 });
    const dead = await createSession(t.db, user.id, {
      now: after(T0, -100 * DAY),
    });
    expect(await purgeExpiredSessions(t.db, T0)).toBe(1);
    expect(await storedRow(dead.token)).toBeUndefined();
    expect(await storedRow(live.token)).toBeDefined();
    expect(await purgeExpiredSessions(t.db, T0)).toBe(0);
  });
});
