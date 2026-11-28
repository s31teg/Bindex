import "server-only";
import type { Database } from "@/server/db/types";
import { getEnv } from "@/server/env";
import { getPublicBaseUrl } from "@/server/services/settings";

/**
 * The address labels carry, or null. Like the printing service it reads the
 * environment only if that is valid, so a missing DATABASE_URL (tests) is
 * "no environment value" rather than a crash.
 */
export async function labelBaseUrl(db: Database): Promise<string | null> {
  let env: { PUBLIC_BASE_URL?: string | undefined };
  try {
    env = getEnv();
  } catch {
    env = {};
  }
  return getPublicBaseUrl(db, env);
}
