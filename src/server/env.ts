import "server-only";
import { z } from "zod";
import { baseUrlSchema } from "@/lib/base-url";
import {
  normaliseAud,
  normaliseTeamDomain,
} from "@/server/auth/cloudflare-access";

/**
 * Environment configuration, validated with zod.
 *
 * Nothing here runs at import time: `next build` imports server modules while
 * no database exists, so the schema is only evaluated when `getEnv()` is
 * called at runtime. Variables that are set but empty (for example a Compose
 * pass-through of an unset host variable) are treated as unset.
 */

const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(emptyToUndefined, schema.optional());

const TRUSTED_PROXY_HOPS_MESSAGE =
  "TRUSTED_PROXY_HOPS must be a whole number from 0 to 10";

/** The values of BINDEX_SIGN_IN that keep sign-in on. No value turns it off. */
export const SIGN_IN_FORCE_VALUES: ReadonlySet<string> = new Set([
  "always",
  "true",
  "yes",
  "on",
  "1",
]);

export const BINDEX_SIGN_IN_MESSAGE =
  'BINDEX_SIGN_IN can only be "always" (or true, yes, on, 1), or left unset. No value turns sign-in off: that is done in Settings > Account, with the password.';

export const BINDEX_ACCESS_MESSAGE =
  "BINDEX_ACCESS_TEAM_DOMAIN must be your Cloudflare Access team domain, such as example-team.cloudflareaccess.com, and BINDEX_ACCESS_AUD the Audience (AUD) tag of the Access application in front of Bindex, 64 hexadecimal characters. Set both or neither.";

export const envSchema = z
  .object({
    /** PostgreSQL connection string. Required whenever the database is used. */
    DATABASE_URL: z.preprocess(
      emptyToUndefined,
      z
        .string({ error: "DATABASE_URL is required" })
        .regex(/^postgres(ql)?:\/\//, "DATABASE_URL must be a postgres:// URL"),
    ),
    /** Public origin of the app, used in label QR codes: http(s), no path. */
    PUBLIC_BASE_URL: optional(baseUrlSchema),
    /** Directory for stored photos. */
    MEDIA_DIR: z.preprocess(
      emptyToUndefined,
      z.string().default("/data/media"),
    ),
    /** Enables reading packaging photos with a vision model. */
    ANTHROPIC_API_KEY: optional(z.string()),
    /** Overrides the vision model identifier. */
    BINDEX_VISION_MODEL: optional(z.string()),
    /**
     * How many reverse proxies in front of the app are trusted to report the
     * client address (see src/server/auth/client-ip.ts). 0 to 10; unset means 0
     * (no proxy is trusted).
     */
    TRUSTED_PROXY_HOPS: optional(
      z.coerce
        .number({ error: TRUSTED_PROXY_HOPS_MESSAGE })
        .int(TRUSTED_PROXY_HOPS_MESSAGE)
        .min(0, TRUSTED_PROXY_HOPS_MESSAGE)
        .max(10, TRUSTED_PROXY_HOPS_MESSAGE),
    ),
    LOG_LEVEL: z.preprocess(
      emptyToUndefined,
      z.enum(["debug", "info", "warn", "error"]).default("info"),
    ),
    /** Keeps sign-in on whatever Settings > Account says. See src/server/auth/sign-in.ts. */
    BINDEX_SIGN_IN: optional(
      z
        .string()
        .refine(
          (value) => SIGN_IN_FORCE_VALUES.has(value.trim().toLowerCase()),
          BINDEX_SIGN_IN_MESSAGE,
        ),
    ),
    /** Cloudflare Access team domain, such as example-team.cloudflareaccess.com. See src/server/auth/cloudflare-access.ts. */
    BINDEX_ACCESS_TEAM_DOMAIN: optional(
      z
        .string()
        .refine(
          (value) => normaliseTeamDomain(value) !== null,
          BINDEX_ACCESS_MESSAGE,
        ),
    ),
    /** The Access application's Audience (AUD) tag. */
    BINDEX_ACCESS_AUD: optional(
      z
        .string()
        .refine((value) => normaliseAud(value) !== null, BINDEX_ACCESS_MESSAGE),
    ),
  })
  .superRefine((env, context) => {
    const team = env.BINDEX_ACCESS_TEAM_DOMAIN;
    const aud = env.BINDEX_ACCESS_AUD;
    if ((team === undefined) !== (aud === undefined)) {
      context.addIssue({
        code: "custom",
        path: [
          team === undefined
            ? "BINDEX_ACCESS_TEAM_DOMAIN"
            : "BINDEX_ACCESS_AUD",
        ],
        message: BINDEX_ACCESS_MESSAGE,
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** One invalid variable: its name and why, never the value it was given. */
export type EnvIssue = { variable: string; reason: string };

/**
 * Thrown by parseEnv for an invalid environment. The message lists every
 * variable and reason; `issues` carries the same as data, so a caller can log
 * the names without risking a value.
 */
export class EnvError extends Error {
  readonly issues: EnvIssue[];

  constructor(issues: EnvIssue[]) {
    const details = issues
      .map((issue) => `  - ${issue.variable}: ${issue.reason}`)
      .join("\n");
    super(`Invalid environment configuration:\n${details}`);
    this.name = "EnvError";
    this.issues = issues;
  }
}

/** Parses a given environment object. Throws an EnvError if it is invalid. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new EnvError(
      result.error.issues.map((issue) => ({
        variable: issue.path.join(".") || "(root)",
        reason: issue.message,
      })),
    );
  }
  return result.data;
}

let cached: Env | undefined;

/** Lazily parsed, memoised `process.env`. Call it at request time, not at import time. */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

/** Test helper: forget the memoised value. */
export function resetEnvCache(): void {
  cached = undefined;
}
