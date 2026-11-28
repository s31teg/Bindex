import { connection } from "next/server";
import { getDb } from "@/server/db/client";
import { handleMcpRequest, methodNotAllowedResponse } from "@/server/mcp";

/**
 * POST /mcp: the Model Context Protocol endpoint (Streamable HTTP, stateless).
 * Authentication, the origin check and the rate limit run in
 * src/server/mcp/handler.ts before the SDK sees the request. src/proxy.ts lets
 * /mcp through without a session cookie; the bearer token is the only gate.
 * Every other method answers 405.
 */

export async function POST(request: Request): Promise<Response> {
  await connection();
  return handleMcpRequest(request, { db: getDb() });
}

async function notAllowed(): Promise<Response> {
  await connection();
  return methodNotAllowedResponse();
}

export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = notAllowed;
