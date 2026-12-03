import { describe, expect, it } from "vitest";
import {
  isPlausibleSessionToken,
  isPublicPath,
  loginLocation,
  safeNextPath,
} from "./auth-paths";

describe("isPublicPath", () => {
  it("lets the sign-in, setup, health and MCP paths through", () => {
    for (const path of [
      "/login",
      "/login/",
      "/setup",
      "/api/health",
      "/mcp",
      "/mcp/",
    ]) {
      expect(isPublicPath(path), path).toBe(true);
    }
  });

  it("lets REST through, since it answers 401 JSON itself", () => {
    for (const path of [
      "/api/v1/items",
      "/api/v1/items/abc",
      "/api/v1/photos",
      "/api/v1/photos/123",
      "/api/v1/",
    ]) {
      expect(isPublicPath(path), path).toBe(true);
    }
  });

  it("lets the discovery paths under /.well-known/ through, so the app answers 404 itself", () => {
    for (const path of [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/mcp",
      "/.well-known/oauth-authorization-server",
      "/.well-known/",
      "/.well-known",
    ]) {
      expect(isPublicPath(path), path).toBe(true);
    }
  });

  it("lets the scanner's decoder under /wasm/ through, and nothing near it", () => {
    for (const path of ["/wasm/zxing_reader.wasm", "/wasm/LICENSE", "/wasm/"]) {
      expect(isPublicPath(path), path).toBe(true);
    }
    for (const path of [
      "/wasm",
      "/wasmx/zxing_reader.wasm",
      "/wasmx",
      "/Wasm/zxing_reader.wasm",
      "/foo/wasm/zxing_reader.wasm",
      "/zxing_reader.wasm",
      "/media/wasm/zxing_reader.wasm",
    ]) {
      expect(isPublicPath(path), path).toBe(false);
    }
  });

  it("lets static assets, icons, manifest and favicon through", () => {
    for (const path of [
      "/_next/static/chunks/app.js",
      "/_next/image",
      "/favicon.ico",
      "/icon.png",
      "/icon.svg",
      "/icon1.png",
      "/apple-icon.png",
      "/apple-touch-icon.png",
      "/apple-touch-icon-precomposed.png",
      "/manifest.webmanifest",
      "/manifest.json",
      "/robots.txt",
      "/icons/icon-192.png",
    ]) {
      expect(isPublicPath(path), path).toBe(true);
    }
  });

  it("gates everything else", () => {
    for (const path of [
      "/",
      "/inventory",
      "/inventory/abc",
      "/places",
      "/scan",
      "/settings",
      "/settings/tokens",
      // Label links, in either case: a code grants nothing without a session.
      "/I/ABC123",
      "/i/abc123",
      "/I/ABC123/",
      // A file extension alone does not make a path public.
      "/media/photos/abc.jpg",
      "/media/icon.png",
      // Near misses.
      "/loginx",
      "/login/extra",
      "/setupx",
      "/api",
      "/api/healthz",
      "/api/other",
      "/api/v10/items",
      "/mcpx",
      "/foo/_next/static/x.js",
      "/foo/favicon.ico",
      // Near misses of the discovery prefix.
      "/.well-knownx",
      "/well-known/x",
      "/foo/.well-known/x",
      "/Login",
      "/SETUP",
    ]) {
      expect(isPublicPath(path), path).toBe(false);
    }
  });
});

describe("safeNextPath", () => {
  it("keeps same-site relative paths, with their query", () => {
    expect(safeNextPath("/")).toBe("/");
    expect(safeNextPath("/inventory")).toBe("/inventory");
    expect(safeNextPath("/inventory?q=m3&page=2")).toBe(
      "/inventory?q=m3&page=2",
    );
    expect(safeNextPath("/I/ABC123")).toBe("/I/ABC123");
    expect(safeNextPath("/places/4BQRA3?x=https://example.com")).toBe(
      "/places/4BQRA3?x=https://example.com",
    );
  });

  it("refuses anything that could leave the site", () => {
    for (const value of [
      "//evil.example.org",
      "//evil.example.org/path",
      "///evil.example.org",
      "https://evil.example.org",
      "http://evil.example.org/x",
      "javascript:alert(1)",
      "data:text/html,hi",
      "/\\evil.example.org",
      "\\\\evil.example.org",
      "/\\/evil.example.org",
      "evil.example.org",
      "inventory",
      "",
      "/ok\nLocation: https://evil.example.org",
      "/ok\r\n",
      "/\tfoo",
      "/x\u0000",
    ]) {
      expect(safeNextPath(value), JSON.stringify(value)).toBe("/");
    }
  });

  it("refuses non-strings and absurd lengths", () => {
    expect(safeNextPath(null)).toBe("/");
    expect(safeNextPath(undefined)).toBe("/");
    expect(safeNextPath(`/${"a".repeat(3000)}`)).toBe("/");
  });

  it("does not send people back to the sign-in or setup pages", () => {
    expect(safeNextPath("/login")).toBe("/");
    expect(safeNextPath("/login?next=/x")).toBe("/");
    expect(safeNextPath("/setup")).toBe("/");
  });

  it("normalises dot segments rather than trusting them", () => {
    expect(safeNextPath("/a/../inventory")).toBe("/inventory");
    expect(safeNextPath("/a/../../inventory")).toBe("/inventory");
    expect(safeNextPath("/a/..//evil.example.org")).toBe("/");
  });

  it("follows only a page of the app: an API route, the MCP endpoint, a file or a guess signs in to the start page", () => {
    for (const value of [
      "/api/v1/items",
      "/api/health",
      "/mcp",
      "/manifest.webmanifest",
      "/media/abc/full.jpg",
      "/a/b",
      "/inventory/nothing",
      "/dev/ui",
    ]) {
      expect(safeNextPath(value), value).toBe("/");
    }
    expect(safeNextPath("/inventory?q=m3")).toBe("/inventory?q=m3");
    expect(safeNextPath("/I/ABC123")).toBe("/I/ABC123");
    expect(safeNextPath("/i/ABC123/edit?from=%2Finventory")).toBe(
      "/i/ABC123/edit?from=%2Finventory",
    );
    expect(safeNextPath("/labels/print?item=ABC123")).toBe(
      "/labels/print?item=ABC123",
    );
  });
});

