import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/server/db/types";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeUser, TEST_PASSWORD } from "../../../test/helpers/factories";
import { networkRow, writeSignInRow } from "../../../test/helpers/sign-in";
import { isKnownDevice, issueDeviceToken } from "./device";
import { createLoginRateLimiter, login } from "./login";
import {
  confirmOwnerPassword,
  GATED_MISSING_MESSAGE,
  isKnownDeviceHere,
  type PasswordContext,
  requirePasswordWhileOff,
} from "./owner-password";
import { RateLimitedError } from "./rate-limit";

const t = setupTestDb();
beforeEach(async () => {
  await resetData(t.db);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const context = (extra: Partial<PasswordContext> = {}): PasswordContext => ({
  ip: null,
  deviceToken: undefined,
  ...extra,
});

const attempt = (
  limiter: ReturnType<typeof createLoginRateLimiter>,
  password: string | undefined,
  ctx: PasswordContext = context(),
) =>
  confirmOwnerPassword(t.db, {
    password,
    field: "password",
    missingMessage: "Enter your password.",
    context: ctx,
    limiter,
  });

describe("confirmOwnerPassword", () => {
  it("a missing password is a field error and the limiter is untouched", async () => {
    await makeUser(t.db);
    const limiter = createLoginRateLimiter();
    const spy = vi.spyOn(limiter, "check");
    for (const missing of [undefined, ""]) {
      const error = await attempt(limiter, missing).catch((e) => e);
      expect(error.details.issues).toEqual([
        { path: "password", message: "Enter your password." },
      ]);
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it("a wrong password is a field error and one failure", async () => {
    const user = await makeUser(t.db);
    const limiter = createLoginRateLimiter();
    const fail = vi.spyOn(limiter, "fail");
    const error = await attempt(limiter, "not the password").catch((e) => e);
    expect(error.details.issues).toEqual([
      { path: "password", message: "Wrong password." },
    ]);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(fail).toHaveBeenCalledWith(null, user.username, false);
  });

  it("the right password succeeds, returns the user, and remembers a token isKnownDevice accepts", async () => {
    const user = await makeUser(t.db);
    const limiter = createLoginRateLimiter();
    const succeed = vi.spyOn(limiter, "succeed");
    const remembered: string[] = [];
    const result = await attempt(
      limiter,
      TEST_PASSWORD,
      context({
        remember: async (token) => void remembered.push(token),
      }),
    );
    expect(result).toMatchObject({ userId: user.id, username: user.username });
    expect(succeed).toHaveBeenCalledTimes(1);
    expect(remembered).toHaveLength(1);
    expect(isKnownDevice(remembered[0], user, new Date())).toBe(true);
  });

  it("the 11th failure in a minute is rate limited, shared with login()", async () => {
    const user = await makeUser(t.db);
    const limiter = createLoginRateLimiter();
    for (let i = 0; i < 5; i++) {
      await attempt(limiter, "wrong password").catch(() => {});
      await login(
        t.db,
        { username: user.username, password: "wrong password" },
        { limiter },
      ).catch(() => {});
    }
    // Ten failures across both channels: the next of either is refused.
    await expect(attempt(limiter, TEST_PASSWORD)).rejects.toBeInstanceOf(
      RateLimitedError,
    );
    await expect(
      login(
        t.db,
        { username: user.username, password: TEST_PASSWORD },
        { limiter },
      ),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });

  it("a rate-limited check does not verify the password or remember a device", async () => {
    await makeUser(t.db);
    const limiter = createLoginRateLimiter({ userBurstLimit: 1 });
    await attempt(limiter, "wrong password").catch(() => {});
    const remember = vi.fn(async () => {});
    await expect(
      attempt(limiter, TEST_PASSWORD, context({ remember })),
    ).rejects.toBeInstanceOf(RateLimitedError);
    expect(remember).not.toHaveBeenCalled();
  });

  it("a known device has its own allowance: unknown failures never fill it", async () => {
    const user = await makeUser(t.db);
    const limiter = createLoginRateLimiter();
    for (let i = 0; i < 60; i++) {
      limiter.fail(null, user.username, false);
    }
    await expect(attempt(limiter, TEST_PASSWORD)).rejects.toBeInstanceOf(
      RateLimitedError,
    );
    const deviceToken = issueDeviceToken(user, new Date());
    const result = await attempt(
      limiter,
      TEST_PASSWORD,
      context({ deviceToken }),
    );
    expect(result.userId).toBe(user.id);
  });

  it("is unauthorised when there is not exactly one account", async () => {
    const limiter = createLoginRateLimiter();
    await expect(attempt(limiter, TEST_PASSWORD)).rejects.toMatchObject({
      message: "Sign in to continue",
    });
    await makeUser(t.db);
    await makeUser(t.db);
    await expect(attempt(limiter, TEST_PASSWORD)).rejects.toMatchObject({
      message: "Sign in to continue",
    });
  });

  it("uses the client address when one is known", async () => {
    const user = await makeUser(t.db);
    const limiter = createLoginRateLimiter();
    const fail = vi.spyOn(limiter, "fail");
    await attempt(limiter, "nope", context({ ip: "192.0.2.77" })).catch(
      () => {},
    );
    expect(fail).toHaveBeenCalledWith("192.0.2.77", user.username, false);
  });
});

describe("requirePasswordWhileOff", () => {
  const call = (password: string | undefined, ctx = context()) =>
    requirePasswordWhileOff(t.db, { password, context: ctx });

  it("does nothing while needed and while forced", async () => {
    const user = await makeUser(t.db);
    await call(undefined);
    await writeSignInRow(t.db, networkRow(user.id));
    vi.stubEnv("BINDEX_SIGN_IN", "always");
    await call(undefined);
    await call("anything at all");
  });

  it("asks while off, with the gated-form wording", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    const error = await call(undefined).catch((e) => e);
    expect(error.details.issues).toEqual([
      { path: "password", message: GATED_MISSING_MESSAGE },
    ]);
    expect(GATED_MISSING_MESSAGE).toBe(
      "Enter your password: sign-in is off, so this change needs it.",
    );
    await expect(call("wrong password")).rejects.toMatchObject({
      message: "Wrong password.",
    });
    await expect(call(TEST_PASSWORD)).resolves.toBeUndefined();
  });

  it("asks while mismatched (the Access variables appeared)", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    vi.stubEnv(
      "BINDEX_ACCESS_TEAM_DOMAIN",
      "example-team.cloudflareaccess.com",
    );
    vi.stubEnv("BINDEX_ACCESS_AUD", "a".repeat(64));
    await expect(call(undefined)).rejects.toMatchObject({
      details: { issues: [{ path: "password" }] },
    });
  });

  it("asks when the state read throws", async () => {
    await makeUser(t.db);
    vi.spyOn(console, "error").mockImplementation(() => {});
    // A database whose settings read fails but whose user read works.
    const real = t.db;
    const flaky = new Proxy(real, {
      get(target, property, receiver) {
        if (property === "select") {
          return (...args: unknown[]) => {
            const fields = args[0] as Record<string, unknown> | undefined;
            if (fields && "value" in fields) throw new Error("down");
            return (target.select as (...a: unknown[]) => unknown)(...args);
          };
        }
        return Reflect.get(target, property, receiver);
      },
    }) as Database;
    const error = await requirePasswordWhileOff(flaky, {
      password: undefined,
      context: context(),
    }).catch((e) => e);
    expect(error.details.issues[0].path).toBe("password");
  });

  it("remembers a device after a right password, through the shared limiter", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    const remember = vi.fn(async () => {});
    await call(TEST_PASSWORD, context({ remember }));
    expect(remember).toHaveBeenCalledTimes(1);
  });
});

describe("isKnownDeviceHere", () => {
  it("is true for a token issued to the one account, false otherwise", async () => {
    const user = await makeUser(t.db);
    const token = issueDeviceToken(user, new Date());
    expect(await isKnownDeviceHere(t.db, token)).toBe(true);
    expect(await isKnownDeviceHere(t.db, undefined)).toBe(false);
    expect(await isKnownDeviceHere(t.db, "")).toBe(false);
    expect(await isKnownDeviceHere(t.db, `${token}x`)).toBe(false);
    expect(
      await isKnownDeviceHere(
        t.db,
        token,
        new Date(Date.now() + 366 * 86_400_000),
      ),
    ).toBe(false);
  });

  it("is false when there is no account, or a token from another password", async () => {
    expect(await isKnownDeviceHere(t.db, "x.1.y")).toBe(false);
    const user = await makeUser(t.db);
    const token = issueDeviceToken(
      { id: user.id, passwordHash: "other" },
      new Date(),
    );
    expect(await isKnownDeviceHere(t.db, token)).toBe(false);
  });
});
