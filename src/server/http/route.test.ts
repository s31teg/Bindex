import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createApiToken, revokeApiToken } from "@/server/auth/api-tokens";
import { RateLimitedError } from "@/server/auth/rate-limit";
import { apiTokens } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  ConflictError,
  ForbiddenError,
  InsufficientStockError,
  NotFoundError,
  UnavailableError,
  ValidationError,
} from "@/server/errors";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeUser } from "../../../test/helpers/factories";
import { MAX_BODY_BYTES } from "./body";
import { list, reply, written } from "./response";
import { route } from "./route";
import { createApiFixtures } from "./test-harness";

const connection = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("next/server", () => ({ connection }));

const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

const t = setupTestDb();
let api: Awaited<ReturnType<typeof createApiFixtures>>;
let userId: string;

beforeEach(async () => {
  await resetData(t.db);
  holder.db = t.db as Database;
  connection.mockClear();
  userId = (await makeUser(t.db)).id;
  api = await createApiFixtures(t.db, userId);
});

const echo = route({
  scope: "write",
  query: z.object({ n: z.string().optional() }),
  body: z.object({
    name: z.string(),
    nested: z.object({ id: z.number() }).optional(),
    rows: z.array(z.object({ qty: z.number() })).optional(),
  }),
  handler: ({ body, query, idempotencyKey, actor }) => ({
    body,
    query,
    idempotencyKey,
    actor: actor.label.split(":")[0],
  }),
});

const read = route({ scope: "read", handler: () => ({ ok: true }) });

