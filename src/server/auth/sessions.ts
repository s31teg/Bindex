import "server-only";
import { and, desc, eq, gt, lte, ne } from "drizzle-orm";
import { sessions, users } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { generateSessionToken, hashToken } from "./tokens";

/**
 * Browser sessions. The cookie holds a random token; the database holds only
 * its SHA-256. A session lasts 90 days from the last time it was used, and the
 * expiry is moved forward at most once an hour so that a page view is not a
 * database write. Every function takes the current time as an optional
 * argument so tests can run on a fake clock.
 */

export const SESSION_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;
/** A session's last_seen_at and expiry are rewritten at most this often. */
export const SESSION_TOUCH_INTERVAL_MS = 60 * 60 * 1000;

const MAX_USER_AGENT_LENGTH = 512;
const MAX_TOKEN_LENGTH = 256;

export type SessionIssue = {
  /** The plaintext cookie value. It is not stored anywhere. */
  token: string;
  sessionId: string;
  userId: string;
  expiresAt: Date;
};

export type AuthUser = { id: string; username: string };

export type ValidSession = {
  session: { id: string; expiresAt: Date; lastSeenAt: Date };
  user: AuthUser;
};

export type SessionSummary = {
  id: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  userAgent: string | null;
  /** True for the session the caller named as current. */
  current: boolean;
};

/** Starts a session for a user and returns the token to put in the cookie. */
export async function createSession(
  db: Database,
  userId: string,
  options: { userAgent?: string | null; now?: Date } = {},
): Promise<SessionIssue> {
  const now = options.now ?? new Date();
  const { token, hash } = generateSessionToken();
  const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);
  const userAgent = options.userAgent?.slice(0, MAX_USER_AGENT_LENGTH) || null;
  const [row] = await db
    .insert(sessions)
    .values({
      userId,
      tokenHash: hash,
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
      userAgent,
    })
    .returning({ id: sessions.id });
  if (!row) throw new Error("session insert returned no row");
  return { token, sessionId: row.id, userId, expiresAt };
}

/**
 * The session and user for a presented cookie token, or null when the token is
 * unknown or expired. Slides the expiry (and last_seen_at) forward when the
 * session was last touched an hour or more ago.
 */
export async function validateSession(
  db: Database,
  token: string | null | undefined,
  now: Date = new Date(),
): Promise<ValidSession | null> {
  if (!token || token.length > MAX_TOKEN_LENGTH) return null;
  const [row] = await db
    .select({
      id: sessions.id,
      expiresAt: sessions.expiresAt,
      lastSeenAt: sessions.lastSeenAt,
      userId: users.id,
      username: users.username,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, hashToken(token)));
  if (!row) return null;
  if (row.expiresAt.getTime() <= now.getTime()) return null;

  let { expiresAt, lastSeenAt } = row;
  const staleBefore = new Date(now.getTime() - SESSION_TOUCH_INTERVAL_MS);
  if (row.lastSeenAt.getTime() <= staleBefore.getTime()) {
    const slid = new Date(now.getTime() + SESSION_LIFETIME_MS);
    // The condition repeats the staleness test so that two requests racing
    // here write once.
    await db
      .update(sessions)
      .set({ lastSeenAt: now, expiresAt: slid })
      .where(
        and(eq(sessions.id, row.id), lte(sessions.lastSeenAt, staleBefore)),
      );
    expiresAt = slid;
    lastSeenAt = now;
  }
  return {
    session: { id: row.id, expiresAt, lastSeenAt },
    user: { id: row.userId, username: row.username },
  };
}

/** Revokes one of a user's sessions by id. True when a session was removed. */
export async function revokeSession(
  db: Database,
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const removed = await db
    .delete(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
    .returning({ id: sessions.id });
  return removed.length > 0;
}

/** Revokes the session a cookie token belongs to (logout). True when one was removed. */
export async function revokeSessionByToken(
  db: Database,
  token: string,
): Promise<boolean> {
  if (!token || token.length > MAX_TOKEN_LENGTH) return false;
  const removed = await db
    .delete(sessions)
    .where(eq(sessions.tokenHash, hashToken(token)))
    .returning({ id: sessions.id });
  return removed.length > 0;
}

/**
 * Revokes every session of a user except `keepSessionId` ("sign out
 * everywhere else"). With null it revokes them all. Returns how many went.
 */
export async function revokeOtherSessions(
  db: Database,
  userId: string,
  keepSessionId: string | null,
): Promise<number> {
  const removed = await db
    .delete(sessions)
    .where(
      keepSessionId
        ? and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId))
        : eq(sessions.userId, userId),
    )
    .returning({ id: sessions.id });
  return removed.length;
}

/** A user's live (unexpired) sessions, most recently used first. Never includes the token hash. */
export async function listSessions(
  db: Database,
  userId: string,
  options: { currentSessionId?: string | null; now?: Date } = {},
): Promise<SessionSummary[]> {
  const now = options.now ?? new Date();
  const rows = await db
    .select({
      id: sessions.id,
      createdAt: sessions.createdAt,
      lastSeenAt: sessions.lastSeenAt,
      expiresAt: sessions.expiresAt,
      userAgent: sessions.userAgent,
    })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now)))
    .orderBy(desc(sessions.lastSeenAt));
  return rows.map((row) => ({
    ...row,
    current: row.id === options.currentSessionId,
  }));
}

/** Deletes expired sessions; returns how many. Housekeeping calls this. */
export async function purgeExpiredSessions(
  db: Database,
  now: Date = new Date(),
): Promise<number> {
  const removed = await db
    .delete(sessions)
    .where(lte(sessions.expiresAt, now))
    .returning({ id: sessions.id });
  return removed.length;
}
