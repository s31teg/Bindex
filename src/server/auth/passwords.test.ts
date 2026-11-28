import { describe, expect, it } from "vitest";
import {
  hashPassword,
  MAX_PASSWORD_BYTES,
  needsRehash,
  preferredAlgorithm,
  verifyAgainstDummy,
  verifyPassword,
} from "./passwords";

describe("passwords", () => {
  it("hashes and verifies", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(await verifyPassword("correct horse battery staple", hash)).toBe(
      true,
    );
    expect(await verifyPassword("correct horse battery stapl", hash)).toBe(
      false,
    );
    expect(await verifyPassword("", hash)).toBe(false);
  });

  it("salts every hash", async () => {
    const a = await hashPassword("same");
    const b = await hashPassword("same");
    expect(a).not.toBe(b);
    expect(await verifyPassword("same", a)).toBe(true);
    expect(await verifyPassword("same", b)).toBe(true);
  });

  it("stores the algorithm and parameters in the hash string", async () => {
    // Characters that never occur in base64 output, so a chance match inside
    // the random salt or hash cannot fail this test.
    const password = "not in base64 !";
    const hash = await hashPassword(password);
    if (preferredAlgorithm() === "argon2id") {
      expect(hash).toMatch(
        /^\$argon2id\$v=19\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/,
      );
    } else {
      expect(hash).toMatch(
        /^\$scrypt\$n=\d+,r=\d+,p=\d+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/,
      );
    }
    expect(hash).not.toContain(password);
    expect(hash).not.toContain("not in");
    expect(await verifyPassword(password, hash)).toBe(true);
  });

  it("handles unicode passwords", async () => {
    const hash = await hashPassword("pässwörd-密码-🔧");
    expect(await verifyPassword("pässwörd-密码-🔧", hash)).toBe(true);
    expect(await verifyPassword("passwörd-密码-🔧", hash)).toBe(false);
  });

  it("treats malformed hashes as a non-match", async () => {
    for (const bad of [
      "",
      "plain",
      "$argon2id$",
      "$md5$x$y",
      "$scrypt$n=1,r=1,p=1$$",
      "$argon2id$v=19$m=x,t=2,p=1$AAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAA",
    ]) {
      expect(await verifyPassword("pw", bad)).toBe(false);
    }
  });

  it("rejects an over-long password instead of hashing it", async () => {
    const long = "x".repeat(MAX_PASSWORD_BYTES + 1);
    await expect(hashPassword(long)).rejects.toThrow(RangeError);
    const hash = await hashPassword("pw");
    expect(await verifyPassword(long, hash)).toBe(false);
  });

  it("does not emit a Node.js warning", async () => {
    const warnings: unknown[] = [];
    const listener = (warning: unknown) => warnings.push(warning);
    process.on("warning", listener);
    try {
      await hashPassword("pw");
      await new Promise((done) => setTimeout(done, 20));
    } finally {
      process.off("warning", listener);
    }
    expect(warnings).toEqual([]);
  });

  it("verifies an scrypt hash made with explicit parameters", async () => {
    const { randomBytes, scryptSync } = await import("node:crypto");
    const salt = randomBytes(16);
    const key = scryptSync("pw", salt, 32, { N: 16384, r: 8, p: 1 });
    const stored = `$scrypt$n=16384,r=8,p=1$${salt.toString("base64").replace(/=+$/, "")}$${key.toString("base64").replace(/=+$/, "")}`;
    expect(await verifyPassword("pw", stored)).toBe(true);
    expect(await verifyPassword("pw2", stored)).toBe(false);
  });

  describe("needsRehash", () => {
    it("is false for a fresh hash", async () => {
      expect(needsRehash(await hashPassword("pw"))).toBe(false);
    });

    it("is true for unreadable hashes", () => {
      expect(needsRehash("")).toBe(true);
      expect(needsRehash("plain")).toBe(true);
    });

    it("is true for weaker parameters or another algorithm", async () => {
      const fresh = await hashPassword("pw");
      const weakened = fresh
        .replace(/m=\d+/, "m=1024")
        .replace(/n=\d+/, "n=1024");
      expect(needsRehash(weakened)).toBe(true);
      const { randomBytes, scryptSync } = await import("node:crypto");
      const salt = randomBytes(16);
      const key = scryptSync("pw", salt, 32, { N: 16384, r: 8, p: 1 });
      const scryptHash = `$scrypt$n=16384,r=8,p=1$${salt.toString("base64")}$${key.toString("base64")}`;
      expect(needsRehash(scryptHash)).toBe(true);
    });
  });

  it("verifyAgainstDummy is always false", async () => {
    expect(await verifyAgainstDummy("anything")).toBe(false);
    expect(await verifyAgainstDummy("")).toBe(false);
  });

  it("verifyAgainstDummy takes at least half the time of a real check", async () => {
    const hash = await hashPassword("a real password");
    const timed = async (run: () => Promise<unknown>) => {
      const start = performance.now();
      await run();
      return performance.now() - start;
    };
    // Warm-up: the dummy hash is created on first use and is not what a login
    // attempt for an unknown user pays for.
    await verifyAgainstDummy("warm-up");
    await verifyPassword("a real password", hash);

    const median = (values: number[]) =>
      [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
    const real: number[] = [];
    const dummy: number[] = [];
    for (let i = 0; i < 5; i++) {
      real.push(await timed(() => verifyPassword("wrong password", hash)));
      dummy.push(await timed(() => verifyAgainstDummy("wrong password")));
    }
    expect(median(dummy)).toBeGreaterThanOrEqual(median(real) / 2);
  });
});
