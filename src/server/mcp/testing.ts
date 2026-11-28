import "server-only";

/**
 * Test-only helpers for talking to the MCP endpoint with plain Request
 * objects. Not imported by application code.
 */

export const MCP_URL = "https://bindex.example.com/mcp";

export type Rpc = {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params?: Record<string, unknown>;
};

export function rpc(
  method: string,
  params?: Record<string, unknown>,
  id = 1,
): Rpc {
  return { jsonrpc: "2.0", id, method, ...(params ? { params } : {}) };
}

/** A 2025-era request: no per-request envelope, both Accept types as the old transport demands. */
export function mcpPost(
  token: string | null,
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(MCP_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

/** A 2026-07-28 request: the per-request envelope in _meta plus the routing headers. */
export function modernPost(
  token: string | null,
  method: string,
  params: Record<string, unknown> = {},
  name?: string,
): Request {
  const body = rpc(method, {
    ...params,
    _meta: {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
      "io.modelcontextprotocol/clientCapabilities": {},
    },
  });
  return mcpPost(token, body, {
    "mcp-protocol-version": "2026-07-28",
    "mcp-method": method,
    ...(name ? { "mcp-name": name } : {}),
  });
}

export type RpcReply = {
  jsonrpc?: string;
  id?: number | string | null;
  // biome-ignore lint/suspicious/noExplicitAny: tests read untyped JSON
  result?: Record<string, any>;
  error?: { code: number; message: string; data?: unknown };
};

/** The JSON-RPC reply from either a JSON body or a single-event SSE stream. */
export async function readRpc(response: Response): Promise<RpcReply> {
  const text = await response.text();
  if ((response.headers.get("content-type") ?? "").includes("event-stream")) {
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter(Boolean)
      .pop();
    return data ? (JSON.parse(data) as RpcReply) : {};
  }
  return text ? (JSON.parse(text) as RpcReply) : {};
}

export type ToolResult = {
  isError?: boolean;
  content: { type: string; text: string }[];
  // biome-ignore lint/suspicious/noExplicitAny: tests read untyped JSON
  structuredContent?: Record<string, any>;
};

export type Handle = (request: Request) => Promise<Response>;

/** Calls one tool and returns its result (a protocol error throws). */
export async function callTool(
  handle: Handle,
  token: string,
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolResult> {
  const response = await handle(
    mcpPost(token, rpc("tools/call", { name, arguments: args })),
  );
  const reply = await readRpc(response);
  if (reply.error || !reply.result) {
    throw new Error(
      `tools/call ${name} failed at protocol level (${response.status}): ${JSON.stringify(reply)}`,
    );
  }
  return reply.result as ToolResult;
}

export const textOf = (result: ToolResult): string =>
  result.content.map((block) => block.text).join("\n");
