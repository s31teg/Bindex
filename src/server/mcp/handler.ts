import "server-only";
import {
  createMcpHandler,
  type McpHttpHandler,
} from "@modelcontextprotocol/server";
import { verifyPresentedApiToken } from "@/server/auth/api-tokens";
import { retryAfterHeaders } from "@/server/auth/rate-limit";
import type { ApiScope } from "@/server/auth/tokens";
import type { Database } from "@/server/db/types";
import { getEnv } from "@/server/env";
import {
  ForbiddenError,
  httpStatus,
  toErrorBody,
  UnauthorisedError,
} from "@/server/errors";
import { getPublicBaseUrl } from "@/server/services/settings";
import type { McpPrincipal } from "./kit";
import { type McpRateLimiter, mcpRateLimiter } from "./rate-limit";
import { createBindexServer } from "./server";

/**
 * Everything that happens before the SDK sees a request. The SDK handler does
 * no host, origin or token checks of its own, so all of them are here:
 *
 *   1. only POST (stateless: no sessions, no server-to-client stream);
 *   2. an Origin header, when present, must be this app's own origin: a
 *      browser sends one on cross-site calls, other clients send none;
 *   3. `Authorization: Bearer <api token>`; cookies never authenticate /mcp;
 *   4. a per-token rate limit.
 *
 * The verified token's scopes and actor label reach the tools through the
 * per-request server factory (never through anything the client controls).
 */

const NO_STORE = { "Cache-Control": "no-store" };

const sdkHandler: McpHttpHandler = createMcpHandler(
  (context) => {
    const principal = context.authInfo?.extra?.principal as
      | McpPrincipal
      | undefined;
    const db = context.authInfo?.extra?.db as Database | undefined;
    if (!principal || !db) {
      // Unreachable through handleMcpRequest, which always sets both.
      throw new Error("MCP request reached the SDK without a principal");
    }
    return createBindexServer({ db, principal });
  },
  {
    onerror: (error) => console.error("[mcp] sdk error:", error.message),
  },
);

export type McpDeps = {
  db: Database;
  limiter?: McpRateLimiter;
  now?: Date;
};

function errorResponse(
  error: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  return Response.json(toErrorBody(error), {
    status: httpStatus(error),
    headers: { ...NO_STORE, ...retryAfterHeaders(error), ...extraHeaders },
  });
}

function firstValue(value: string | null): string | null {
  const first = value?.split(",")[0]?.trim();
  return first ? first : null;
}

/** The bearer value: undefined when no Bearer scheme is present, null when it is empty. */
function bearerToken(request: Request): string | null | undefined {
  const header = request.headers.get("authorization");
  if (header === null) return undefined;
  const match = /^bearer(?:\s+(.*))?$/i.exec(header.trim());
  if (!match) return undefined;
  return match[1]?.trim() || null;
}

/**
 * True when the request has no Origin header, or its Origin host is this app's
 * (the host the request was addressed to, behind a proxy the forwarded one, or
 * the configured public address). A literal "null" or an unparsable origin is
 * refused.
 */
export async function isAllowedOrigin(
  request: Request,
  db: Database,
): Promise<boolean> {
  const origin = request.headers.get("origin");
  if (origin === null) return true;
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const hosts = new Set<string>();
  const forwarded = firstValue(request.headers.get("x-forwarded-host"));
  const host = firstValue(request.headers.get("host"));
  if (forwarded) hosts.add(forwarded.toLowerCase());
  if (host) hosts.add(host.toLowerCase());
  if (hosts.has(originHost)) return true;
  try {
    const base = await getPublicBaseUrl(db, getEnv());
    if (base && new URL(base).host.toLowerCase() === originHost) return true;
  } catch {
    // No configured address (or no environment in a test): the host match decides.
  }
  return false;
}

function challenge(presented: boolean): Record<string, string> {
  return {
    "WWW-Authenticate": presented
      ? 'Bearer realm="bindex", error="invalid_token"'
      : 'Bearer realm="bindex"',
  };
}

/** The answer to any method but POST. It needs no database. */
export function methodNotAllowedResponse(): Response {
  return new Response(
    JSON.stringify({
      error: {
        code: "method_not_allowed",
        message: "The MCP endpoint accepts POST only.",
      },
    }),
    {
      status: 405,
      headers: {
        ...NO_STORE,
        Allow: "POST",
        "Content-Type": "application/json",
      },
    },
  );
}

export async function handleMcpRequest(
  request: Request,
  deps: McpDeps,
): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowedResponse();

  if (!(await isAllowedOrigin(request, deps.db))) {
    return errorResponse(
      new ForbiddenError("Cross-origin requests are not allowed"),
    );
  }

  const bearer = bearerToken(request);
  if (!bearer) {
    return errorResponse(
      new UnauthorisedError(
        'Send "Authorization: Bearer <API token>". Create a token in Settings > API & MCP.',
      ),
      challenge(false),
    );
  }
  const verified = await verifyPresentedApiToken(deps.db, bearer, deps.now);
  if (!verified) {
    return errorResponse(
      new UnauthorisedError("Invalid, expired or revoked API token"),
      challenge(true),
    );
  }

  try {
    (deps.limiter ?? mcpRateLimiter).hit(verified.tokenId);
  } catch (error) {
    return errorResponse(error);
  }

  const principal: McpPrincipal = {
    userId: verified.userId,
    tokenId: verified.tokenId,
    scopes: verified.scopes as ApiScope[],
    label: `token:${verified.tokenId}`,
  };
  const response = await sdkHandler.fetch(request, {
    authInfo: {
      token: "redacted",
      clientId: verified.tokenId,
      scopes: principal.scopes,
      extra: { principal, db: deps.db },
    },
  });
  // Tool results are per caller and never cacheable.
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