describe("loginLocation", () => {
  it("puts the encoded original path and query in next", () => {
    expect(loginLocation("/inventory", "")).toBe("/login?next=%2Finventory");
    expect(loginLocation("/inventory", "?q=m3&page=2")).toBe(
      "/login?next=%2Finventory%3Fq%3Dm3%26page%3D2",
    );
    expect(loginLocation("/I/ABC123", "")).toBe("/login?next=%2FI%2FABC123");
    expect(loginLocation("/", "")).toBe("/login?next=%2F");
  });

  it("can never carry an off-site next", () => {
    for (const [path, search] of [
      ["//evil.example.org", ""],
      ["//evil.example.org/x", "?y=1"],
      ["/\\evil.example.org", ""],
    ] as const) {
      const next = decodeURIComponent(
        new URL(loginLocation(path, search), "http://x").searchParams.get(
          "next",
        ) ?? "",
      );
      expect(next).toBe("/");
    }
  });
});

describe("isPlausibleSessionToken", () => {
  it("accepts 43 base64url characters, the shape of a generated token", () => {
    expect(isPlausibleSessionToken("A".repeat(43))).toBe(true);
    expect(isPlausibleSessionToken(`${"a-_".repeat(14)}Z`)).toBe(true);
  });

  it("rejects anything else", () => {
    for (const value of [
      "",
      "garbage",
      "abc123",
      "A".repeat(42),
      "A".repeat(44),
      `${"A".repeat(42)}=`,
      `${"A".repeat(42)}+`,
      `${"A".repeat(42)} `,
    ]) {
      expect(isPlausibleSessionToken(value), value).toBe(false);
    }
  });
});

describe("isPublicPath: development tools", () => {
  it("lets /dev/* through outside production only", () => {
    const before = process.env.NODE_ENV;
    const env = process.env as Record<string, string | undefined>;
    try {
      env.NODE_ENV = "development";
      expect(isPublicPath("/dev/ui")).toBe(true);
      expect(isPublicPath("/dev")).toBe(true);
      expect(isPublicPath("/developer")).toBe(false);
      env.NODE_ENV = "production";
      expect(isPublicPath("/dev/ui")).toBe(false);
    } finally {
      env.NODE_ENV = before;
    }
  });
});

describe("isPublicPath: shipped brand files", () => {
  it("serves the logo to a signed-out visitor but nothing else by extension", () => {
    expect(isPublicPath("/brand/lockup.svg")).toBe(true);
    expect(isPublicPath("/brandy/lockup.svg")).toBe(false);
    expect(isPublicPath("/media/abc/full.jpg")).toBe(true);
    expect(isPublicPath("/media/abc/other.jpg")).toBe(false);
  });
});

describe("isPublicPath: photo bytes", () => {
  it("lets the two photo URLs through to the handler, which authenticates", () => {
    const id = "7c1d5e2a-8f3b-4a60-9d14-2b6e0f9a1c33";
    expect(isPublicPath(`/media/${id}/full.jpg`)).toBe(true);
    expect(isPublicPath(`/media/${id}/thumb.webp`)).toBe(true);
    expect(isPublicPath("/media/x/full.jpg")).toBe(true);
  });

  it("keeps every other path under /media gated", () => {
    expect(isPublicPath("/media/")).toBe(false);
    expect(isPublicPath("/media/abc")).toBe(false);
    expect(isPublicPath("/media/abc/")).toBe(false);
    expect(isPublicPath("/media/abc/full.jpg/extra")).toBe(false);
    expect(isPublicPath("/media/abc/def/full.jpg")).toBe(false);
    expect(isPublicPath("/media/abc/full.jpgx")).toBe(false);
    expect(isPublicPath("/mediax/abc/full.jpg")).toBe(false);
  });
});

describe("/enter", () => {
  it("/enter and /enter/ are public; /enter/x is gated", () => {
    expect(isPublicPath("/enter")).toBe(true);
    expect(isPublicPath("/enter/")).toBe(true);
    expect(isPublicPath("/enter/x")).toBe(false);
    expect(isPublicPath("/entering")).toBe(false);
  });

  it("safeNextPath turns /enter and /enter?next=… into /", () => {
    expect(safeNextPath("/enter")).toBe("/");
    expect(safeNextPath("/enter/")).toBe("/");
    expect(safeNextPath("/enter?next=%2Finventory")).toBe("/");
    expect(safeNextPath("/enter/x")).toBe("/");
    // Not a page of the app; that /enter's neighbours are not public is held above.
    expect(safeNextPath("/entering")).toBe("/");
  });
});
