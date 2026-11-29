import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  listApiTokens,
  verifyPresentedApiToken,
} from "@/server/auth/api-tokens";
import { isKnownDevice } from "@/server/auth/device";
import type { PasswordContext } from "@/server/auth/owner-password";
import { apiTokens } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { NotFoundError } from "@/server/errors";
import { TOOL_NAMES } from "@/server/mcp";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser, TEST_PASSWORD } from "../../../../../test/helpers/factories";
import {
  networkRow,
  writeSignInRow,
} from "../../../../../test/helpers/sign-in";
import {
  createTokenForUser,
  createTokenSchema,
  expiryDate,
  revokeTokenForUser,
  revokeTokenSchema,
} from "./handlers";
import { mcpToolRows, TOOL_DESCRIPTIONS } from "./mcp-tools";

const t = setupTestDb();
beforeEach(() => resetData(t.db));

const NOW = new Date("2030-01-01T00:00:00.000Z");

describe("createTokenSchema", () => {
  it("needs a name and at least one known scope", () => {
    expect(
      createTokenSchema.safeParse({ name: " ", scopes: ["read"] }).success,
    ).toBe(false);
    expect(createTokenSchema.safeParse({ name: "a", scopes: [] }).success).toBe(
      false,
    );
    expect(
      createTokenSchema.safeParse({ name: "a", scopes: ["root"] }).success,
    ).toBe(false);
    const ok = createTokenSchema.parse({
      name: " a ",
      scopes: ["read", "write"],
    });
    expect(ok).toEqual({
      name: "a",
      scopes: ["read", "write"],
      expires: "never",
    });
  });
});

describe("createTokenForUser", () => {
  it("returns the whole token once; the list holds only the prefix", async () => {
    const user = await makeUser(t.db);
    const created = await createTokenForUser(
      t.db,
      user.id,
      createTokenSchema.parse({
        name: "Claude Code",
        scopes: ["read", "write"],
        expires: "30",
      }),
      NOW,
    );
    expect(created.token).toMatch(/^bdx_[0-9a-f]{8}_/);
    expect(created.expiresAt).toBe("2030-01-31T00:00:00.000Z");
    const [row] = await listApiTokens(t.db, user.id);
    expect(row?.prefix).toBe(created.prefix);
    expect(JSON.stringify(row)).not.toContain(created.token);
    const verified = await verifyPresentedApiToken(t.db, created.token, NOW);
    expect(verified?.scopes).toEqual(["read", "write"]);
  });

  it("leaves the expiry empty for 'never'", () => {
    expect(expiryDate("never", NOW)).toBeNull();
    expect(expiryDate("365", NOW)?.toISOString()).toBe(
      "2031-01-01T00:00:00.000Z",
    );
  });
});

