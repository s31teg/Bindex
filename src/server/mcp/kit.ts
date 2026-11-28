import "server-only";
import type {
  CallToolResult,
  McpServer,
  ToolAnnotations,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ApiScope } from "@/server/auth/tokens";
import { hasScope } from "@/server/auth/tokens";
import type { Database } from "@/server/db/types";
import { isAppError, ValidationError } from "@/server/errors";

/**
 * What every MCP tool is built from. A tool is a thin adapter: the SDK has
 * already validated the input against the zod schema, `defineTool` checks the
 * token's scope, the tool body calls a service and returns `{ data, text }`,
 * and this module serialises that as structuredContent (checked against the
 * tool's outputSchema) plus a short readable text block. A business failure
 * (a service error, or a `ToolFailure` thrown by the body) becomes an
 * `isError` result whose text tells Claude what to do next.
 */

/** Who is calling: the verified API token behind the request. */
export type McpPrincipal = {
  userId: string;
  tokenId: string;
  scopes: ApiScope[];
  /** stock_movements.actor and label_print_jobs.requested_by: "token:<id>". */
  label: string;
};

export type ToolEnv = { db: Database; principal: McpPrincipal };

/** Lists return 20 rows unless asked for more, and never more than 50. */
export const LIST_DEFAULT_LIMIT = 20;
export const LIST_MAX_LIMIT = 50;

/** A business failure whose message is written for Claude. */
export class ToolFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolFailure";
  }
}

export type ToolOutcome<T> = { data: T; text: string };

type ToolDefinition<I extends z.ZodObject, O extends z.ZodObject> = {
  name: string;
  title: string;
  description: string;
  /** The API token scope the tool needs; an admin token holds every scope. */
  scope: ApiScope;
  inputSchema: I;
  outputSchema: O;
  annotations: ToolAnnotations;
  run: (input: z.output<I>, env: ToolEnv) => Promise<ToolOutcome<z.output<O>>>;
};

