import { beforeEach, describe, expect, it } from "vitest";
import { createSession, validateSession } from "@/server/auth/sessions";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { makeUser } from "../../../../test/helpers/factories";
import { performSignOut } from "./handlers";

const t = setupTestDb();
beforeEach(() => resetData(t.db));

describe("performSignOut", () => {
  it("revokes this session and leaves the user's other sessions", async () => {
    const user = await makeUser(t.db);
    const here = await createSession(t.db, user.id);
    const elsewhere = await createSession(t.db, user.id);
    await performSignOut(t.db, here.token);
    expect(await validateSession(t.db, here.token)).toBeNull();
    expect(await validateSession(t.db, elsewhere.token)).not.toBeNull();
  });

  it("is fine without a cookie or with a dead one", async () => {
    await performSignOut(t.db, undefined);
    await performSignOut(t.db, "A".repeat(43));
  });
});
