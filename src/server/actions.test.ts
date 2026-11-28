import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { runAction, runPublicAction } from "./actions";
import type { Database } from "./db/types";
import {
  InsufficientStockError,
  NotFoundError,
  UnauthorisedError,
} from "./errors";

const user = { id: "11111111-1111-4111-8111-111111111111", username: "owner" };
const db = {} as Database;
const signedIn = { requireUser: async () => user, getDb: () => db };
const schema = z.object({ name: z.string().min(1), qty: z.number().int() });

describe("runAction", () => {
  it("passes validated input and the actor label to the work function", async () => {
    const result = await runAction(
      schema,
      { name: "Hex nut", qty: 3 },
      async (data, context) => ({ ...data, actor: context.actor }),
      signedIn,
    );
    expect(result).toEqual({
      ok: true,
      data: { name: "Hex nut", qty: 3, actor: `user:${user.id}` },
    });
  });

  it("answers unauthorised without validating or running anything when signed out", async () => {
    const work = vi.fn();
    const result = await runAction(schema, { name: "", qty: 1.5 }, work, {
      ...signedIn,
      requireUser: async () => {
        throw new UnauthorisedError("Sign in to continue");
      },
    });
    expect(work).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: false,
      error: { code: "unauthorised", message: "Sign in to continue" },
    });
  });

  it("reports one message per invalid field", async () => {
    const work = vi.fn();
    const result = await runAction(
      schema,
      { name: "", qty: 1.5 },
      work,
      signedIn,
    );
    expect(work).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_error");
    expect(Object.keys(result.error.fields ?? {}).sort()).toEqual([
      "name",
      "qty",
    ]);
  });

  it("turns a domain error into its code and message", async () => {
    const result = await runAction(
      schema,
      { name: "Hex nut", qty: 3 },
      async () => {
        throw new InsufficientStockError("Only 2 in Box 01 / D1");
      },
      signedIn,
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "insufficient_stock", message: "Only 2 in Box 01 / D1" },
    });
    const missing = await runAction(
      schema,
      { name: "Hex nut", qty: 3 },
      async () => {
        throw new NotFoundError("No such item");
      },
      signedIn,
    );
    expect(missing).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("hides and logs an unexpected error", async () => {
    const log = vi.fn();
    const result = await runAction(
      schema,
      { name: "Hex nut", qty: 3 },
      async () => {
        throw new Error("connection string postgres://secret");
      },
      { ...signedIn, log },
    );
    expect(result).toEqual({
      ok: false,
      error: { code: "internal_error", message: "Something went wrong." },
    });
    expect(log).toHaveBeenCalledOnce();
  });

  it("lets a redirect thrown by the work function through", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/inventory;307;",
    });
    await expect(
      runAction(
        schema,
        { name: "Hex nut", qty: 3 },
        async () => {
          throw redirect;
        },
        signedIn,
      ),
    ).rejects.toBe(redirect);
  });
});

describe("runPublicAction", () => {
  const anyone = { getDb: () => db };

  it("runs without a session and gives the work only the database", async () => {
    const result = await runPublicAction(
      schema,
      { name: "Hex nut", qty: 3 },
      async (data, context) => ({
        name: data.name,
        keys: Object.keys(context),
      }),
      anyone,
    );
    expect(result).toEqual({
      ok: true,
      data: { name: "Hex nut", keys: ["db"] },
    });
  });

  it("validates the input before running anything", async () => {
    const work = vi.fn();
    const result = await runPublicAction(
      schema,
      { name: "", qty: 1 },
      work,
      anyone,
    );
    expect(work).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: false,
      error: { code: "validation_error", fields: { name: expect.any(String) } },
    });
  });

  it("turns a domain error into its code and message", async () => {
    const result = await runPublicAction(
      schema,
      { name: "Hex nut", qty: 3 },
      async () => {
        throw new UnauthorisedError("Wrong username or password");
      },
      anyone,
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "unauthorised", message: "Wrong username or password" },
    });
  });

  it("hides and logs a failure to reach the database", async () => {
    const log = vi.fn();
    const work = vi.fn();
    const result = await runPublicAction(
      schema,
      { name: "Hex nut", qty: 3 },
      work,
      {
        getDb: () => {
          throw new Error("DATABASE_URL is not set");
        },
        log,
      },
    );
    expect(work).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledOnce();
    expect(result).toMatchObject({
      ok: false,
      error: { code: "internal_error" },
    });
    expect(JSON.stringify(result)).not.toContain("DATABASE_URL");
  });

  it("lets a redirect thrown by the work function through", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/login;307;",
    });
    await expect(
      runPublicAction(
        schema,
        { name: "Hex nut", qty: 3 },
        async () => {
          throw redirect;
        },
        anyone,
      ),
    ).rejects.toBe(redirect);
  });
});