describe("revokeTokenForUser", () => {
  it("revokes the token so it stops working", async () => {
    const user = await makeUser(t.db);
    const created = await createTokenForUser(
      t.db,
      user.id,
      createTokenSchema.parse({ name: "x", scopes: ["read"] }),
    );
    const tokenId = (await listApiTokens(t.db, user.id))[0]?.id as string;
    await revokeTokenForUser(
      t.db,
      user.id,
      revokeTokenSchema.parse({ tokenId }),
    );
    expect(await verifyPresentedApiToken(t.db, created.token)).toBeNull();
  });

  it("cannot revoke someone else's token", async () => {
    const owner = await makeUser(t.db);
    const stranger = await makeUser(t.db);
    await createTokenForUser(
      t.db,
      owner.id,
      createTokenSchema.parse({ name: "x", scopes: ["read"] }),
    );
    const tokenId = (await listApiTokens(t.db, owner.id))[0]?.id as string;
    await expect(
      revokeTokenForUser(t.db, stranger.id, { tokenId }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("mcpToolRows", () => {
  it("lists every tool the server exposes, read first, each with a line", () => {
    const rows = mcpToolRows();
    const all = [...TOOL_NAMES.read, ...TOOL_NAMES.write, ...TOOL_NAMES.print];
    expect(rows.map((row) => row.name).sort()).toEqual([...all].sort());
    for (const row of rows) expect(TOOL_DESCRIPTIONS[row.name]).toBeTruthy();
    const firstWrite = rows.findIndex((row) => row.access === "write");
    expect(
      rows.slice(0, firstWrite).every((row) => row.access === "read"),
    ).toBe(true);
    // print_label needs the print scope, so it says PRINT, not WRITE.
    expect(rows.find((row) => row.name === "print_label")?.access).toBe(
      "print",
    );
    expect(rows.filter((row) => row.access === "print")).toHaveLength(
      TOOL_NAMES.print.length,
    );
    expect(rows.filter((row) => row.access === "read")).toHaveLength(
      TOOL_NAMES.read.length,
    );
  });
});

describe("createTokenForUser while sign-in is off (A3, A4, A21)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const input = (password?: string) =>
    createTokenSchema.parse({
      name: "Claude Code",
      scopes: ["read"],
      ...(password === undefined ? {} : { password }),
    });
  const tokenCount = async () =>
    (await t.db.select({ id: apiTokens.id }).from(apiTokens)).length;
  const remembering = () => {
    const tokens: string[] = [];
    const context: PasswordContext = {
      ip: null,
      deviceToken: undefined,
      remember: async (token) => void tokens.push(token),
    };
    return { tokens, context };
  };

  it("needed: no password is asked, and one that is sent is ignored", async () => {
    const user = await makeUser(t.db);
    await createTokenForUser(t.db, user.id, input(), NOW);
    await createTokenForUser(t.db, user.id, input("not the password"), NOW);
    expect(await tokenCount()).toBe(2);
  });

  it("needed: no device cookie is set by making a token", async () => {
    const user = await makeUser(t.db);
    const { tokens, context } = remembering();
    await createTokenForUser(t.db, user.id, input(TEST_PASSWORD), NOW, context);
    expect(tokens).toEqual([]);
  });

  it("A3 off: no password is a field error on password, and no token is made", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    const error = await createTokenForUser(t.db, user.id, input(), NOW).catch(
      (e) => e,
    );
    expect(error.details.issues).toEqual([
      {
        path: "password",
        message:
          "Enter your password: sign-in is off, so this change needs it.",
      },
    ]);
    expect(await tokenCount()).toBe(0);
  });

  it("A4 off: a wrong password is 'Wrong password.' and a failure on the limiter; the right one makes the token and sets a device cookie", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    const { tokens, context } = remembering();
    const wrong = await createTokenForUser(
      t.db,
      user.id,
      input("not the password"),
      NOW,
      context,
    ).catch((e) => e);
    expect(wrong.details.issues).toEqual([
      { path: "password", message: "Wrong password." },
    ]);
    expect(await tokenCount()).toBe(0);
    expect(tokens).toEqual([]);

    const created = await createTokenForUser(
      t.db,
      user.id,
      input(TEST_PASSWORD),
      NOW,
      context,
    );
    expect(created.token).toMatch(/^bdx_/);
    expect(await tokenCount()).toBe(1);
    expect(tokens).toHaveLength(1);
    expect(isKnownDevice(tokens[0], user, new Date())).toBe(true);
  });

  it("the password never reaches the stored token or the result", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    const created = await createTokenForUser(
      t.db,
      user.id,
      input(TEST_PASSWORD),
      NOW,
      { ip: null, deviceToken: undefined },
    );
    expect(JSON.stringify(created)).not.toContain(TEST_PASSWORD);
  });

  it("A21: without a password while the state read throws, it is refused with the password field error (unknown acts as off)", async () => {
    const user = await makeUser(t.db);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const flaky = new Proxy(t.db, {
      get(target, property, receiver) {
        if (property === "select") {
          return (...args: unknown[]) => {
            const fields = args[0] as Record<string, unknown> | undefined;
            if (fields && "value" in fields) throw new Error("down");
            return (target.select as (...a: unknown[]) => unknown)(...args);
          };
        }
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }) as Database;
    const error = await createTokenForUser(flaky, user.id, input(), NOW).catch(
      (e) => e,
    );
    expect(error.details.issues[0].path).toBe("password");
    expect(await tokenCount()).toBe(0);
  });

  it("A18: revoking a token needs no password while off", async () => {
    const user = await makeUser(t.db);
    const created = await createTokenForUser(t.db, user.id, input(), NOW);
    await writeSignInRow(t.db, networkRow(user.id));
    const [row] = await t.db.select().from(apiTokens);
    await revokeTokenForUser(t.db, user.id, { tokenId: row?.id as string });
    expect(await verifyPresentedApiToken(t.db, created.token)).toBeNull();
  });
});
