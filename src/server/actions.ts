import "server-only";
import type { z } from "zod";
import { requireUser } from "@/server/auth/guards";
import type { AuthUser } from "@/server/auth/sessions";
import { getDb } from "@/server/db/client";
import type { Database } from "@/server/db/types";
import {
  type ErrorCode,
  isAppError,
  toErrorBody,
  validationFromZod,
} from "@/server/errors";

/**
 * What every server action returns: a plain value that crosses to the client,
 * never a thrown error. `fields` carries one message per input path so a form
 * can show it beside the right control.
 */
export type ActionResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: {
        code: ErrorCode | "internal_error";
        message: string;
        fields?: Record<string, string>;
        details?: Record<string, unknown>;
      };
    };

export type ActionContext = {
  user: AuthUser;
  /** The label stored with stock movements and print jobs: `user:<id>`. */
  actor: string;
  db: Database;
};

type Dependencies = {
  requireUser: () => Promise<AuthUser>;
  getDb: () => Database;
  log: (error: unknown) => void;
};

const defaults: Dependencies = {
  requireUser,
  getDb,
  log: (error) => console.error("[action] unexpected error", error),
};

function fieldMessages(details: unknown): Record<string, string> | undefined {
  const issues = (details as { issues?: { path: string; message: string }[] })
    ?.issues;
  if (!Array.isArray(issues) || issues.length === 0) return undefined;
  const fields: Record<string, string> = {};
  for (const issue of issues) fields[issue.path || "_"] ??= issue.message;
  return fields;
}

function failure<T>(error: unknown, log: Dependencies["log"]): ActionResult<T> {
  if (!isAppError(error)) log(error);
  const body = toErrorBody(error).error;
  const fields = fieldMessages(body.details);
  return {
    ok: false,
    error: {
      code: body.code,
      message: body.message,
      ...(fields ? { fields } : {}),
      ...(body.details && !fields ? { details: body.details } : {}),
    },
  };
}

/** Validation, the work and the error mapping shared by both kinds of action. */
async function execute<S extends z.ZodType, T, C>(
  schema: S,
  input: unknown,
  context: C,
  work: (data: z.output<S>, context: C) => Promise<T>,
  log: Dependencies["log"],
): Promise<ActionResult<T>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return failure(validationFromZod(parsed.error), log);
  }
  try {
    return { ok: true, data: await work(parsed.data, context) };
  } catch (error) {
    if (isFrameworkSignal(error)) throw error;
    return failure(error, log);
  }
}

/**
 * The body of a server action: requires a signed-in user, validates `input`
 * with `schema`, runs `work`, and turns every failure into an ActionResult.
 * Redirects and other framework signals thrown by `work` pass through.
 *
 *   export async function renameItem(input: unknown) {
 *     "use server";
 *     return runAction(schema, input, ({ id, name }, { db }) => updateItem(db, id, { name }));
 *   }
 */
export async function runAction<S extends z.ZodType, T>(
  schema: S,
  input: unknown,
  work: (data: z.output<S>, context: ActionContext) => Promise<T>,
  dependencies: Partial<Dependencies> = {},
): Promise<ActionResult<T>> {
  const deps = { ...defaults, ...dependencies };
  let context: ActionContext;
  try {
    const user = await deps.requireUser();
    context = { user, actor: `user:${user.id}`, db: deps.getDb() };
  } catch (error) {
    return failure(error, deps.log);
  }
  return execute(schema, input, context, work, deps.log);
}

/** What an action that runs without a session is given: the database and no user. */
export type PublicActionContext = { db: Database };

/**
 * `runAction` for the three actions that must work without a session: sign-in,
 * first-run setup and sign-out. Validation, error mapping and redirect
 * pass-through are the same. The context carries no user, so nothing run this
 * way can act as one; every other action uses `runAction`.
 */
export async function runPublicAction<S extends z.ZodType, T>(
  schema: S,
  input: unknown,
  work: (data: z.output<S>, context: PublicActionContext) => Promise<T>,
  dependencies: Partial<Omit<Dependencies, "requireUser">> = {},
): Promise<ActionResult<T>> {
  const deps = { ...defaults, ...dependencies };
  let context: PublicActionContext;
  try {
    context = { db: deps.getDb() };
  } catch (error) {
    return failure(error, deps.log);
  }
  return execute(schema, input, context, work, deps.log);
}

/** Next.js signals navigation (redirect, notFound) by throwing; those must not be swallowed. */
function isFrameworkSignal(error: unknown): boolean {
  const digest = (error as { digest?: unknown })?.digest;
  return (
    typeof digest === "string" &&
    (digest.startsWith("NEXT_REDIRECT") ||
      digest.startsWith("NEXT_HTTP_ERROR_FALLBACK") ||
      digest === "NEXT_NOT_FOUND")
  );
}
