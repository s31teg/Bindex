import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * "Known device" token. A browser that has signed in as a user before holds a
 * signed token for that user, and a sign-in that carries it skips the
 * per-username failure limit (see login.ts). Without this, anyone who knows
 * the username could keep the limit tripped for ever with about 50 wrong
 * guesses an hour and stop the owner's own phone from signing in.
 *
 *   <user id>.<issued at, seconds>.<base64url HMAC-SHA256>
 *
 * The key is the user's password hash, so changing the password (or a CLI
 * reset) retires every token at once, and the app needs no extra secret or
 * table. A token proves "this browser signed in before", nothing more: the
 * password is still required.
 */

export const DEVICE_TOKEN_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

type DeviceUser = { id: string; passwordHash: string };

function signature(user: DeviceUser, issuedAt: number): string {
  return createHmac("sha256", user.passwordHash)
    .update(`bindex-device:${user.id}:${issuedAt}`)
    .digest("base64url");
}

/** A fresh token for `user`, valid for a year from `now`. */
export function issueDeviceToken(user: DeviceUser, now: Date): string {
  const issuedAt = Math.floor(now.getTime() / 1000);
  return `${user.id}.${issuedAt}.${signature(user, issuedAt)}`;
}

/** True when `token` was issued to this user, under this password, within the last year. */
export function isKnownDevice(
  token: string | null | undefined,
  user: DeviceUser | undefined,
  now: Date,
): boolean {
  if (!token || !user || token.length > 200) return false;
  const [id, issued, mac, extra] = token.split(".");
  if (extra !== undefined || id !== user.id || !issued || !mac) return false;
  if (!/^\d{1,12}$/.test(issued)) return false;
  const issuedAt = Number(issued);
  const age = Math.floor(now.getTime() / 1000) - issuedAt;
  if (age < -60 || age > DEVICE_TOKEN_MAX_AGE_SECONDS) return false;
  const expected = Buffer.from(signature(user, issuedAt));
  const given = Buffer.from(mac);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
