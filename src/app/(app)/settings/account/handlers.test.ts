import { beforeEach, describe, expect, it } from "vitest";
import { createLoginRateLimiter, login } from "@/server/auth/login";
import {
  createSession,
  listSessions,
  validateSession,
} from "@/server/auth/sessions";
import { NotFoundError, ValidationError } from "@/server/errors";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser, TEST_PASSWORD } from "../../../../../test/helpers/factories";
import {
  changePasswordForUser,
  changePasswordSchema,
  signOutDevice,
  signOutOtherDevices,
} from "./handlers";

const t = setupTestDb();
beforeEach(() => resetData(t.db));

const NEW_PASSWORD = "another long password";
const data = (overrides = {}) =>
  changePasswordSchema.parse({
    currentPassword: TEST_PASSWORD,
    newPassword: NEW_PASSWORD,
    confirmPassword: NEW_PASSWORD,
    ...overrides,
  });

describe("changePasswordForUser", () => {
  it("changes the password, keeps this device and signs the others out", async () => {
    const user = await makeUser(t.db);
    const here = await createSession(t.db, user.id);
    const other = await createSession(t.db, user.id);
    const result = await changePasswordForUser(
      t.db,
      user.id,
      here.sessionId,
      data(),
    );
    expect(result.revokedSessions).toBe(1);
    expect(await validateSession(t.db, here.token)).not.toBeNull();
    expect(await validateSession(t.db, other.token)).toBeNull();
    const signedIn = await login(
      t.db,
      { username: user.username, password: NEW_PASSWORD },
      { limiter: createLoginRateLimiter() },
    );
    expect(signedIn.userId).toBe(user.id);
  });

  it("reports a wrong current password on its own field", async () => {
    const user = await makeUser(t.db);
    const error = await changePasswordForUser(
      t.db,
      user.id,
      null,
      data({ currentPassword: "not the password" }),
    ).catch((e) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.details.issues[0].path).toBe("currentPassword");
  });
});

describe("changePasswordSchema", () => {
  it("needs matching, long enough new passwords", () => {
    expect(
      changePasswordSchema.safeParse({
        currentPassword: "x",
        newPassword: "short",
        confirmPassword: "short",
      }).success,
    ).toBe(false);
    const mismatch = changePasswordSchema.safeParse({
      currentPassword: "x",
      newPassword: NEW_PASSWORD,
      confirmPassword: "different",
    });
    expect(mismatch.success).toBe(false);
    if (!mismatch.success) {
      expect(mismatch.error.issues[0]?.path).toEqual(["confirmPassword"]);
    }
  });
});

describe("signing out devices", () => {
  it("signs out one other device", async () => {
    const user = await makeUser(t.db);
    const here = await createSession(t.db, user.id);
    const other = await createSession(t.db, user.id);
    await signOutDevice(t.db, user.id, here.sessionId, {
      sessionId: other.sessionId,
    });
    expect(await validateSession(t.db, other.token)).toBeNull();
    expect(await validateSession(t.db, here.token)).not.toBeNull();
  });

  it("refuses to sign out this device, and another person's device", async () => {
    const user = await makeUser(t.db);
    const stranger = await makeUser(t.db);
    const here = await createSession(t.db, user.id);
    const theirs = await createSession(t.db, stranger.id);
    await expect(
      signOutDevice(t.db, user.id, here.sessionId, {
        sessionId: here.sessionId,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      signOutDevice(t.db, user.id, here.sessionId, {
        sessionId: theirs.sessionId,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await validateSession(t.db, theirs.token)).not.toBeNull();
  });

  it("signs out every other device and counts them", async () => {
    const user = await makeUser(t.db);
    const here = await createSession(t.db, user.id);
    await createSession(t.db, user.id);
    await createSession(t.db, user.id);
    expect(await signOutOtherDevices(t.db, user.id, here.sessionId)).toEqual({
      count: 2,
    });
    const left = await listSessions(t.db, user.id, {
      currentSessionId: here.sessionId,
    });
    expect(left).toHaveLength(1);
    expect(left[0]?.current).toBe(true);
  });
});
