import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeUser } from "../../../test/helpers/factories";
import { apiTokens } from "../db/schema";
import { NotFoundError, ValidationError } from "../errors";
import {
  API_TOKEN_TOUCH_INTERVAL_MS,
  createApiToken,
  listApiTokens,
  revokeApiToken,
  verifyPresentedApiToken,
} from "./api-tokens";
import { hashToken, looksLikeApiToken } from "./tokens";

const t = setupTestDb();
beforeEach(() => resetData(t.db));

const T0 = new Date("2030-01-01T00:00:00.000Z");
const after = (ms: number) => new Date(T0.getTime() + ms);
const MINUTE = API_TOKEN_TOUCH_INTERVAL_MS;
const DAY = 24 * 60 * MINUTE;

async function rowFor(id: string) {
  const [row] = await t.db.select().from(apiTokens).where(eq(apiTokens.id, id));
  return row;
}

describe("createApiToken", () => {
  it("returns the plaintext once and stores only its hash", async () => {
    const user = await makeUser(t.db);
    const created = await createApiToken(
      t.db,
      user.id,
      { name: "  Claude  ", scopes: ["read", "write"] },
      T0,
    );
    expect(looksLikeApiToken(created.token)).toBe(true);
    expect(created.name).toBe("Claude");
    expect(created.scopes).toEqual(["read", "write"]);
    expect(created.prefix).toBe(created.token.split("_")[1]);

    const row = await rowFor(created.id);
    expect(row?.tokenHash).toBe(hashToken(created.token));
    expect(JSON.stringify(row)).not.toContain(created.token);
    expect(row?.createdAt).toEqual(T0);
    expect(row?.expiresAt).toBeNull();
  });

  it("de-duplicates scopes", async () => {
    const user = await makeUser(t.db);
    const created = await createApiToken(t.db, user.id, {
      name: "x",
      scopes: ["read", "read", "print"],
    });
    expect(created.scopes).toEqual(["read", "print"]);
  });

  it("requires a name, at least one scope, known scopes and a future expiry", async () => {
    const user = await makeUser(t.db);
    const bad = [
      { name: "  ", scopes: ["read"] as const },
      { name: "x", scopes: [] as const },
      { name: "x", scopes: ["root"] as never },
      { name: "x", scopes: ["read"] as const, expiresAt: T0 },
      { name: "x", scopes: ["read"] as const, expiresAt: after(-1000) },
    ];
    for (const input of bad) {
      await expect(
        createApiToken(t.db, user.id, input, T0),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await listApiTokens(t.db, user.id)).toHaveLength(0);
  });
});

describe("listApiTokens", () => {
  it("lists a user's tokens newest first, never with the hash or the token", async () => {
    const user = await makeUser(t.db);
    const other = await makeUser(t.db);
    const a = await createApiToken(
      t.db,
      user.id,
      { name: "first", scopes: ["read"] },
      T0,
    );
    const b = await createApiToken(
      t.db,
      user.id,
      { name: "second", scopes: ["admin"] },
      after(1000),
    );
    await createApiToken(t.db, other.id, { name: "theirs", scopes: ["read"] });

    const list = await listApiTokens(t.db, user.id);
    expect(list.map((x) => x.name)).toEqual(["second", "first"]);
    const text = JSON.stringify(list);
    expect(text).not.toContain("tokenHash");
    expect(text).not.toContain(a.token);
    expect(text).not.toContain(b.token);
    expect(text).not.toContain(hashToken(a.token));
    expect(list[0]).not.toHaveProperty("token");
  });
});

describe("verifyPresentedApiToken", () => {
  it("accepts a good token and reports user, id and scopes", async () => {
    const user = await makeUser(t.db);
    const created = await createApiToken(
      t.db,
      user.id,
      { name: "x", scopes: ["read", "print"] },
      T0,
    );
    expect(
      await verifyPresentedApiToken(t.db, created.token, after(1000)),
    ).toEqual({
      tokenId: created.id,
      userId: user.id,
      scopes: ["read", "print"],
    });
  });

  it("rejects malformed, unknown and altered tokens", async () => {
    const user = await makeUser(t.db);
    const created = await createApiToken(t.db, user.id, {
      name: "x",
      scopes: ["read"],
    });
    const altered = `${created.token.slice(0, -1)}${created.token.endsWith("A") ? "B" : "A"}`;
    for (const presented of [
      "",
      null,
      undefined,
      "nonsense",
      "bdx_deadbeef_short",
      altered,
      hashToken(created.token),
    ]) {
      expect(await verifyPresentedApiToken(t.db, presented)).toBeNull();
    }
  });

  it("rejects a revoked token", async () => {
    const user = await makeUser(t.db);
    const created = await createApiToken(t.db, user.id, {
      name: "x",
      scopes: ["read"],
    });
    expect(await verifyPresentedApiToken(t.db, created.token)).not.toBeNull();
    await revokeApiToken(t.db, user.id, created.id);
    expect(await verifyPresentedApiToken(t.db, created.token)).toBeNull();
  });

  it("rejects an expired token, at the expiry instant too", async () => {
    const user = await makeUser(t.db);
    const created = await createApiToken(
      t.db,
      user.id,
      { name: "x", scopes: ["read"], expiresAt: after(DAY) },
      T0,
    );
    expect(
      await verifyPresentedApiToken(t.db, created.token, after(DAY - 1)),
    ).not.toBeNull();
    expect(
      await verifyPresentedApiToken(t.db, created.token, after(DAY)),
    ).toBeNull();
    expect(
      await verifyPresentedApiToken(t.db, created.token, after(2 * DAY)),
    ).toBeNull();
  });

  it("updates last_used_at at most once a minute", async () => {
    const user = await makeUser(t.db);
    const created = await createApiToken(
      t.db,
      user.id,
      { name: "x", scopes: ["read"] },
      T0,
    );
    expect((await rowFor(created.id))?.lastUsedAt).toBeNull();

    await verifyPresentedApiToken(t.db, created.token, after(1000));
    expect((await rowFor(created.id))?.lastUsedAt).toEqual(after(1000));

    await verifyPresentedApiToken(
      t.db,
      created.token,
      after(1000 + MINUTE - 1),
    );
    expect((await rowFor(created.id))?.lastUsedAt).toEqual(after(1000));

    await verifyPresentedApiToken(t.db, created.token, after(1000 + MINUTE));
    expect((await rowFor(created.id))?.lastUsedAt).toEqual(
      after(1000 + MINUTE),
    );
  });

  it("does not record use for a rejected token", async () => {
    const user = await makeUser(t.db);
    const created = await createApiToken(t.db, user.id, {
      name: "x",
      scopes: ["read"],
    });
    await revokeApiToken(t.db, user.id, created.id);
    await verifyPresentedApiToken(t.db, created.token);
    expect((await rowFor(created.id))?.lastUsedAt).toBeNull();
  });
});

describe("revokeApiToken", () => {
  it("keeps the first revocation time when revoked twice", async () => {
    const user = await makeUser(t.db);
    const created = await createApiToken(t.db, user.id, {
      name: "x",
      scopes: ["read"],
    });
    await revokeApiToken(t.db, user.id, created.id, T0);
    await revokeApiToken(t.db, user.id, created.id, after(5000));
    expect((await rowFor(created.id))?.revokedAt).toEqual(T0);
    const [listed] = await listApiTokens(t.db, user.id);
    expect(listed?.revokedAt).toEqual(T0);
  });

  it("refuses another user's token and unknown ids", async () => {
    const user = await makeUser(t.db);
    const other = await makeUser(t.db);
    const created = await createApiToken(t.db, user.id, {
      name: "x",
      scopes: ["read"],
    });
    await expect(
      revokeApiToken(t.db, other.id, created.id),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      revokeApiToken(t.db, user.id, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await verifyPresentedApiToken(t.db, created.token)).not.toBeNull();
  });
});
