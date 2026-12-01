import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { baseUrlSchema } from "@/lib/base-url";
import { DEFAULT_MIN_QTY_MAX } from "@/lib/default-minimum";
import { LABEL_SIZES } from "@/lib/labels/sizes";
import {
  accessAudSchema,
  accessTeamDomainSchema,
} from "@/server/auth/cloudflare-access";
import { openAddressSchema } from "@/server/auth/request-addresses";
import { appSettings } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { type Env, getEnv } from "@/server/env";
import { validationFromZod } from "@/server/errors";
import { storeHostSchema } from "./store/config";

/**
 * Typed access to non-secret settings stored in app_settings (key, jsonb).
 * Every key has a zod schema; values are validated on the way in and on the way
 * out, so callers get a typed value or nothing. Add a setting by adding a
 * definition below. Secrets never belong here.
 */

export const settingDefinitions = {
  /** Origin encoded into label QR codes. */
  publicBaseUrl: baseUrlSchema,
  /**
   * Host of the supplier's store (default "store.bambulab.com", see
   * `getStoreHost` in services/store). Outbound supplier requests may go only
   * to this host and its regional siblings.
   */
  storeHost: storeHostSchema,
  /** Whether the 50 x 40 mm label can be printed too. Unset means off. */
  largeLabels: z.boolean(),
  /**
   * What a label popup does after a label is sent: close after a moment, or
   * stay open. Unset means close.
   */
  labelSheetAfterPrint: z.enum(["close", "stay"]),
  /**
   * The default minimum: a part with no minimum of its own is low at or
   * below it. Unset means no default (such a part is never low). Tools never
   * take it. See src/server/services/minimum.ts.
   */
  defaultMinQty: z.number().int().min(1).max(DEFAULT_MIN_QTY_MAX),
  /**
   * Which roll each printer holds, as the owner said: printer id to label
   * size. A printer missing from it holds the 35 x 15 mm roll. Only read while
   * `largeLabels` is on.
   */
  labelRolls: z.record(z.uuid(), z.enum(LABEL_SIZES)),
  /**
   * Sign-in is off while this row exists, names the one account and matches
   * the Access variables (src/server/auth/sign-in.ts, the only writer). Its
   * `mode` is the kind of off: behind Cloudflare Access (with the team domain
   * and audience in force then) or on a home network.
   */
  signInOff: z.discriminatedUnion("mode", [
    z
      .object({
        mode: z.literal("network"),
        since: z.iso.datetime(),
        ownerId: z.uuid(),
        addresses: z.array(openAddressSchema).max(20),
      })
      .strict(),
    z
      .object({
        mode: z.literal("access"),
        since: z.iso.datetime(),
        ownerId: z.uuid(),
        addresses: z.array(openAddressSchema).max(20),
        access: z
          .object({ teamDomain: accessTeamDomainSchema, aud: accessAudSchema })
          .strict(),
      })
      .strict(),
  ]),
  /**
   * When Anthropic last said the API key's account has no credit; cleared by
   * the next reading that works. Not a secret.
   */
  visionCreditProblemAt: z.iso.datetime(),
  /**
   * First-run setup code: only the SHA-256 of the code and its expiry are
   * stored. Present only while no user exists (src/server/auth/setup.ts).
   */
  setupCode: z.object({
    hash: z.string().regex(/^[0-9a-f]{64}$/),
    expiresAt: z.iso.datetime(),
  }),
} satisfies Record<string, z.ZodType>;

export type SettingKey = keyof typeof settingDefinitions;
export type SettingValue<K extends SettingKey> = z.output<
  (typeof settingDefinitions)[K]
>;
export type SettingInput<K extends SettingKey> = z.input<
  (typeof settingDefinitions)[K]
>;

/**
 * The stored value, or undefined when it is unset. A stored value that no
 * longer passes its schema is treated as unset rather than breaking pages.
 */
export async function getSetting<K extends SettingKey>(
  db: Database,
  key: K,
): Promise<SettingValue<K> | undefined> {
  const [row] = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, key));
  if (!row) return undefined;
  const parsed = settingDefinitions[key].safeParse(row.value);
  return parsed.success ? (parsed.data as SettingValue<K>) : undefined;
}

/** Validates and stores a value; returns the canonical value that was stored. */
export async function setSetting<K extends SettingKey>(
  db: Database,
  key: K,
  value: SettingInput<K>,
): Promise<SettingValue<K>> {
  const parsed = settingDefinitions[key].safeParse(value);
  if (!parsed.success) {
    throw validationFromZod(parsed.error, `Invalid value for setting "${key}"`);
  }
  await db
    .insert(appSettings)
    .values({ key, value: parsed.data })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: parsed.data, updatedAt: new Date() },
    });
  return parsed.data as SettingValue<K>;
}

/** Removes a stored value, so the setting reads as unset again. */
export async function clearSetting(
  db: Database,
  key: SettingKey,
): Promise<void> {
  await db.delete(appSettings).where(eq(appSettings.key, key));
}

/**
 * The address label QR codes are built on: the stored setting if present,
 * otherwise the PUBLIC_BASE_URL environment variable (validated and made
 * canonical by env.ts), otherwise null. The setting wins so it can be changed
 * from the UI without redeploying. Pass `env` to override the environment, as
 * tests do.
 */
export async function getPublicBaseUrl(
  db: Database,
  env: Pick<Env, "PUBLIC_BASE_URL"> = getEnv(),
): Promise<string | null> {
  const stored = await getSetting(db, "publicBaseUrl");
  if (stored) return stored;
  return env.PUBLIC_BASE_URL ?? null;
}
