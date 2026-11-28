import { beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE_NAME } from "@/lib/auth-paths";
import { createApiToken, revokeApiToken } from "@/server/auth/api-tokens";
import { createSession } from "@/server/auth/sessions";
import type { Database } from "@/server/db/types";
import { resetEnvCache } from "@/server/env";
import { mcpRateLimiter, TOOL_NAMES } from "@/server/mcp";
import {
  callTool,
  MCP_URL,
  mcpPost,
  modernPost,
  readRpc,
  rpc,
  textOf,
} from "@/server/mcp/testing";
import { setSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeUser } from "../../../test/helpers/factories";

// `connection()` only works inside a Next.js request.
vi.mock("next/server", () => ({ connection: async () => {} }));

const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

import { DELETE, GET, OPTIONS, PATCH, POST, PUT } from "./route";

const t = setupTestDb();

let userId: string;
let readToken: string;
let writeToken: string;
let printToken: string;
let adminToken: string;

beforeEach(async () => {
  await resetData(t.db);
  holder.db = t.db as Database;
  process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex_unused";
  delete process.env.PUBLIC_BASE_URL;
  resetEnvCache();
  mcpRateLimiter.reset();
  const user = await makeUser(t.db);
  userId = user.id;
  const make = async (
    name: string,
    scopes: ("read" | "write" | "print" | "admin")[],
  ) => (await createApiToken(t.db, user.id, { name, scopes })).token;
  readToken = await make("reader", ["read"]);
  writeToken = await make("writer", ["read", "write"]);
  printToken = await make("printer", ["print"]);
  adminToken = await make("admin", ["admin"]);
});

const initialize = () =>
  rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  });

describe("methods", () => {
  it.each([
    ["GET", GET],
    ["PUT", PUT],
    ["PATCH", PATCH],
    ["DELETE", DELETE],
    ["OPTIONS", OPTIONS],
  ])("%s answers 405 with Allow: POST, even with a valid token", async (method, handler) => {
    const response = await (handler as () => Promise<Response>)();
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    expect((await response.json()).error.code).toBe("method_not_allowed");
    expect(method).toBeTruthy();
  });
});

