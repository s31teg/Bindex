import type { ActionResult } from "@/server/actions";

/**
 * What a form action hands back to `useActionState`. Plain data only: it
 * crosses to the client. Secrets are never put in `values`; a password field
 * is left empty after a failed attempt.
 */
export type FormState =
  | { status: "idle" }
  | {
      status: "error";
      /** A message for the whole form (wrong password, rate limit). */
      message?: string;
      /** One message per field, keyed by the field's name. */
      fields: Record<string, string>;
      /** The non-secret values to put back in the fields. */
      values: Record<string, string>;
    }
  | { status: "success"; message: string };

export const IDLE: FormState = { status: "idle" };

/** "12 seconds", "1 minute", "13 minutes", "2 hours": how long to wait, in words. */
export function waitPhrase(seconds: number): string {
  const s = Math.max(1, Math.ceil(seconds));
  if (s < 60) return s === 1 ? "1 second" : `${s} seconds`;
  const minutes = Math.ceil(s / 60);
  if (minutes < 60) return minutes === 1 ? "1 minute" : `${minutes} minutes`;
  const hours = Math.ceil(minutes / 60);
  return hours === 1 ? "1 hour" : `${hours} hours`;
}

export type ErrorWording = {
  /** Replaces the message for an `unauthorised` failure (sign-in: one neutral line). */
  unauthorised?: string;
};

/**
 * Turns a failed ActionResult into form state: a rate limit says how long to
 * wait, validation failures keep their per-field messages, anything else shows
 * the server's message.
 */
export function errorState(
  result: Extract<ActionResult<unknown>, { ok: false }>,
  values: Record<string, string>,
  wording: ErrorWording = {},
): Extract<FormState, { status: "error" }> {
  const { error } = result;
  const fields = error.fields ?? {};
  if (error.code === "rate_limited") {
    const wait = Number(
      (error.details as { retryAfterSeconds?: unknown } | undefined)
        ?.retryAfterSeconds,
    );
    return {
      status: "error",
      message: Number.isFinite(wait)
        ? `Too many attempts. Try again in ${waitPhrase(wait)}.`
        : "Too many attempts. Wait a few minutes and try again.",
      fields: {},
      values,
    };
  }
  if (error.code === "unauthorised" && wording.unauthorised) {
    return {
      status: "error",
      message: wording.unauthorised,
      fields: {},
      values,
    };
  }
  if (error.code === "validation_error" && Object.keys(fields).length > 0) {
    return { status: "error", fields, values };
  }
  if (error.code === "internal_error") {
    return {
      status: "error",
      message: "Something went wrong. Try again.",
      fields: {},
      values,
    };
  }
  return { status: "error", message: error.message, fields, values };
}

/** A form field as a trimmed-or-raw string; a missing or file field is "". */
export function formString(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}
