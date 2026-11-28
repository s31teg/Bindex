import { describe, expect, it } from "vitest";
import {
  generateApiToken,
  generateSessionToken,
  hashesEqual,
  hashToken,
  hasScope,
  isApiScope,
  looksLikeApiToken,
  parseApiToken,
  verifyApiToken,
  verifySessionToken,
} from "./tokens";

describe("session tokens", () => {
  it("are random and stored only as a SHA-256 hex digest", () => {
    const a = generateSessionToken();
    const b = generateSessionToken();
    expect(a.token).not.toBe(b.token);
    expect(a.token.length).toBeGreaterThanOrEqual(43);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.hash).toBe(hashToken(a.token));
    expect(a.hash).not.toContain(a.token);
  });

  it("verify against their own hash only", () => {
    const a = generateSessionToken();
    const b = generateSessionToken();
    expect(verifySessionToken(a.token, a.hash)).toBe(true);
    expect(verifySessionToken(a.token, b.hash)).toBe(false);
  });
});

describe("api tokens", () => {
  it("have the form bdx_<8-char prefix>_<secret>", () => {
    const { token, prefix, hash } = generateApiToken();
    expect(token).toMatch(/^bdx_[0-9a-f]{8}_[A-Za-z0-9_-]{43}$/);
    expect(prefix).toHaveLength(8);
    expect(token.startsWith(`bdx_${prefix}_`)).toBe(true);
    expect(hash).toBe(hashToken(token));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("parse into prefix and secret", () => {
    const { token, prefix } = generateApiToken();
    const parsed = parseApiToken(token);
    expect(parsed?.prefix).toBe(prefix);
    expect(`bdx_${parsed?.prefix}_${parsed?.secret}`).toBe(token);
    expect(parseApiToken("bdx_short_x")).toBeNull();
    expect(parseApiToken("")).toBeNull();
    expect(parseApiToken(`${token}x`)).toBeNull();
    expect(parseApiToken(`x${token}`)).toBeNull();
    expect(looksLikeApiToken(token)).toBe(true);
    expect(looksLikeApiToken(generateSessionToken().token)).toBe(false);
  });

  it("verify against their own hash only", () => {
    const a = generateApiToken();
    const b = generateApiToken();
    expect(verifyApiToken(a.token, a.hash)).toBe(true);
    expect(verifyApiToken(a.token, b.hash)).toBe(false);
    expect(verifyApiToken("not a token", hashToken("not a token"))).toBe(false);
  });

  it("are unique", () => {
    const seen = new Set(
      Array.from({ length: 200 }, () => generateApiToken().token),
    );
    expect(seen.size).toBe(200);
  });
});

describe("hashesEqual", () => {
  it("compares digests", () => {
    expect(hashesEqual("abc", "abc")).toBe(true);
    expect(hashesEqual("abc", "abd")).toBe(false);
    expect(hashesEqual("abc", "abcd")).toBe(false);
  });
});

describe("scopes", () => {
  it("recognise the four scopes", () => {
    for (const scope of ["read", "write", "print", "admin"])
      expect(isApiScope(scope)).toBe(true);
    expect(isApiScope("root")).toBe(false);
  });

  it("admin implies everything, others only themselves", () => {
    expect(hasScope(["admin"], "print")).toBe(true);
    expect(hasScope(["read", "write"], "write")).toBe(true);
    expect(hasScope(["read"], "write")).toBe(false);
    expect(hasScope([], "read")).toBe(false);
  });
});
