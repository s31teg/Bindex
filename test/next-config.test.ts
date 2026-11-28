import { describe, expect, it } from "vitest";
import nextConfig, {
  CONTENT_SECURITY_POLICY,
  securityHeaders,
} from "../next.config";

const value = (headers: { key: string; value: string }[], key: string) =>
  headers.find((h) => h.key === key)?.value;

describe("security headers", () => {
  it("send the exact Content-Security-Policy in production", () => {
    expect(
      value(securityHeaders("production"), "Content-Security-Policy"),
    ).toBe(
      "default-src 'self'; " +
        "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; " +
        "style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data:; " +
        "font-src 'self'; " +
        "connect-src 'self'; " +
        "media-src 'self'; " +
        "worker-src 'self'; " +
        "manifest-src 'self'; " +
        "object-src 'none'; " +
        "base-uri 'none'; " +
        "form-action 'self'; " +
        "frame-ancestors 'none'",
    );
  });

  it("are not weakened by the things the policy must never contain", () => {
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/(?<!wasm-)unsafe-eval/);
    expect(CONTENT_SECURITY_POLICY).not.toContain("upgrade-insecure-requests");
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/https?:|\*/);
  });

  it("leave the policy out of development, which needs eval and a websocket", () => {
    expect(
      value(securityHeaders("development"), "Content-Security-Policy"),
    ).toBeUndefined();
    expect(
      value(securityHeaders("test"), "Content-Security-Policy"),
    ).toBeUndefined();
  });

  it("keep the other headers in every mode", () => {
    for (const env of ["production", "development"]) {
      const headers = securityHeaders(env);
      expect(value(headers, "X-Content-Type-Options")).toBe("nosniff");
      expect(value(headers, "Referrer-Policy")).toBe("same-origin");
      expect(value(headers, "X-Frame-Options")).toBe("DENY");
      expect(value(headers, "Permissions-Policy")).toBe("camera=(self)");
    }
  });

  it("are what next.config sends for every path", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    expect(rules).toHaveLength(1);
    expect(rules[0]?.source).toBe("/:path*");
  });
});

describe("the build id", () => {
  it("is one id, in the environment and in the config's env, for both bundles", () => {
    const id = nextConfig.env?.BINDEX_BUILD_ID;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(process.env.BINDEX_BUILD_ID).toBe(id);
  });
});
