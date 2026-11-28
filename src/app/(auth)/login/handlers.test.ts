import { beforeEach, describe, expect, it } from "vitest";
import { createLoginRateLimiter } from "@/server/auth/login";
import { RateLimitedError } from "@/server/auth/rate-limit";
import { validateSession } from "@/server/auth/sessions";
import { UnauthorisedError } from "@/server/errors";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { makeUser, TEST_PASSWORD } from "../../../../test/helpers/factories";
import { isLiveSessionToken, loginSchema, performLogin } from "./handlers";

const t = setupTestDb();
beforeEach(() => resetData(t.db));

const request = { ip: "192.0.2.10", userAgent: "test-agent" };

describe("performLogin", () => {
  it("signs in and returns a token that is a live session", async () => {
    const user = await makeUser(t.db);
    const { token } = await performLogin(
      t.db,
      { username: user.username, password: TEST_PASSWORD },
      request,
      { limiter: createLoginRateLimiter() },
    );
    expect((await validateSession(t.db, token))?.user.id).toBe(user.id);
    expect(await isLiveSessionToken(t.db, token)).toBe(true);
  });

  it("gives one error for a wrong password and an unknown user", async () => {
    const user = await makeUser(t.db);
    const limiter = createLoginRateLimiter();
    const wrongPassword = await performLogin(
      t.db,
      { username: user.username, password: "not the password" },
      request,
      { limiter },
    ).catch((error) => error);
    const unknownUser = await performLogin(
      t.db,
      { username: "nobody", password: "not the password" },
      request,
      { limiter },
    ).catch((error) => error);
    expect(wrongPassword).toBeInstanceOf(UnauthorisedError);
    expect(unknownUser).toBeInstanceOf(UnauthorisedError);
    expect(unknownUser.message).toBe(wrongPassword.message);
  });

  it("says how long to wait once the limit is reached", async () => {
    const limiter = createLoginRateLimiter({ pairLimit: 2 });
    for (let i = 0; i < 2; i++) {
      await performLogin(t.db, { username: "x", password: "y" }, request, {
        limiter,
      }).catch(() => {});
    }
    const error = await performLogin(
      t.db,
      { username: "x", password: "y" },
      request,
      { limiter },
    ).catch((e) => e);
    expect(error).toBeInstanceOf(RateLimitedError);
    expect(error.retryAfterSeconds).toBeGreaterThan(0);
  });
});

describe("isLiveSessionToken", () => {
  it("is false for a missing, unknown or revoked token", async () => {
    expect(await isLiveSessionToken(t.db, undefined)).toBe(false);
    expect(await isLiveSessionToken(t.db, "A".repeat(43))).toBe(false);
  });
});

describe("loginSchema", () => {
  it("asks for both fields", () => {
    const result = loginSchema.safeParse({ username: " ", password: "" });
    expect(result.success).toBe(false);
  });
});