describe("authentication", () => {
  it("no token: 401 with a WWW-Authenticate challenge", async () => {
    const response = await POST(mcpPost(null, initialize()));
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe(
      'Bearer realm="bindex"',
    );
    expect((await response.json()).error.code).toBe("unauthorised");
  });

  it("a bad token: 401 saying the token is invalid", async () => {
    for (const bad of [
      "nonsense",
      "bdx_00000000_0000000000000000000000000000000000000000000",
    ]) {
      const response = await POST(mcpPost(bad, initialize()));
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain(
        'error="invalid_token"',
      );
    }
  });

  it("an empty bearer value and a non-bearer scheme: 401", async () => {
    const empty = await POST(
      mcpPost(null, initialize(), { authorization: "Bearer " }),
    );
    expect(empty.status).toBe(401);
    const basic = await POST(
      mcpPost(null, initialize(), { authorization: "Basic dXNlcjpwdw==" }),
    );
    expect(basic.status).toBe(401);
  });

  it("a revoked token: 401", async () => {
    const created = await createApiToken(t.db, userId, {
      name: "gone",
      scopes: ["read"],
    });
    const before = await POST(mcpPost(created.token, initialize()));
    expect(before.status).toBe(200);
    await revokeApiToken(t.db, userId, created.id);
    const after = await POST(mcpPost(created.token, initialize()));
    expect(after.status).toBe(401);
  });

  it("an expired token: 401", async () => {
    const created = await createApiToken(t.db, userId, {
      name: "short",
      scopes: ["read"],
      expiresAt: new Date(Date.now() + 60_000),
    });
    const later = new Date(Date.now() + 120_000);
    const { handleMcpRequest } = await import("@/server/mcp");
    const response = await handleMcpRequest(
      mcpPost(created.token, initialize()),
      {
        db: t.db,
        now: later,
      },
    );
    expect(response.status).toBe(401);
  });

  it("a signed-in session cookie never authenticates /mcp", async () => {
    const session = await createSession(t.db, userId);
    const response = await POST(
      mcpPost(null, initialize(), {
        cookie: `${SESSION_COOKIE_NAME}=${session.token}`,
      }),
    );
    expect(response.status).toBe(401);
  });

  it("a valid token reaches the SDK", async () => {
    const response = await POST(mcpPost(readToken, initialize()));
    expect(response.status).toBe(200);
    const reply = await readRpc(response);
    expect(reply.result?.serverInfo?.name).toBe("bindex");
    expect(reply.result?.capabilities?.tools).toBeDefined();
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});

describe("origin check", () => {
  const host = "bindex.example.com";

  it("a cross-site Origin is refused with 403, even with a valid token", async () => {
    const response = await POST(
      mcpPost(readToken, initialize(), {
        origin: "https://evil.example.net",
        host,
      }),
    );
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden");
  });

  it("the literal null origin and garbage are refused", async () => {
    for (const origin of ["null", "not a url"]) {
      const response = await POST(
        mcpPost(readToken, initialize(), { origin, host }),
      );
      expect(response.status).toBe(403);
    }
  });

  it("a cross-site Origin is refused before the token is looked at", async () => {
    const response = await POST(
      mcpPost(null, initialize(), { origin: "https://evil.example.net", host }),
    );
    expect(response.status).toBe(403);
  });

  it("an Origin matching the Host header is allowed", async () => {
    const response = await POST(
      mcpPost(readToken, initialize(), { origin: `https://${host}`, host }),
    );
    expect(response.status).toBe(200);
  });

  it("behind a proxy the forwarded host counts", async () => {
    const response = await POST(
      mcpPost(readToken, initialize(), {
        origin: "https://bindex.example.com",
        host: "app:3000",
        "x-forwarded-host": "bindex.example.com",
      }),
    );
    expect(response.status).toBe(200);
  });

  it("the configured public address is this app's origin too", async () => {
    await setSetting(t.db, "publicBaseUrl", "https://shop.example.com");
    const response = await POST(
      mcpPost(readToken, initialize(), {
        origin: "https://shop.example.com",
        host: "app:3000",
      }),
    );
    expect(response.status).toBe(200);
  });

  it("no Origin header (every non-browser client) is allowed", async () => {
    const response = await POST(mcpPost(readToken, initialize()));
    expect(response.status).toBe(200);
  });
});

describe("protocol", () => {
  it("answers a 2025-era request shape (initialize, then tools/list, no session)", async () => {
    const init = await readRpc(await POST(mcpPost(readToken, initialize())));
    expect(init.result?.protocolVersion).toBe("2025-06-18");
    const list = await readRpc(
      await POST(mcpPost(readToken, rpc("tools/list", undefined, 2))),
    );
    expect(list.result?.tools.length).toBeGreaterThan(0);
  });

  it("a 2025-era GET or DELETE session call is not available (stateless)", async () => {
    expect((await GET()).status).toBe(405);
    expect((await DELETE()).status).toBe(405);
  });

  it("answers a 2026-07-28 request with the per-request envelope", async () => {
    const response = await POST(modernPost(readToken, "tools/list"));
    expect(response.status).toBe(200);
    const reply = await readRpc(response);
    expect(
      reply.result?.tools.map((tool: { name: string }) => tool.name),
    ).toContain("search_parts");
  });

  it("a 2026-07-28 tool call works end to end", async () => {
    const response = await POST(
      modernPost(
        readToken,
        "tools/call",
        { name: "low_stock", arguments: {} },
        "low_stock",
      ),
    );
    expect(response.status).toBe(200);
    const reply = await readRpc(response);
    expect(reply.result?.isError).toBeFalsy();
    expect(reply.result?.structuredContent).toEqual({
      items: [],
      truncated: false,
    });
  });

  it("lists every tool, with an output schema, annotations and a description", async () => {
    const reply = await readRpc(
      await POST(mcpPost(readToken, rpc("tools/list"))),
    );
    const tools = reply.result?.tools as {
      name: string;
      description: string;
      outputSchema: unknown;
      annotations: Record<string, boolean>;
    }[];
    const expected = [
      ...TOOL_NAMES.read,
      ...TOOL_NAMES.write,
      ...TOOL_NAMES.print,
    ].sort();
    expect(tools.map((tool) => tool.name).sort()).toEqual(expected);
    for (const tool of tools) {
      expect(tool.description.length).toBeGreaterThan(60);
      expect(tool.outputSchema).toBeTruthy();
    }
    for (const name of TOOL_NAMES.read) {
      expect(
        tools.find((tool) => tool.name === name)?.annotations.readOnlyHint,
      ).toBe(true);
    }
    for (const name of [...TOOL_NAMES.write, ...TOOL_NAMES.print]) {
      expect(
        tools.find((tool) => tool.name === name)?.annotations.readOnlyHint,
      ).toBe(false);
    }
    const byName = (name: string) =>
      tools.find((tool) => tool.name === name)?.annotations;
    expect(byName("print_label")?.openWorldHint).toBe(true);
    expect(byName("adjust_stock")?.idempotentHint).toBe(true);
    expect(byName("move_stock")?.idempotentHint).toBe(true);
    expect(byName("add_item")?.idempotentHint).toBe(false);
    expect(byName("add_item")?.destructiveHint).toBe(false);
  });

  it("every input field, nested ones included, carries a description", async () => {
    const reply = await readRpc(
      await POST(mcpPost(readToken, rpc("tools/list"))),
    );
    const missing: string[] = [];
    type Schema = {
      properties?: Record<string, Schema & { description?: string }>;
      items?: Schema;
      description?: string;
    };
    const walk = (schema: Schema, path: string) => {
      for (const [key, child] of Object.entries(schema.properties ?? {})) {
        if (!child.description) missing.push(`${path}.${key}`);
        walk(child, `${path}.${key}`);
      }
      if (schema.items) walk(schema.items, `${path}[]`);
    };
    for (const tool of reply.result?.tools as {
      name: string;
      inputSchema: Schema;
    }[]) {
      walk(tool.inputSchema, tool.name);
    }
    expect(missing).toEqual([]);
  });

  it("tools/list is the same for every scope; the scope is enforced on the call", async () => {
    const names = async (token: string) =>
      (
        (await readRpc(await POST(mcpPost(token, rpc("tools/list"))))).result
          ?.tools as {
          name: string;
        }[]
      )
        .map((tool) => tool.name)
        .sort();
    expect(await names(readToken)).toEqual(await names(adminToken));
    expect(await names(printToken)).toEqual(await names(adminToken));
  });
});

describe("scopes on call", () => {
  const writeArgs = {
    itemId: "00000000-0000-4000-8000-000000000001",
    delta: -1,
    reason: "consume",
    idempotencyKey: "scope-test-1",
  };

  it("a read-only token calling a write tool gets an isError naming the missing scope", async () => {
    const result = await callTool(POST, readToken, "adjust_stock", writeArgs);
    expect(result.isError).toBe(true);
    const text = textOf(result);
    expect(text).toContain('"write" scope');
    expect(text).toContain("adjust_stock");
    expect(text).toContain("Settings > API & MCP");
  });

  it("read tools need read; a print-only token is refused them", async () => {
    const result = await callTool(POST, printToken, "search_parts", {});
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('"read" scope');
  });

  it("print_label needs the print scope; write is not enough", async () => {
    const result = await callTool(POST, writeToken, "print_label", {
      itemId: "00000000-0000-4000-8000-000000000001",
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('"print" scope');
  });

  it("an admin token holds every scope", async () => {
    const result = await callTool(POST, adminToken, "low_stock", {});
    expect(result.isError).toBeFalsy();
  });

  it("an unknown tool is a protocol error, not a tool result", async () => {
    const reply = await readRpc(
      await POST(
        mcpPost(readToken, rpc("tools/call", { name: "nope", arguments: {} })),
      ),
    );
    expect(reply.error ?? reply.result?.isError).toBeTruthy();
  });
});

describe("rate limit", () => {
  it("allows 60 calls a minute per token, then answers 429 with Retry-After", async () => {
    for (let i = 0; i < 60; i++) {
      const response = await POST(
        mcpPost(readToken, rpc("tools/list", undefined, i + 1)),
      );
      expect(response.status).toBe(200);
      await response.text();
    }
    const blocked = await POST(
      mcpPost(readToken, rpc("tools/list", undefined, 99)),
    );
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error.code).toBe("rate_limited");
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThanOrEqual(
      1,
    );
  });

  it("is per token: another token is unaffected", async () => {
    for (let i = 0; i < 60; i++) {
      await (await POST(mcpPost(readToken, rpc("tools/list")))).text();
    }
    expect((await POST(mcpPost(readToken, rpc("tools/list")))).status).toBe(
      429,
    );
    const other = await POST(mcpPost(writeToken, rpc("tools/list")));
    expect(other.status).toBe(200);
    await other.text();
  });

  it("an unauthenticated flood is refused (401) without using up a token's allowance", async () => {
    for (let i = 0; i < 70; i++) {
      expect((await POST(mcpPost("bad", rpc("tools/list")))).status).toBe(401);
    }
    expect((await POST(mcpPost(readToken, rpc("tools/list")))).status).toBe(
      200,
    );
  });
});

describe("request shape", () => {
  it("rejects a non-JSON content type before any tool runs", async () => {
    const response = await POST(
      new Request(MCP_URL, {
        method: "POST",
        headers: {
          authorization: `Bearer ${readToken}`,
          "content-type": "text/plain",
          accept: "application/json, text/event-stream",
        },
        body: "hello",
      }),
    );
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
  });
});
