import { afterEach, describe, expect, it, vi } from "vitest";
import { closeDb } from "@/server/db/client";
import { resetEnvCache } from "@/server/env";
import { checkDatabase, checkHealth } from "./health";

const saved = { ...process.env };

afterEach(async () => {
  vi.restoreAllMocks();
  await closeDb();
  process.env = { ...saved };
  resetEnvCache();
});

function spyOnError() {
  return vi.spyOn(console, "error").mockImplementation(() => {});
}

describe("checkDatabase", () => {
  it("is true and silent when the query succeeds", async () => {
    const log = spyOnError();
    expect(await checkDatabase(async () => ({ rows: [] }))).toBe(true);
    expect(log).not.toHaveBeenCalled();
  });

  it("is false and logs exactly once when the query fails", async () => {
    const log = spyOnError();
    const error = Object.assign(new Error("connection refused"), {
      code: "ECONNREFUSED",
    });
    expect(
      await checkDatabase(async () => {
        throw error;
      }),
    ).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]?.[0])).toContain("connection refused");
    expect(String(log.mock.calls[0]?.[0])).toContain("ECONNREFUSED");
  });

  it("never logs credentials from a connection string in the message", async () => {
    const log = spyOnError();
    await checkDatabase(async () => {
      throw new Error(
        "could not connect to postgres://bindex:s3cret-pw@db.example.com:5432/bindex",
      );
    });
    const text = String(log.mock.calls[0]?.[0]);
    expect(text).not.toContain("s3cret-pw");
    expect(text).not.toContain("bindex:");
    expect(text).toContain("db.example.com");
  });

  it("copes with a thrown value that is not an Error", async () => {
    const log = spyOnError();
    expect(
      await checkDatabase(async () => {
        throw "plain string";
      }),
    ).toBe(false);
    expect(String(log.mock.calls[0]?.[0])).toContain("plain string");
  });

  it("with the real pool: logs when the database is unreachable", async () => {
    const log = spyOnError();
    // Nothing listens on port 1.
    process.env.DATABASE_URL = "postgres://bindex:hidden@127.0.0.1:1/bindex";
    resetEnvCache();
    expect(await checkDatabase()).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]?.[0])).not.toContain("hidden");
  });
});

const VALID = "postgres://bindex:hidden@127.0.0.1:1/bindex";

describe("checkHealth", () => {
  it("is ok with the database up, and silent", async () => {
    const log = spyOnError();
    process.env.DATABASE_URL = VALID;
    resetEnvCache();
    expect(await checkHealth(async () => ({ rows: [] }))).toEqual({
      status: "ok",
      db: "up",
    });
    expect(log).not.toHaveBeenCalled();
  });

  it("is degraded with the database down, logged as a database failure", async () => {
    const log = spyOnError();
    process.env.DATABASE_URL = VALID;
    resetEnvCache();
    expect(
      await checkHealth(async () => {
        throw new Error("connection refused");
      }),
    ).toEqual({ status: "degraded", db: "down" });
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]?.[0])).toContain(
      "[health] database check failed",
    );
  });

  it("with the real pool: an unreachable database is degraded, not misconfigured", async () => {
    const log = spyOnError();
    process.env.DATABASE_URL = VALID;
    resetEnvCache();
    expect(await checkHealth()).toEqual({ status: "degraded", db: "down" });
    expect(log).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["PUBLIC_BASE_URL", "not-a-url"],
    ["TRUSTED_PROXY_HOPS", "abc"],
    ["LOG_LEVEL", "loud"],
  ])("is misconfigured, db unknown, when %s is invalid; the database is not tried", async (name, value) => {
    const log = spyOnError();
    process.env.DATABASE_URL = VALID;
    process.env[name] = value;
    resetEnvCache();
    const run = vi.fn(async () => ({ rows: [] }));
    expect(await checkHealth(run)).toEqual({
      status: "misconfigured",
      db: "unknown",
    });
    expect(run).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    const text = String(log.mock.calls[0]?.[0]);
    expect(text).toContain("[health] configuration invalid");
    expect(text).toContain(name);
    expect(text).not.toContain("database check failed");
    expect(text).not.toContain(value);
  });

  it("names the reason for TRUSTED_PROXY_HOPS", async () => {
    const log = spyOnError();
    process.env.DATABASE_URL = VALID;
    process.env.TRUSTED_PROXY_HOPS = "abc";
    resetEnvCache();
    await checkHealth();
    expect(String(log.mock.calls[0]?.[0])).toContain(
      "TRUSTED_PROXY_HOPS must be a whole number from 0 to 10",
    );
  });

  it("is misconfigured when DATABASE_URL is unset", async () => {
    const log = spyOnError();
    delete process.env.DATABASE_URL;
    resetEnvCache();
    expect(await checkHealth()).toEqual({
      status: "misconfigured",
      db: "unknown",
    });
    expect(String(log.mock.calls[0]?.[0])).toContain("DATABASE_URL");
  });

  it("lists every invalid variable and never a value, a password included", async () => {
    const log = spyOnError();
    process.env.DATABASE_URL = "mysql://root:s3cret-pw@db.example.com/x";
    process.env.PUBLIC_BASE_URL = "https://user:pw-in-url@bindex.example.com/x";
    process.env.TRUSTED_PROXY_HOPS = "lots-of-them";
    process.env.LOG_LEVEL = "louder-still";
    resetEnvCache();
    await checkHealth();
    expect(log).toHaveBeenCalledTimes(1);
    const text = String(log.mock.calls[0]?.[0]);
    for (const name of [
      "DATABASE_URL",
      "PUBLIC_BASE_URL",
      "TRUSTED_PROXY_HOPS",
      "LOG_LEVEL",
    ]) {
      expect(text).toContain(name);
    }
    for (const value of [
      "s3cret-pw",
      "pw-in-url",
      "lots-of-them",
      "louder-still",
    ]) {
      expect(text).not.toContain(value);
    }
  });
});
