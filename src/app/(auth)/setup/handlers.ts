import "server-only";
import { z } from "zod";
import { passwordSchema, usernameSchema } from "@/server/auth/credentials";
import {
  type CompleteSetupInput,
  completeSetup,
  type SetupDeps,
} from "@/server/auth/setup";
import type { Database } from "@/server/db/types";

/** What the first-run form sends. The password is typed twice. */
export const setupSchema = z
  .object({
    code: z.string().trim().min(1, "Enter the setup code from the log").max(32),
    username: usernameSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match",
  });

export type SetupRequest = { ip: string | null; userAgent: string | null };

/** Claims the instance and returns the cookie token for the new session. */
export async function performSetup(
  db: Database,
  data: z.output<typeof setupSchema>,
  request: SetupRequest,
  deps?: SetupDeps,
): Promise<{ token: string; username: string }> {
  const input: CompleteSetupInput = {
    code: data.code,
    username: data.username,
    password: data.password,
    ip: request.ip,
    userAgent: request.userAgent,
  };
  const issued = await completeSetup(db, input, deps);
  return { token: issued.token, username: issued.username };
}
