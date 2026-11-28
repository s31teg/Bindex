import { describe, expect, it } from "vitest";
import { EnvError, getEnv, parseEnv, resetEnvCache } from "./env";

const DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex";

describe("parseEnv", () => {
  it("applies defaults and leaves optional values unset", () => {
    const env = parseEnv({ DATABASE_URL });
    expect(env.DATABASE_URL).toBe(DATABASE_URL);
    expect(env.MEDIA_DIR).toBe("/data/media");
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.PUBLIC_BASE_URL).toBeUndefined();
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.BINDEX_VISION_MODEL).toBeUndefined();
  });

  it("treats empty strings as unset", () => {
    const env = parseEnv({
      DATABASE_URL,
      PUBLIC_BASE_URL: "",
      ANTHROPIC_API_KEY: "  ",
      MEDIA_DIR: "",
      LOG_LEVEL: "",
    });
    expect(env.PUBLIC_BASE_URL).toBeUndefined();
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.MEDIA_DIR).toBe("/data/media");
    expect(env.LOG_LEVEL).toBe("info");
  });

  it("accepts only an http(s) origin for PUBLIC_BASE_URL, the same rule as the setting", () => {
    for (const bad of [
      "https://bindex.example.com/app",
      "ftp://bindex.example.com",
      "https://bindex.example.com/?a=1",
      "https://user:pw@bindex.example.com",
      "javascript:alert(1)",
    ]) {
      expect(
        () => parseEnv({ DATABASE_URL, PUBLIC_BASE_URL: bad }),
        bad,
      ).toThrow(/PUBLIC_BASE_URL/);
    }
    expect(
      parseEnv({ DATABASE_URL, PUBLIC_BASE_URL: "HTTPS://Bindex.Example.com/" })
        .PUBLIC_BASE_URL,
    ).toBe("https://bindex.example.com");
  });

  it("accepts explicit values", () => {
    const env = parseEnv({
      DATABASE_URL,
      PUBLIC_BASE_URL: "https://bindex.example.com",
      MEDIA_DIR: "./.data/media",
      LOG_LEVEL: "debug",
    });
    expect(env.PUBLIC_BASE_URL).toBe("https://bindex.example.com");
    expect(env.MEDIA_DIR).toBe("./.data/media");
    expect(env.LOG_LEVEL).toBe("debug");
  });

  it("rejects a missing DATABASE_URL with a readable message", () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  it("rejects a malformed PUBLIC_BASE_URL and an unknown log level", () => {
    expect(() =>
      parseEnv({ DATABASE_URL, PUBLIC_BASE_URL: "not a url" }),
    ).toThrow(/PUBLIC_BASE_URL/);
    expect(() => parseEnv({ DATABASE_URL, LOG_LEVEL: "loud" })).toThrow(
      /LOG_LEVEL/,
    );
  });
});

describe("TRUSTED_PROXY_HOPS", () => {
  const MESSAGE = "TRUSTED_PROXY_HOPS must be a whole number from 0 to 10";

  it("is unset by default, which the client-address code reads as 0", () => {
    expect(parseEnv({ DATABASE_URL }).TRUSTED_PROXY_HOPS).toBeUndefined();
    expect(
      parseEnv({ DATABASE_URL, TRUSTED_PROXY_HOPS: "" }).TRUSTED_PROXY_HOPS,
    ).toBeUndefined();
  });

  it("takes a whole number from 0 to 10", () => {
    for (const [text, value] of [
      ["0", 0],
      ["1", 1],
      ["10", 10],
      [" 2 ", 2],
    ] as const) {
      expect(
        parseEnv({ DATABASE_URL, TRUSTED_PROXY_HOPS: text }).TRUSTED_PROXY_HOPS,
        text,
      ).toBe(value);
    }
  });

  it("says in its own words what is wrong, not 'expected number, received NaN'", () => {
    for (const bad of ["abc", "-1", "11", "1.5", "Infinity", "two"]) {
      let error: unknown;
      try {
        parseEnv({ DATABASE_URL, TRUSTED_PROXY_HOPS: bad });
      } catch (caught) {
        error = caught;
      }
      expect(error, bad).toBeInstanceOf(EnvError);
      expect((error as EnvError).issues, bad).toEqual([
        { variable: "TRUSTED_PROXY_HOPS", reason: MESSAGE },
      ]);
      expect((error as Error).message, bad).toContain(MESSAGE);
      expect((error as Error).message, bad).not.toMatch(/NaN|received/);
    }
  });
});

describe("EnvError", () => {
  it("lists every invalid variable once, by name and reason, in the message and as data", () => {
    let error: unknown;
    try {
      parseEnv({
        DATABASE_URL,
        PUBLIC_BASE_URL: "not-a-url",
        TRUSTED_PROXY_HOPS: "abc",
        LOG_LEVEL: "loud",
      });
    } catch (caught) {
      error = caught;
    }
    const issues = (error as EnvError).issues;
    expect(issues.map((issue) => issue.variable).sort()).toEqual([
      "LOG_LEVEL",
      "PUBLIC_BASE_URL",
      "TRUSTED_PROXY_HOPS",
    ]);
    expect((error as Error).message).toMatch(
      /^Invalid environment configuration:\n/,
    );
    for (const issue of issues) {
      expect((error as Error).message).toContain(
        `${issue.variable}: ${issue.reason}`,
      );
    }
  });

  it("never carries a value in its reasons", () => {
    let error: unknown;
    try {
      parseEnv({
        DATABASE_URL: "mysql://root:hunter2-secret@db.example.com/x",
        PUBLIC_BASE_URL: "https://user:hunter3-secret@bindex.example.com/x",
        LOG_LEVEL: "hunter4-secret",
        TRUSTED_PROXY_HOPS: "hunter5-secret",
      });
    } catch (caught) {
      error = caught;
    }
    expect(JSON.stringify((error as EnvError).issues)).not.toContain("hunter");
    expect((error as Error).message).not.toContain("hunter");
  });
});

describe("getEnv", () => {
  it("does not throw at import time and reads process.env lazily", () => {
    const previous = process.env.DATABASE_URL;
    try {
      delete process.env.DATABASE_URL;
      resetEnvCache();
      expect(() => getEnv()).toThrow(/DATABASE_URL/);
      process.env.DATABASE_URL = DATABASE_URL;
      resetEnvCache();
      expect(getEnv().DATABASE_URL).toBe(DATABASE_URL);
    } finally {
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
      resetEnvCache();
    }
  });
});