describe("authentication", () => {
  it("awaits connection() before doing anything", async () => {
    await api.call(read, { path: "/x", as: "read" });
    expect(connection).toHaveBeenCalledTimes(1);
  });

  it("answers 401 with the standard error body and a WWW-Authenticate header when nothing is sent", async () => {
    const answer = await api.call(read, { path: "/x", as: "none" });
    expect(answer.status).toBe(401);
    expect(answer.body).toEqual({
      error: { code: "unauthorised", message: expect.any(String) },
    });
    expect(answer.headers.get("www-authenticate")).toMatch(/^Bearer/);
    expect(answer.headers.get("content-type")).toMatch(/application\/json/);
    expect(answer.headers.get("cache-control")).toBe("no-store");
  });

  it("answers 401 for an unknown token", async () => {
    const answer = await api.call(read, {
      path: "/x",
      authorization:
        "Bearer bdx_00000000_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    });
    expect(answer.status).toBe(401);
    expect(answer.body.error.code).toBe("unauthorised");
  });

  it("answers 403 and names the missing scope for a token without it", async () => {
    const answer = await api.call(echo, {
      method: "POST",
      path: "/x",
      body: { name: "a" },
      as: "read",
    });
    expect(answer.status).toBe(403);
    expect(answer.body.error).toMatchObject({
      code: "forbidden",
      details: { requiredScope: "write" },
    });
  });

  it("lets an admin token use any scope", async () => {
    const answer = await api.call(read, { path: "/x", as: "admin" });
    expect(answer.status).toBe(200);
  });

  it("accepts a signed-in same-origin session for reads and writes", async () => {
    expect((await api.call(read, { path: "/x", as: "session" })).status).toBe(
      200,
    );
    const post = await api.call(echo, {
      method: "POST",
      path: "/x",
      body: { name: "a" },
      as: "session",
    });
    expect(post.status).toBe(200);
    expect(post.body.actor).toBe("user");
  });

  it("refuses a cross-origin session write", async () => {
    const answer = await api.call(echo, {
      method: "POST",
      path: "/x",
      body: { name: "a" },
      as: "session",
      headers: { origin: "https://attacker.example.net" },
    });
    expect(answer.status).toBe(403);
  });

  it("authenticates before reading the body, so an oversized body from a stranger is a 401", async () => {
    const answer = await api.call(echo, {
      method: "POST",
      path: "/x",
      body: "x".repeat(MAX_BODY_BYTES + 10),
      as: "none",
    });
    expect(answer.status).toBe(401);
  });
});

describe("session-only routes", () => {
  const sessionOnly = route({
    scope: "session",
    handler: ({ actor }) => ({ kind: actor.kind }),
  });

  it("serves a signed-in session", async () => {
    const answer = await api.call(sessionOnly, { path: "/x", as: "session" });
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ kind: "user" });
  });

  it("refuses every kind of API token, admin included, with 403", async () => {
    for (const scope of ["read", "write", "print", "admin"] as const) {
      const answer = await api.call(sessionOnly, { path: "/x", as: scope });
      expect(answer.status, scope).toBe(403);
      expect(answer.body.error.code).toBe("forbidden");
    }
  });

  it("gives every valid token the session-only reason, not a missing-scope one that an admin token would seem to fix", async () => {
    for (const scope of ["read", "write", "print", "admin"] as const) {
      const answer = await api.call(sessionOnly, { path: "/x", as: scope });
      expect(answer.status, scope).toBe(403);
      expect(answer.body.error.details, scope).toEqual({ sessionOnly: true });
      expect(answer.body.error.message, scope).toMatch(/signed-in browser/);
    }
  });

  it("keeps a revoked or expired token at 401, whatever its scope", async () => {
    const revoked = await createApiToken(t.db, userId, {
      name: "revoked",
      scopes: ["read"],
    });
    await revokeApiToken(t.db, userId, revoked.id);
    const expired = await createApiToken(t.db, userId, {
      name: "expired",
      scopes: ["write"],
      expiresAt: new Date(Date.now() + 60_000),
    });
    await t.db
      .update(apiTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(apiTokens.id, expired.id));
    for (const token of [revoked.token, expired.token]) {
      const answer = await api.call(sessionOnly, {
        path: "/x",
        authorization: `Bearer ${token}`,
      });
      expect(answer.status).toBe(401);
      expect(answer.body.error.code).toBe("unauthorised");
      expect(answer.body.error.details).toBeUndefined();
    }
  });

  it("still refuses a cross-origin session write on a session-only route as a cross-origin request", async () => {
    const answer = await api.call(sessionOnly, {
      method: "POST",
      path: "/x",
      as: "session",
      headers: { origin: "https://evil.example.org" },
    });
    expect(answer.status).toBe(403);
    expect(answer.body.error.details).toBeUndefined();
    expect(answer.body.error.message).toMatch(/Cross-origin/);
  });

  it("answers 401, not 403, to a wrong token or no credentials", async () => {
    expect(
      (
        await api.call(sessionOnly, {
          path: "/x",
          authorization: "Bearer nonsense",
        })
      ).status,
    ).toBe(401);
    expect(
      (await api.call(sessionOnly, { path: "/x", as: "none" })).status,
    ).toBe(401);
  });
});

