import { appSettings } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { AUD, TEAM } from "./access";

/** Writes the signInOff row directly, the way only the tests may. */
export async function writeSignInRow(
  db: Database,
  value: Record<string, unknown>,
): Promise<void> {
  await db
    .insert(appSettings)
    .values({ key: "signInOff", value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } });
}

export const SINCE = "2026-11-29T10:00:00.000Z";
export const OPEN_HOST = "bindex.example.com";

/** A valid home-network row for `ownerId`. */
export const networkRow = (
  ownerId: string,
  addresses: string[] = [OPEN_HOST],
) => ({ mode: "network", since: SINCE, ownerId, addresses });

/** A valid Access row for `ownerId`, for the example team and audience. */
export const accessRow = (
  ownerId: string,
  addresses: string[] = [OPEN_HOST],
  access: { teamDomain: string; aud: string } = { teamDomain: TEAM, aud: AUD },
) => ({ mode: "access", since: SINCE, ownerId, addresses, access });

/** The environment of an Access-mode server. */
export const ACCESS_ENV = {
  BINDEX_ACCESS_TEAM_DOMAIN: TEAM,
  BINDEX_ACCESS_AUD: AUD,
};
