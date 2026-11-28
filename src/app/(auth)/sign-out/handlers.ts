import "server-only";
import { z } from "zod";
import { logout } from "@/server/auth/login";
import type { Database } from "@/server/db/types";

export const signOutSchema = z.object({});

/** Revokes the session the cookie token belongs to. An unknown or missing token is fine. */
export async function performSignOut(
  db: Database,
  token: string | undefined,
): Promise<void> {
  if (token) await logout(db, token);
}
