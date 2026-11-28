import "server-only";
import { z } from "zod";
import { type LoginDeps, login } from "@/server/auth/login";
import { validateSession } from "@/server/auth/sessions";
import type { Database } from "@/server/db/types";

/** What the sign-in form sends. Rules for a real username and password live in the services. */
export const loginSchema = z.object({
  username: z.string().trim().min(1, "Enter your username").max(64),
  password: z.string().min(1, "Enter your password").max(200),
});

export type LoginRequest = {
  /** From `clientIp(headers)`; null when the address cannot be told. */
  ip: string | null;
  userAgent: string | null;
  /** The known-device cookie the browser sent, if any. */
  deviceToken?: string | null;
};

/** Signs in and returns the cookie token. Wrong credentials and rate limits throw typed errors. */
export async function performLogin(
  db: Database,
  data: z.output<typeof loginSchema>,
  request: LoginRequest,
  deps?: LoginDeps,
): Promise<{ token: string; deviceToken: string }> {
  const issued = await login(
    db,
    {
      username: data.username,
      password: data.password,
      ip: request.ip,
      userAgent: request.userAgent,
      deviceToken: request.deviceToken,
    },
    deps,
  );
  return { token: issued.token, deviceToken: issued.deviceToken };
}

/**
 * True when the browser's cookie token belongs to a live session. The sign-in
 * page clears a cookie for which this is false.
 */
export async function isLiveSessionToken(
  db: Database,
  token: string | undefined,
): Promise<boolean> {
  return (await validateSession(db, token)) !== null;
}
