import { beforeEach, describe, expect, it } from "vitest";
import {
  listApiTokens,
  verifyPresentedApiToken,
} from "@/server/auth/api-tokens";
import { NotFoundError } from "@/server/errors";
import { TOOL_NAMES } from "@/server/mcp";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser } from "../../../../../test/helpers/factories";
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