describe("validation", () => {
  const post = (body: unknown, extra: Record<string, string> = {}) =>
    api.call(echo, {
      method: "POST",
      path: "/x",
      body,
      as: "write",
      headers: extra,
    });

  it("passes a valid body and query through", async () => {
    const answer = await api.call(echo, {
      method: "POST",
      path: "/x?n=5",
      body: { name: "a", nested: { id: 1 } },
      as: "write",
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      body: { name: "a", nested: { id: 1 } },
      query: { n: "5" },
    });
  });

  it("answers 400 validation_error listing each issue by path", async () => {
    const answer = await post({ name: 5, nested: { id: "x" } });
    expect(answer.status).toBe(400);
    expect(answer.body.error.code).toBe("validation_error");
    const paths = answer.body.error.details.issues.map(
      (issue: { path: string }) => issue.path,
    );
    expect(paths).toEqual(expect.arrayContaining(["name", "nested.id"]));
  });

  it("rejects an unknown top-level field", async () => {
    const answer = await post({ name: "a", extra: 1 });
    expect(answer.status).toBe(400);
    expect(JSON.stringify(answer.body)).toMatch(/Unrecognized key/);
  });

  it("rejects an unknown field in a nested object and in an array element", async () => {
    const nested = await post({ name: "a", nested: { id: 1, extra: true } });
    expect(nested.status).toBe(400);
    const element = await post({ name: "a", rows: [{ qty: 1, extra: 2 }] });
    expect(element.status).toBe(400);
    expect(element.body.error.details.issues[0].path).toBe("rows.0");
  });

  it("rejects an unknown query parameter and a repeated one", async () => {
    const unknown = await api.call(echo, {
      method: "POST",
      path: "/x?other=1",
      body: { name: "a" },
      as: "write",
    });
    expect(unknown.status).toBe(400);
    const repeated = await api.call(echo, {
      method: "POST",
      path: "/x?n=1&n=2",
      body: { name: "a" },
      as: "write",
    });
    expect(repeated.status).toBe(400);
  });

  it("treats an empty body as {}", async () => {
    const lenient = route({
      scope: "write",
      body: z.object({ flag: z.boolean().optional() }),
      handler: ({ body }) => body,
    });
    const answer = await api.call(lenient, {
      method: "POST",
      path: "/x",
      as: "write",
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({});
  });

  it("refuses a body that is not JSON, not an object, or sent with another content type", async () => {
    const bad = await post("{not json");
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/JSON/);
    const array = await post("[1,2]");
    expect(array.status).toBe(400);
    const scalar = await post("3");
    expect(scalar.status).toBe(400);
    const wrongType = await post('{"name":"a"}', {
      "content-type": "text/plain",
    });
    expect(wrongType.status).toBe(415);
    expect(wrongType.body.error.code).toBe("validation_error");
  });

  it("answers 404 for a route parameter that does not fit", async () => {
    const withParams = route({
      scope: "read",
      params: z.object({ id: z.string().regex(/^\d+$/) }),
      handler: ({ params }) => params,
    });
    const good = await api.call(withParams, {
      path: "/x/12",
      params: { id: "12" },
      as: "read",
    });
    expect(good.body).toEqual({ id: "12" });
    const bad = await api.call(withParams, {
      path: "/x/abc",
      params: { id: "abc" },
      as: "read",
    });
    expect(bad.status).toBe(404);
    expect(bad.body.error.code).toBe("not_found");
  });
});

describe("body size", () => {
  it("refuses a Content-Length over 1 MB with 413 without reading the body", async () => {
    const answer = await api.call(echo, {
      method: "POST",
      path: "/x",
      body: JSON.stringify({ name: "a" }),
      as: "write",
      headers: { "content-length": String(MAX_BODY_BYTES + 1) },
    });
    expect(answer.status).toBe(413);
    expect(answer.body.error).toMatchObject({
      code: "validation_error",
      details: { maxBytes: MAX_BODY_BYTES },
    });
  });

  it("counts the bytes actually received when Content-Length is missing", async () => {
    const big = JSON.stringify({ name: "x".repeat(MAX_BODY_BYTES + 100) });
    const answer = await api.call(echo, {
      method: "POST",
      path: "/x",
      body: big,
      as: "write",
    });
    expect(answer.status).toBe(413);
  });

  it("accepts a body just under the limit", async () => {
    const body = JSON.stringify({ name: "x".repeat(MAX_BODY_BYTES - 100) });
    const answer = await api.call(echo, {
      method: "POST",
      path: "/x",
      body,
      as: "write",
    });
    expect(answer.status).toBe(200);
  });
});

describe("error mapping", () => {
  const failing = (error: unknown) =>
    route({
      scope: "read",
      handler: () => {
        throw error;
      },
    });
  const run = (error: unknown) =>
    api.call(failing(error), { path: "/x", as: "read" });

  it.each([
    [
      new NotFoundError("Item not found", { details: { item: "x" } }),
      404,
      "not_found",
    ],
    [new ValidationError("Bad"), 400, "validation_error"],
    [new ConflictError("Clash"), 409, "conflict"],
    [new InsufficientStockError("Only 2 in Box"), 409, "insufficient_stock"],
    [new ForbiddenError("No"), 403, "forbidden"],
    [new UnavailableError("Printer offline"), 503, "unavailable"],
  ])("maps %o to %i %s", async (error, status, code) => {
    const answer = await run(error);
    expect(answer.status).toBe(status);
    expect(answer.body.error.code).toBe(code);
    expect(answer.body.error.message).toBe((error as Error).message);
  });

  it("keeps details", async () => {
    const answer = await run(
      new InsufficientStockError("Only 2", {
        details: { available: 2, requested: 5 },
      }),
    );
    expect(answer.body.error.details).toEqual({ available: 2, requested: 5 });
  });

  it("answers 429 with a Retry-After header", async () => {
    const answer = await run(new RateLimitedError(42));
    expect(answer.status).toBe(429);
    expect(answer.headers.get("retry-after")).toBe("42");
    expect(answer.body.error).toMatchObject({
      code: "rate_limited",
      details: { retryAfterSeconds: 42 },
    });
  });

  it("hides the message of an unexpected error and logs it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const answer = await run(new Error("connect ECONNREFUSED 192.0.2.5:5432"));
    expect(answer.status).toBe(500);
    expect(answer.body).toEqual({
      error: { code: "internal_error", message: "Something went wrong." },
    });
    expect(answer.text).not.toMatch(/ECONNREFUSED/);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("turns a ZodError thrown by a handler into a validation error", async () => {
    const answer = await run(
      z.object({ a: z.string() }).safeParse({}).error as Error,
    );
    expect(answer.status).toBe(400);
    expect(answer.body.error.code).toBe("validation_error");
  });

  it("turns a database constraint translated by a service into the right status", async () => {
    const answer = await run(new InsufficientStockError("Not enough stock"));
    expect(answer.status).toBe(409);
  });
});

describe("serialisation", () => {
  it("writes Dates as ISO 8601 strings, at any depth", async () => {
    const dated = route({
      scope: "read",
      handler: () => ({
        at: new Date("2026-03-04T05:06:07.000Z"),
        inner: [{ when: new Date("2026-01-02T00:00:00.000Z") }],
        none: null,
      }),
    });
    const answer = await api.call(dated, { path: "/x", as: "read" });
    expect(answer.body).toEqual({
      at: "2026-03-04T05:06:07.000Z",
      inner: [{ when: "2026-01-02T00:00:00.000Z" }],
      none: null,
    });
  });

  it("writes bigints as numbers", async () => {
    const big = route({ scope: "read", handler: () => ({ n: BigInt(12) }) });
    expect((await api.call(big, { path: "/x", as: "read" })).body).toEqual({
      n: 12,
    });
  });

  it("builds the standard list body", async () => {
    const listing = route({
      scope: "read",
      handler: () => list([{ a: 1 }], "next"),
    });
    expect((await api.call(listing, { path: "/x", as: "read" })).body).toEqual({
      items: [{ a: 1 }],
      nextCursor: "next",
    });
    expect(list([])).toEqual({ items: [], nextCursor: null });
  });

  it("uses the route's status, a reply's status, a replay's 200, and 204 for nothing", async () => {
    const created = route({ scope: "read", status: 201, handler: () => ({}) });
    expect((await api.call(created, { path: "/x", as: "read" })).status).toBe(
      201,
    );
    const custom = route({
      scope: "read",
      handler: () => reply({ a: 1 }, { status: 202, headers: { "x-a": "b" } }),
    });
    const answer = await api.call(custom, { path: "/x", as: "read" });
    expect(answer.status).toBe(202);
    expect(answer.headers.get("x-a")).toBe("b");
    const replayed = route({
      scope: "read",
      handler: () => written({ r: 1 }, true),
    });
    expect((await api.call(replayed, { path: "/x", as: "read" })).status).toBe(
      200,
    );
    const fresh = route({
      scope: "read",
      handler: () => written({ r: 1 }, false),
    });
    expect((await api.call(fresh, { path: "/x", as: "read" })).status).toBe(
      201,
    );
    const nothing = route({ scope: "read", handler: () => undefined });
    const empty = await api.call(nothing, { path: "/x", as: "read" });
    expect(empty.status).toBe(204);
    expect(empty.text).toBe("");
  });

  it("passes a handler's own Response through", async () => {
    const raw = route({
      scope: "read",
      handler: () =>
        new Response("a,b", { headers: { "content-type": "text/csv" } }),
    });
    const answer = await api.call(raw, { path: "/x", as: "read" });
    expect(answer.text).toBe("a,b");
    expect(answer.headers.get("content-type")).toBe("text/csv");
  });
});

describe("idempotency", () => {
  const post = (headers: Record<string, string>) =>
    api.call(echo, {
      method: "POST",
      path: "/x",
      body: { name: "a" },
      as: "write",
      headers,
    });

  it("hands the Idempotency-Key header of a write to the handler", async () => {
    expect(
      (await post({ "idempotency-key": "abc-123" })).body.idempotencyKey,
    ).toBe("abc-123");
  });

  it("treats a missing or blank key as none", async () => {
    expect((await post({})).body.idempotencyKey).toBeUndefined();
    expect(
      (await post({ "idempotency-key": "  " })).body.idempotencyKey,
    ).toBeUndefined();
  });

  it("ignores the header on reads", async () => {
    const keyed = route({
      scope: "read",
      handler: ({ idempotencyKey }) => ({
        idempotencyKey: idempotencyKey ?? null,
      }),
    });
    const answer = await api.call(keyed, {
      path: "/x",
      as: "read",
      headers: { "idempotency-key": "k" },
    });
    expect(answer.body).toEqual({ idempotencyKey: null });
  });
});

describe("session-only and admin routes while sign-in is off", () => {
  const sessionOnly = route({
    scope: "session",
    handler: ({ actor }) => ({ kind: actor.kind }),
  });
  const admin = route({ scope: "admin", handler: () => ({ ok: true }) });

  const turnOff = async () => {
    const { appSettings } = await import("@/server/db/schema");
    await t.db.insert(appSettings).values({
      key: "signInOff",
      value: {
        mode: "network",
        since: "2026-11-29T10:00:00.000Z",
        ownerId: userId,
        addresses: ["bindex.example.com"],
      },
    });
  };

  it("answers 403 signInOff to a cookie while off and serves it while needed", async () => {
    const needed = await api.call(sessionOnly, { path: "/x", as: "session" });
    expect(needed.status).toBe(200);

    await turnOff();
    const off = await api.call(sessionOnly, { path: "/x", as: "session" });
    expect(off.status).toBe(403);
    expect(off.body).toEqual({
      error: {
        code: "forbidden",
        message:
          "Sign-in is off, so a browser session cannot use this endpoint. Use an API token.",
        details: { signInOff: true },
      },
    });
  });

  it("refuses an admin route to a cookie while off, and still serves an admin token", async () => {
    await turnOff();
    expect((await api.call(admin, { path: "/x", as: "session" })).status).toBe(
      403,
    );
    expect((await api.call(admin, { path: "/x", as: "admin" })).status).toBe(
      200,
    );
  });

  it("a token on a session-only route is still the sessionOnly answer while off", async () => {
    await turnOff();
    const answer = await api.call(sessionOnly, { path: "/x", as: "admin" });
    expect(answer.status).toBe(403);
    expect(answer.body.error.details).toEqual({ sessionOnly: true });
  });

  it("read, write and print routes keep serving a cookie while off", async () => {
    await turnOff();
    expect((await api.call(read, { path: "/x", as: "session" })).status).toBe(
      200,
    );
  });
});