/** An `isError` result with `message` as its only content. */
export function failure(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

/**
 * The text Claude sees for a thrown error. Service errors are written for
 * people already ("Only 3 in Box 01 / B2"); this adds what to try next where
 * the next step is not obvious. Anything unexpected is logged and reported
 * generically so internals never leak.
 */
export function describeError(error: unknown, toolName: string): string {
  if (error instanceof ToolFailure) return error.message;
  if (!isAppError(error)) {
    console.error(`[mcp] ${toolName} failed:`, error);
    return "Something went wrong inside Bindex. Nothing was changed by this call that you can rely on; check with get_item before trying again.";
  }
  const details = error.details ?? {};
  switch (error.code) {
    case "not_found":
      return `${error.message}. Check the id or short code; search_parts finds items and list_locations finds places.`;
    case "validation_error": {
      const locations = details.locations;
      if (Array.isArray(locations) && locations.length > 1) {
        const listed = locations
          .map((place) => {
            const row = place as {
              path?: string;
              quantity?: number;
              locationId?: string;
            };
            return `${row.path ?? "?"} (${row.quantity ?? 0}, locationId ${row.locationId ?? "?"})`;
          })
          .join("; ");
        return `Several places hold this item: ${listed}. Call again with locationId set to one of them.`;
      }
      const issues = details.issues;
      if (Array.isArray(issues) && issues.length > 0) {
        const listed = issues
          .map((issue) => {
            const row = issue as { path?: string; message?: string };
            return row.path ? `${row.path}: ${row.message}` : row.message;
          })
          .join("; ");
        return `${error.message}: ${listed}.`;
      }
      return `${error.message}.`;
    }
    case "insufficient_stock":
      return `${error.message}. Nothing was removed. Check the quantity with get_item, or remove a smaller amount.`;
    case "conflict":
      return `${error.message}. Nothing was changed; call get_item to see the current state.`;
    case "unavailable":
      return `${error.message}. Nothing was changed; this may work again shortly.`;
    case "forbidden":
    case "unauthorised":
      return error.message;
    default:
      return error.message;
  }
}

/** Registers one tool on `server`, wrapped with the scope check and error mapping. */
export function defineTool<I extends z.ZodObject, O extends z.ZodObject>(
  server: McpServer,
  env: ToolEnv,
  definition: ToolDefinition<I, O>,
): void {
  const { name } = definition;
  // The SDK's overloads cannot infer through a generic zod object; the schemas
  // are checked against `run` by ToolDefinition instead.
  const register = server.registerTool.bind(server) as unknown as (
    toolName: string,
    config: Record<string, unknown>,
    callback: (input: z.output<I>) => Promise<CallToolResult>,
  ) => unknown;
  register(
    name,
    {
      title: definition.title,
      description: `${definition.description} Needs the "${definition.scope}" scope.`,
      inputSchema: definition.inputSchema,
      outputSchema: definition.outputSchema,
      annotations: { title: definition.title, ...definition.annotations },
    },
    async (input: z.output<I>): Promise<CallToolResult> => {
      if (!hasScope(env.principal.scopes, definition.scope)) {
        return failure(
          `This token does not have the "${definition.scope}" scope, which ${name} needs. Nothing was done. Ask the owner to create a token with the "${definition.scope}" scope in Settings > API & MCP.`,
        );
      }
      try {
        const { data, text } = await definition.run(input, env);
        return {
          content: [{ type: "text", text }],
          structuredContent: data as Record<string, unknown>,
        };
      } catch (error) {
        return failure(describeError(error, name));
      }
    },
  );
}

// --- Annotations ----------------------------------------------------------------

export const READ_ONLY: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

// --- Paging ---------------------------------------------------------------------

export const limitField = z
  .number()
  .int()
  .min(1)
  .max(LIST_MAX_LIMIT)
  .optional()
  .describe(
    `How many rows to return. Default ${LIST_DEFAULT_LIMIT}, at most ${LIST_MAX_LIMIT}.`,
  );

export const cursorField = z
  .string()
  .max(500)
  .optional()
  .describe(
    "Paging cursor: pass the nextCursor from the previous result to get the next page. Leave out for the first page.",
  );

export function pageLimit(limit: number | undefined): number {
  return Math.min(limit ?? LIST_DEFAULT_LIMIT, LIST_MAX_LIMIT);
}

function encodeOffset(offset: number): string {
  return Buffer.from(JSON.stringify({ o: offset })).toString("base64url");
}

function decodeOffset(cursor: string): number {
  try {
    const value: unknown = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    );
    const offset = (value as { o?: unknown } | null)?.o;
    if (typeof offset === "number" && Number.isInteger(offset) && offset >= 0) {
      return offset;
    }
  } catch {
    // fall through
  }
  throw new ValidationError(
    "That cursor is not valid. Use the nextCursor from the previous result, or leave cursor out to start again",
  );
}

/** One page of an already-sorted list, with an opaque cursor for the next. */
export function pageOf<T>(
  rows: readonly T[],
  limit: number | undefined,
  cursor: string | undefined,
): { page: T[]; total: number; nextCursor: string | null } {
  const size = pageLimit(limit);
  const start = cursor === undefined ? 0 : decodeOffset(cursor);
  const page = rows.slice(start, start + size);
  const end = start + page.length;
  return {
    page,
    total: rows.length,
    nextCursor: end < rows.length ? encodeOffset(end) : null,
  };
}

/** The "more rows" line appended to a list's text. */
export function moreHint(nextCursor: string | null): string {
  return nextCursor
    ? `\nMore rows are available: call again with cursor "${nextCursor}".`
    : "";
}

/** Trims text for a one-line summary. */
export function clip(value: string, max = 80): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

/**
 * A stored string as a quoted value for the readable text block. Item names,
 * specs, supplier fields, place names and URLs are the owner's data (some come
 * from vision readings of packaging or from store pages), so they are quoted
 * to read as values and never as a sentence addressed to the model.
 */
export function quote(value: string, max = 80): string {
  return JSON.stringify(clip(value, max));
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
