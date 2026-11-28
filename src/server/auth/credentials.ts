import "server-only";
import { z } from "zod";

/** Username and password rules shared by first-run setup and password changes. */

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 32;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;

/** Trimmed and lower-cased: the form in which usernames are stored and looked up. */
export function normaliseUsername(input: string): string {
  return input.trim().toLowerCase();
}

export const usernameSchema = z
  .string()
  .transform(normaliseUsername)
  .pipe(
    z
      .string()
      .min(USERNAME_MIN, `Username must be at least ${USERNAME_MIN} characters`)
      .max(USERNAME_MAX, `Username must be at most ${USERNAME_MAX} characters`)
      .regex(
        /^[a-z0-9._-]+$/,
        "Username may contain only letters, digits, dots, underscores and hyphens",
      ),
  );

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `Password must be at least ${PASSWORD_MIN} characters`)
  .max(PASSWORD_MAX, `Password must be at most ${PASSWORD_MAX} characters`);
