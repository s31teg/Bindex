import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isKnownDevice } from "@/server/auth/device";
import {
  createLoginRateLimiter,
  getLoginRateLimiter,
  login,
} from "@/server/auth/login";
import type { PasswordContext } from "@/server/auth/owner-password";
import { RateLimitedError } from "@/server/auth/rate-limit";
import {
  createSession,
  listSessions,
  validateSession,
} from "@/server/auth/sessions";
import {
  decideOpen,
  getSignInState,
  type SignInDeps,
} from "@/server/auth/sign-in";
import { sessions, users } from "@/server/db/schema";
import { NotFoundError, ValidationError } from "@/server/errors";
import { getSetting } from "@/server/services/settings";
import { AUD, TEAM } from "../../../../../test/helpers/access";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser, TEST_PASSWORD } from "../../../../../test/helpers/factories";
import {
  ACCESS_ENV,
  accessRow,
  networkRow,
  OPEN_HOST,
  writeSignInRow,
} from "../../../../../test/helpers/sign-in";
import {
  addAddressHandler,
  changePasswordForUser,
  changePasswordSchema,
  forgetAddressHandler,
  signOutDevice,
  signOutOtherDevices,
  turnSignInOffHandler,
  turnSignInOnHandler,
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

// --- Sign-in off: the switch, the addresses and the password checks -----------

describe("sign-in off: handlers", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const NONE: Record<string, string | undefined> = {};
  const headers = (init: Record<string, string> = {}) =>
    new Headers({ host: OPEN_HOST, ...init });
  const remembered = () => {
    const tokens: string[] = [];
    const context: PasswordContext = {
      ip: null,
      deviceToken: undefined,
      remember: async (token) => void tokens.push(token),
    };
    return { tokens, context };
  };
  const sessionIds = async () =>
    (await t.db.select({ id: sessions.id }).from(sessions)).map((r) => r.id);
  const valid = { ok: true as const, subject: "s" };
  const deps = (extra: SignInDeps = {}): SignInDeps => ({
    source: NONE,
    ...extra,
  });

  async function offOwner(addresses: string[] = [OPEN_HOST]) {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id, addresses));
    return user;
  }

  describe("turnSignInOffHandler (A9 to A11)", () => {
    it("A9 needed: a wrong password is a field error and writes no row", async () => {
      const user = await makeUser(t.db);
      const { tokens, context } = remembered();
      const error = await turnSignInOffHandler(
        t.db,
        user,
        null,
        { password: "not the password", addresses: [OPEN_HOST] },
        headers(),
        context,
        deps(),
      ).catch((e) => e);
      expect(error.details.issues).toEqual([
        { path: "password", message: "Wrong password." },
      ]);
      expect(await getSetting(t.db, "signInOff")).toBeUndefined();
      expect(tokens).toEqual([]);
    });

    it("A9 needed: an empty password is 'Enter your password.'", async () => {
      const user = await makeUser(t.db);
      const error = await turnSignInOffHandler(
        t.db,
        user,
        null,
        { password: "", addresses: [OPEN_HOST] },
        headers(),
        undefined,
        deps(),
      ).catch((e) => e);
      expect(error.details.issues).toEqual([
        { path: "password", message: "Enter your password." },
      ]);
    });

    it("A9 needed: the right password writes the network row, revokes no session and sets a device cookie", async () => {
      const user = await makeUser(t.db);
      const other = await createSession(t.db, user.id);
      const { tokens, context } = remembered();
      const result = await turnSignInOffHandler(
        t.db,
        user,
        null,
        { password: TEST_PASSWORD, addresses: [OPEN_HOST] },
        headers(),
        context,
        deps(),
      );
      expect(result).toEqual({ addresses: [OPEN_HOST], mode: "network" });
      expect(await getSetting(t.db, "signInOff")).toMatchObject({
        mode: "network",
        ownerId: user.id,
        addresses: [OPEN_HOST],
      });
      expect(await validateSession(t.db, other.token)).not.toBeNull();
      expect(tokens).toHaveLength(1);
      expect(isKnownDevice(tokens[0], user, new Date())).toBe(true);
    });

    it("A9 off: returns the stored addresses, no change", async () => {
      const user = await offOwner(["bindex.local"]);
      const result = await turnSignInOffHandler(
        t.db,
        user,
        null,
        { password: TEST_PASSWORD, addresses: [OPEN_HOST] },
        headers(),
        undefined,
        deps(),
      );
      expect(result).toEqual({ addresses: ["bindex.local"], mode: "network" });
    });

    it("A9 forced: 'This server is set to always need sign-in.', no row", async () => {
      const user = await makeUser(t.db);
      await expect(
        turnSignInOffHandler(
          t.db,
          user,
          null,
          { password: TEST_PASSWORD, addresses: [OPEN_HOST] },
          headers(),
          undefined,
          deps({ source: { BINDEX_SIGN_IN: "always" } }),
        ),
      ).rejects.toMatchObject({
        message: "This server is set to always need sign-in.",
      });
      expect(await getSetting(t.db, "signInOff")).toBeUndefined();
    });

    it("A10: the right password with Cf-Ray and no Access variables gives the through-Cloudflare message on addresses, no row", async () => {
      const user = await makeUser(t.db);
      const error = await turnSignInOffHandler(
        t.db,
        user,
        null,
        { password: TEST_PASSWORD, addresses: [OPEN_HOST] },
        headers({ "cf-ray": "x" }),
        undefined,
        deps(),
      ).catch((e) => e);
      expect(error.details.issues[0].path).toBe("addresses");
      expect(error.message).toMatch(
        /^This page came through Cloudflare, and Bindex is not set up/,
      );
      expect(await getSetting(t.db, "signInOff")).toBeUndefined();
    });

    it("A10a: with the Access variables and a valid token: row mode access with the team and audience", async () => {
      const user = await makeUser(t.db);
      const result = await turnSignInOffHandler(
        t.db,
        user,
        null,
        { password: TEST_PASSWORD, addresses: [OPEN_HOST] },
        headers({ "cf-access-jwt-assertion": "a.b.c" }),
        undefined,
        deps({ source: ACCESS_ENV, verifyAccess: async () => valid }),
      );
      expect(result.mode).toBe("access");
      expect(await getSetting(t.db, "signInOff")).toMatchObject({
        mode: "access",
        access: { teamDomain: TEAM, aud: AUD },
      });
    });

    it("A10b mismatch: turning off over a home-network row under Access signs the other sessions out and keeps this one", async () => {
      const user = await offOwner();
      const here = await createSession(t.db, user.id);
      const lan = await createSession(t.db, user.id);
      const result = await turnSignInOffHandler(
        t.db,
        user,
        here.sessionId,
        { password: TEST_PASSWORD, addresses: [OPEN_HOST] },
        headers({ "cf-access-jwt-assertion": "a.b.c" }),
        undefined,
        deps({ source: ACCESS_ENV, verifyAccess: async () => valid }),
      );
      expect(result.mode).toBe("access");
      expect(await validateSession(t.db, here.token)).not.toBeNull();
      expect(await validateSession(t.db, lan.token)).toBeNull();
    });

    it("A10a: a forged token gives the token message, no token gives the 'open it through Access' message, no row either way", async () => {
      const user = await makeUser(t.db);
      const forged = await turnSignInOffHandler(
        t.db,
        user,
        null,
        { password: TEST_PASSWORD, addresses: [OPEN_HOST] },
        headers({ "cf-access-jwt-assertion": "forged" }),
        undefined,
        deps({
          source: ACCESS_ENV,
          verifyAccess: async () => ({ ok: false, failure: "malformed" }),
        }),
      ).catch((e) => e);
      expect(forged.message).toMatch(
        /^This page did not carry a valid Cloudflare Access token/,
      );
      const none = await turnSignInOffHandler(
        t.db,
        user,
        null,
        { password: TEST_PASSWORD, addresses: [OPEN_HOST] },
        headers(),
        undefined,
        deps({
          source: ACCESS_ENV,
          verifyAccess: async () => {
            throw new Error("must not be asked without a header");
          },
        }),
      ).catch((e) => e);
      expect(none.message).toMatch(
        /Open Settings > Account through Cloudflare Access/,
      );
      expect(await getSetting(t.db, "signInOff")).toBeUndefined();
    });

    it("A11: no address chosen is 'Choose at least one address.', no row", async () => {
      const user = await makeUser(t.db);
      const error = await turnSignInOffHandler(
        t.db,
        user,
        null,
        { password: TEST_PASSWORD, addresses: [] },
        headers(),
        undefined,
        deps(),
      ).catch((e) => e);
      expect(error.message).toBe("Choose at least one address.");
      expect(await getSetting(t.db, "signInOff")).toBeUndefined();
    });
  });

  describe("turnSignInOnHandler (A12)", () => {
    it("needed: a no-op, 0 revoked, no password asked", async () => {
      const user = await makeUser(t.db);
      await createSession(t.db, user.id);
      const result = await turnSignInOnHandler(
        t.db,
        user,
        null,
        { password: "" },
        headers(),
        undefined,
        deps(),
      );
      expect(result).toEqual({ revokedSessions: 0 });
      expect(await sessionIds()).toHaveLength(1);
    });

    it("forced: a no-op even with a row", async () => {
      const user = await offOwner();
      const result = await turnSignInOnHandler(
        t.db,
        user,
        null,
        { password: "" },
        headers(),
        undefined,
        deps({ source: { BINDEX_SIGN_IN: "always" } }),
      );
      expect(result).toEqual({ revokedSessions: 0 });
      expect(await getSetting(t.db, "signInOff")).toBeDefined();
    });

    it("off: the right password deletes the row, revokes 3 others, keeps this one and sets a device cookie", async () => {
      const user = await offOwner();
      const here = await createSession(t.db, user.id);
      for (let i = 0; i < 3; i++) await createSession(t.db, user.id);
      const { tokens, context } = remembered();
      const result = await turnSignInOnHandler(
        t.db,
        user,
        here.sessionId,
        { password: TEST_PASSWORD },
        headers(),
        context,
        deps(),
      );
      expect(result).toEqual({ revokedSessions: 3 });
      expect(await getSetting(t.db, "signInOff")).toBeUndefined();
      expect(await sessionIds()).toEqual([here.sessionId]);
      expect(tokens).toHaveLength(1);
    });

    it("off: a wrong or missing password changes nothing", async () => {
      const user = await offOwner();
      await createSession(t.db, user.id);
      for (const password of ["", "wrong password"]) {
        await expect(
          turnSignInOnHandler(
            t.db,
            user,
            null,
            { password },
            headers(),
            undefined,
            deps(),
          ),
        ).rejects.toBeInstanceOf(ValidationError);
      }
      expect(await getSetting(t.db, "signInOff")).toBeDefined();
      expect(await sessionIds()).toHaveLength(1);
    });

    it("mismatched: needs the password and clears the row", async () => {
      const user = await makeUser(t.db);
      await writeSignInRow(t.db, accessRow(user.id));
      await expect(
        turnSignInOnHandler(
          t.db,
          user,
          null,
          { password: "" },
          headers(),
          undefined,
          deps(),
        ),
      ).rejects.toBeInstanceOf(ValidationError);
      const result = await turnSignInOnHandler(
        t.db,
        user,
        null,
        { password: TEST_PASSWORD },
        headers(),
        undefined,
        deps(),
      );
      expect(result.revokedSessions).toBe(0);
      expect(await getSetting(t.db, "signInOff")).toBeUndefined();
    });

    it("A12a: an unparsable row reads as needed, so the handler is a no-op (the service and the command line delete it)", async () => {
      const user = await makeUser(t.db);
      await writeSignInRow(t.db, { since: 5 });
      expect(
        await turnSignInOnHandler(
          t.db,
          user,
          null,
          { password: "" },
          headers(),
          undefined,
          deps(),
        ),
      ).toEqual({ revokedSessions: 0 });
    });
  });

  describe("addAddressHandler and forgetAddressHandler (A13 to A15, A17a)", () => {
    it("A13 needed and forced: 'Sign-in is not off.'", async () => {
      const user = await makeUser(t.db);
      const add = (extra: SignInDeps) =>
        addAddressHandler(
          t.db,
          user,
          null,
          { password: TEST_PASSWORD },
          headers({ host: "bindex.local" }),
          undefined,
          deps(extra),
        );
      await expect(add({})).rejects.toMatchObject({
        message: "Sign-in is not off.",
      });
      await writeSignInRow(t.db, networkRow(user.id));
      await expect(
        add({ source: { BINDEX_SIGN_IN: "always" } }),
      ).rejects.toMatchObject({
        message: "Sign-in is not off.",
      });
    });

    it("A13 off: the right password adds bindex.local, and /enter then opens there; the password comes first", async () => {
      const user = await offOwner();
      await expect(
        addAddressHandler(
          t.db,
          user,
          null,
          { password: "wrong password" },
          headers({ host: "bindex.local" }),
          undefined,
          deps(),
        ),
      ).rejects.toMatchObject({ message: "Wrong password." });
      expect((await getSetting(t.db, "signInOff"))?.addresses).toEqual([
        OPEN_HOST,
      ]);
      const result = await addAddressHandler(
        t.db,
        user,
        null,
        { password: TEST_PASSWORD },
        headers({ host: "bindex.local" }),
        undefined,
        deps(),
      );
      expect(result.addresses).toEqual([OPEN_HOST, "bindex.local"]);
      expect(
        await decideOpen(t.db, headers({ host: "bindex.local" }), deps()),
      ).toEqual({ open: true, ownerId: user.id });
    });

    it("A14: with 20 already listed, 'This list is full: forget an address first.'", async () => {
      const full = Array.from({ length: 20 }, (_, i) => `h${i}.example.com`);
      const user = await offOwner(full);
      await expect(
        addAddressHandler(
          t.db,
          user,
          null,
          { password: TEST_PASSWORD },
          headers({ host: "one-more.example.com" }),
          undefined,
          deps(),
        ),
      ).rejects.toMatchObject({
        message: "This list is full: forget an address first.",
      });
    });

    it("A15: forgetting removes it, refuses new browsers there, and a session already open there stays valid; no password", async () => {
      const user = await offOwner([OPEN_HOST, "bindex.local"]);
      const session = await createSession(t.db, user.id);
      const result = await forgetAddressHandler(
        t.db,
        user,
        null,
        { address: "bindex.local" },
        headers(),
        undefined,
        deps(),
      );
      expect(result.addresses).toEqual([OPEN_HOST]);
      expect(
        await decideOpen(t.db, headers({ host: "bindex.local" }), deps()),
      ).toMatchObject({
        open: false,
        reason: "new-address",
        address: "bindex.local",
      });
      expect(await validateSession(t.db, session.token)).not.toBeNull();
    });

    it("A15 needed and forced: 'Sign-in is not off.'", async () => {
      const user = await makeUser(t.db);
      await expect(
        forgetAddressHandler(
          t.db,
          user,
          null,
          { address: "x.example.com" },
          headers(),
          undefined,
          deps(),
        ),
      ).rejects.toMatchObject({ message: "Sign-in is not off." });
    });

    it("A17a: two additions at the same moment from two names list both", async () => {
      const user = await offOwner();
      await Promise.all(
        ["a.example.com", "b.example.com"].map((host) =>
          addAddressHandler(
            t.db,
            user,
            null,
            { password: TEST_PASSWORD },
            headers({ host }),
            undefined,
            deps(),
          ),
        ),
      );
      expect(
        [...((await getSetting(t.db, "signInOff"))?.addresses ?? [])].sort(),
      ).toEqual([OPEN_HOST, "a.example.com", "b.example.com"].sort());
    });
  });

  describe("changePasswordForUser while off (A8, A20)", () => {
    it("A8 needed: 11 wrong current passwords are 11 'Wrong password' answers, with no limiter, as today", async () => {
      const user = await makeUser(t.db);
      for (let i = 0; i < 11; i++) {
        const error = await changePasswordForUser(
          t.db,
          user.id,
          null,
          data({ currentPassword: "not the password" }),
        ).catch((e) => e);
        expect(error).toBeInstanceOf(ValidationError);
        expect(error.details.issues[0]).toEqual({
          path: "currentPassword",
          message: "Wrong password",
        });
      }
    });

    it("A8 off: the 11th wrong current password is rate limited", async () => {
      const user = await offOwner();
      for (let i = 0; i < 10; i++) {
        const error = await changePasswordForUser(
          t.db,
          user.id,
          null,
          data({ currentPassword: "not the password" }),
        ).catch((e) => e);
        expect(error.details.issues[0].message).toBe("Wrong password.");
      }
      await expect(
        changePasswordForUser(
          t.db,
          user.id,
          null,
          data({ currentPassword: "not the password" }),
        ),
      ).rejects.toBeInstanceOf(RateLimitedError);
      // The right password is refused too while the allowance is full.
      await expect(
        changePasswordForUser(t.db, user.id, null, data()),
      ).rejects.toBeInstanceOf(RateLimitedError);
    });

    it("A8 off: a blank current password is an error on its own field", async () => {
      const user = await offOwner();
      const error = await changePasswordForUser(
        t.db,
        user.id,
        null,
        data({ currentPassword: " " }),
      ).catch((e) => e);
      expect(error).toBeInstanceOf(ValidationError);
      expect(error.details.issues[0].path).toBe("currentPassword");
    });

    it("A20 needed: the password changes as today and no device cookie is set", async () => {
      const user = await makeUser(t.db);
      const { tokens, context } = remembered();
      await changePasswordForUser(t.db, user.id, null, data(), context);
      expect(tokens).toEqual([]);
    });

    it("A20 off: the password changes, a device cookie valid under the new hash is set, and after 50 unknown-browser failures this browser can still turn sign-in on", async () => {
      const user = await offOwner();
      const here = await createSession(t.db, user.id);
      const { tokens, context } = remembered();
      await changePasswordForUser(
        t.db,
        user.id,
        here.sessionId,
        data(),
        context,
      );
      expect(tokens).toHaveLength(1);
      const [row] = await t.db
        .select()
        .from(users)
        .where(eq(users.id, user.id));
      expect(isKnownDevice(tokens[0], row, new Date())).toBe(true);

      const limiter = getLoginRateLimiter();
      for (let i = 0; i < 50; i++) limiter.fail(null, user.username, false);

      // An unknown browser is locked out ...
      await expect(
        turnSignInOnHandler(
          t.db,
          user,
          here.sessionId,
          { password: NEW_PASSWORD },
          headers(),
          { ip: null, deviceToken: undefined },
          deps(),
        ),
      ).rejects.toBeInstanceOf(RateLimitedError);
      // ... and the browser that changed the password is not.
      const result = await turnSignInOnHandler(
        t.db,
        user,
        here.sessionId,
        { password: NEW_PASSWORD },
        headers(),
        { ip: null, deviceToken: tokens[0] },
        deps(),
      );
      expect(result.revokedSessions).toBe(0);
      expect(await getSetting(t.db, "signInOff")).toBeUndefined();
    });
  });

  describe("A16: one allowance across the switch, tokens and the password change", () => {
    it("11 wrong passwords spread across the three, then the right one is rate limited and nothing changed", async () => {
      const { createTokenForUser } = await import("../api/handlers");
      const user = await offOwner();
      const wrong = (promise: Promise<unknown>) => promise.catch((e) => e);
      for (let i = 0; i < 4; i++) {
        await wrong(
          turnSignInOffHandler(
            t.db,
            user,
            null,
            { password: "wrong password", addresses: [OPEN_HOST] },
            headers(),
            undefined,
            deps(),
          ),
        );
      }
      for (let i = 0; i < 4; i++) {
        await wrong(
          createTokenForUser(
            t.db,
            user.id,
            {
              name: "t",
              scopes: ["read"],
              expires: "never",
              password: "wrong password",
            },
            new Date(),
            { ip: null, deviceToken: undefined },
          ),
        );
      }
      for (let i = 0; i < 2; i++) {
        await wrong(
          changePasswordForUser(
            t.db,
            user.id,
            null,
            data({ currentPassword: "wrong password" }),
          ),
        );
      }
      await wrong(
        turnSignInOnHandler(
          t.db,
          user,
          null,
          { password: "wrong password" },
          headers(),
          undefined,
          deps(),
        ),
      );
      await expect(
        turnSignInOnHandler(
          t.db,
          user,
          null,
          { password: TEST_PASSWORD },
          headers(),
          undefined,
          deps(),
        ),
      ).rejects.toBeInstanceOf(RateLimitedError);
      expect(await getSetting(t.db, "signInOff")).toBeDefined();
      expect(await getSignInState(t.db, NONE)).toMatchObject({ state: "off" });
    });
  });

  describe("A18: what only takes access away needs no password", () => {
    it("signing a browser out, signing the others out and forgetting an address work while off", async () => {
      const user = await offOwner([OPEN_HOST, "bindex.local"]);
      const here = await createSession(t.db, user.id);
      const other = await createSession(t.db, user.id);
      await signOutDevice(t.db, user.id, here.sessionId, {
        sessionId: other.sessionId,
      });
      expect(await validateSession(t.db, other.token)).toBeNull();
      await createSession(t.db, user.id);
      expect(await signOutOtherDevices(t.db, user.id, here.sessionId)).toEqual({
        count: 1,
      });
      await forgetAddressHandler(
        t.db,
        user,
        null,
        { address: "bindex.local" },
        headers(),
        undefined,
        deps(),
      );
      expect((await getSetting(t.db, "signInOff"))?.addresses).toEqual([
        OPEN_HOST,
      ]);
    });
  });
});
