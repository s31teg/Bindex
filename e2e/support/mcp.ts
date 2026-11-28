import type { APIRequestContext } from "@playwright/test";

/** A JSON-RPC answer from the MCP endpoint (Streamable HTTP, stateless). */
export type RpcAnswer = {
  jsonrpc: "2.0";
  id: number;
  result?: {
    tools?: { name: string }[];
    content?: { type: string; text: string }[];
    structuredContent?: {
      items?: { code: string; name: string; quantity: number }[];
    };
    isError?: boolean;
  };
  error?: { code: number; message: string };
};

/** Calls the MCP endpoint with a bearer token (or none) and reads the answer, JSON or event stream. */
export async function rpc(
  request: APIRequestContext,
  token: string | null,
  method: string,
  params?: unknown,
): Promise<{ status: number; answer: RpcAnswer | null }> {
  const response = await request.post("/mcp", {
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    data: { jsonrpc: "2.0", id: 1, method, params },
  });
  const text = await response.text();
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .at(0);
  let answer: RpcAnswer | null = null;
  try {
    answer = JSON.parse(data ?? text) as RpcAnswer;
  } catch {
    answer = null;
  }
  return { status: response.status(), answer };
}
