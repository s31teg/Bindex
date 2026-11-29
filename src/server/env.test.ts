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

describe("BINDEX_SIGN_IN", () => {
  it("accepts always, TRUE, yes, on, 1 and blank", () => {
    for (const value of ["always", "TRUE", " Yes ", "on", "1", "", "  "]) {
      expect(
        () => parseEnv({ DATABASE_URL, BINDEX_SIGN_IN: value }),
        value,
      ).not.toThrow();
    }
    expect(parseEnv({ DATABASE_URL }).BINDEX_SIGN_IN).toBeUndefined();
    expect(
      parseEnv({ DATABASE_URL, BINDEX_SIGN_IN: "ALWAYS" }).BINDEX_SIGN_IN,
    ).toBe("ALWAYS");
  });

  it("refuses never, false and any other value, with the message", () => {
    for (const value of ["never", "false", "0", "off", "no", "x"]) {
      expect(
        () => parseEnv({ DATABASE_URL, BINDEX_SIGN_IN: value }),
        value,
      ).toThrow(
        /BINDEX_SIGN_IN can only be "always" \(or true, yes, on, 1\), or left unset\. No value turns sign-in off: that is done in Settings > Account, with the password\./,
      );
    }
  });

  it("names the variable and never the value in the error", () => {
    try {
      parseEnv({ DATABASE_URL, BINDEX_SIGN_IN: "hunter2-secret-value" });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(EnvError);
      expect((error as EnvError).issues[0]?.variable).toBe("BINDEX_SIGN_IN");
      expect((error as Error).message).not.toContain("hunter2-secret-value");
    }
  });
});

describe("BINDEX_ACCESS_TEAM_DOMAIN and BINDEX_ACCESS_AUD", () => {
  const TEAM = "example-team.cloudflareaccess.com";
  const AUD = "a".repeat(64);

  it("accept a valid pair and both blank", () => {
    const env = parseEnv({
      DATABASE_URL,
      BINDEX_ACCESS_TEAM_DOMAIN: `https://${TEAM}/`,
      BINDEX_ACCESS_AUD: AUD.toUpperCase(),
    });
    expect(env.BINDEX_ACCESS_TEAM_DOMAIN).toBe(`https://${TEAM}/`);
    expect(() =>
      parseEnv({
        DATABASE_URL,
        BINDEX_ACCESS_TEAM_DOMAIN: "",
        BINDEX_ACCESS_AUD: " ",
      }),
    ).not.toThrow();
    expect(parseEnv({ DATABASE_URL }).BINDEX_ACCESS_AUD).toBeUndefined();
  });

  it("refuse one alone, a bad domain and a bad tag, with the message", () => {
    const message = /Set both or neither\./;
    expect(() =>
      parseEnv({ DATABASE_URL, BINDEX_ACCESS_TEAM_DOMAIN: TEAM }),
    ).toThrow(/BINDEX_ACCESS_AUD/);
    expect(() => parseEnv({ DATABASE_URL, BINDEX_ACCESS_AUD: AUD })).toThrow(
      /BINDEX_ACCESS_TEAM_DOMAIN/,
    );
    expect(() =>
      parseEnv({ DATABASE_URL, BINDEX_ACCESS_TEAM_DOMAIN: TEAM }),
    ).toThrow(message);
    expect(() =>
      parseEnv({
        DATABASE_URL,
        BINDEX_ACCESS_TEAM_DOMAIN: "example.com",
        BINDEX_ACCESS_AUD: AUD,
      }),
    ).toThrow(
      /BINDEX_ACCESS_TEAM_DOMAIN must be your Cloudflare Access team domain/,
    );
    expect(() =>
      parseEnv({
        DATABASE_URL,
        BINDEX_ACCESS_TEAM_DOMAIN: TEAM,
        BINDEX_ACCESS_AUD: "not-a-tag",
      }),
    ).toThrow(/Audience \(AUD\) tag/);
  });
});
