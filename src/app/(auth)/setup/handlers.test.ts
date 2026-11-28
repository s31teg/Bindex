import { beforeEach, describe, expect, it } from "vitest";
import { FailureCounter, RateLimitedError } from "@/server/auth/rate-limit";
import { validateSession } from "@/server/auth/sessions";
import { ensureSetupCode, isSetupRequired } from "@/server/auth/setup";
import { ConflictError, ValidationError } from "@/server/errors";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { makeUser } from "../../../../test/helpers/factories";
import { performSetup, setupSchema } from "./handlers";

const t = setupTestDb();
beforeEach(() => resetData(t.db));

const request = { ip: "192.0.2.10", userAgent: "test-agent" };
const PASSWORD = "a long enough password";

async function issue(): Promise<string> {
  const issued = await ensureSetupCode(t.db, { write: () => {} });
  if (!issued) throw new Error("no code");
  return issued.code;
}

const form = (code: string, overrides = {}) =>
  setupSchema.parse({
    code,
    username: "Owner",
    password: PASSWORD,
    confirmPassword: PASSWORD,
    ...overrides,
  });

describe("setupSchema", () => {
  it("puts the mismatch beside the confirmation field", () => {
    const result = setupSchema.safeParse({
      code: "ABCD1234",
      username: "owner",
      password: PASSWORD,
      confirmPassword: "something else entirely",
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.path).toEqual(["confirmPassword"]);
  });

  it("rejects a short password beside the password field", () => {
    const result = setupSchema.safeParse({
      code: "ABCD1234",
      username: "owner",
      password: "short",
      confirmPassword: "short",
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues.some((i) => i.path[0] === "password")).toBe(
      true,
    );
  });
});

describe("performSetup", () => {
  it("creates the owner and returns a live session token", async () => {
    const code = await issue();
    const result = await performSetup(t.db, form(code), request);
    expect(result.username).toBe("owner");
    expect(await isSetupRequired(t.db)).toBe(false);
    expect(await validateSession(t.db, result.token)).not.toBeNull();
  });

  it("refuses a wrong code with an error on the code field", async () => {
    await issue();
    const error = await performSetup(t.db, form("ZZZZ-ZZZZ"), request).catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.details.issues[0].path).toBe("code");
    expect(await isSetupRequired(t.db)).toBe(true);
  });

  it("says how long to wait when codes are guessed too often", async () => {
    await issue();
    const failures = new FailureCounter(2, 60_000, () => new Date());
    for (let i = 0; i < 2; i++) {
      await performSetup(t.db, form("ZZZZ-ZZZZ"), request, { failures }).catch(
        () => {},
      );
    }
    const error = await performSetup(t.db, form("ZZZZ-ZZZZ"), request, {
      failures,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(RateLimitedError);
  });

  it("answers with a conflict once an account exists", async () => {
    await makeUser(t.db);
    const error = await performSetup(t.db, form("ABCD-1234"), request).catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(ConflictError);
  });
});
