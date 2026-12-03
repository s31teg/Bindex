import * as pageStaticInfo from "next/dist/build/analysis/get-page-static-info";
import { NextURL } from "next/dist/server/web/next-url";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { RETURN_TO_HEADER } from "@/lib/auth-paths";
import { config, proxy } from "./proxy";

function call(
  path: string,
  init: { cookie?: string; headers?: Record<string, string> } = {},
) {
  const headers = new Headers(init.headers);
  if (init.cookie !== undefined) headers.set("cookie", init.cookie);
  return proxy(
    new NextRequest(`http://bindex.example.com${path}`, { headers }),
  );
}

/**
 * What generateSessionToken() produces: 32 bytes as base64url (43 characters).
 * Built here, not written out, so no secret scanner mistakes it for a real one.
 */
const TOKEN = Buffer.from("foobarbazqux1234567890abcdefghij").toString(
  "base64url",
);
const SESSION = `bindex_session=${TOKEN}`;

// Next's own matcher compiler; its type declarations do not export it.
const getMiddlewareMatchers = (
  pageStaticInfo as unknown as {
    getMiddlewareMatchers(
      matcher: unknown,
      nextConfig: object,
    ): Array<{ regexp: string }>;
  }
).getMiddlewareMatchers;

/** True when the proxy let the request continue to the app. */
function passes(response: Response): boolean {
  return response.headers.get("x-middleware-next") === "1";
}

/**
 * The step Next's proxy adapter (server/web/adapter.js) runs on a redirect's
 * Location: `new NextURL(location, { ... })` with no base URL. A relative
 * Location makes it throw ERR_INVALID_URL, which surfaces as an HTTP 500.
 * Calling proxy() directly never reaches it, so it is repeated here.
 */
function adapterRead(response: Response): NextURL {
  const location = response.headers.get("location");
  if (location === null) throw new Error("no Location header");
  return new NextURL(location, {
    forceLocale: false,
    headers: {},
    nextConfig: {},
  });
}

/** Path and query the redirect points at, whatever origin it names. */
function target(response: Response): string {
  const url = adapterRead(response);
  return `${url.pathname}${url.search}`;
}

describe("proxy without a session cookie", () => {
  it("redirects a page to /login with the path in next", () => {
    const response = call("/inventory");
    expect(response.status).toBe(307);
    expect(target(response)).toBe("/login?next=%2Finventory");
  });

  it("gives Next's adapter a Location it can parse (a relative one throws and answers 500)", () => {
    // The harness itself: this is what the old relative Location did.
    expect(
      () =>
        new NextURL("/login?next=%2F", {
          forceLocale: false,
          headers: {},
          nextConfig: {},
        }),
    ).toThrow();

    for (const path of ["/", "/inventory?q=m3", "/I/ABC123", "/media/a.jpg"]) {
      const response = call(path);
      expect(response.status, path).toBe(307);
      const location = response.headers.get("location") ?? "";
      expect(() => new URL(location), path).not.toThrow();
      expect(() => adapterRead(response), path).not.toThrow();
      expect(adapterRead(response).pathname, path).toBe("/login");
    }
  });

  it("redirects within the request's own origin", () => {
    const location = call("/inventory").headers.get("location") ?? "";
    expect(new URL(location).origin).toBe("http://bindex.example.com");
  });

  it("keeps the query string in next", () => {
    expect(target(call("/inventory?q=m3&page=2"))).toBe(
      "/login?next=%2Finventory%3Fq%3Dm3%26page%3D2",
    );
  });

  it("gates upper-case label links and keeps their case", () => {
    const response = call("/I/ABC123");
    expect(response.status).toBe(307);
    expect(target(response)).toBe("/login?next=%2FI%2FABC123");
  });

  it("gates the root", () => {
    expect(target(call("/"))).toBe("/login?next=%2F");
  });

  it("redirects an empty cookie value too, without a Set-Cookie", () => {
    const response = call("/inventory", { cookie: "bindex_session=" });
    expect(response.status).toBe(307);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("ignores other cookies", () => {
    expect(call("/inventory", { cookie: "theme=dark" }).status).toBe(307);
  });

  it("never produces an off-site next", () => {
    for (const path of ["//evil.example.org/x", "//evil.example.org"]) {
      const location = target(call(path));
      expect(location.startsWith("/login?next=")).toBe(true);
      const next = decodeURIComponent(location.slice("/login?next=".length));
      expect(next.startsWith("//")).toBe(false);
      expect(next.startsWith("/")).toBe(true);
      expect(next).not.toContain("evil");
    }
  });

  it("lets the public paths through", () => {
    for (const path of [
      "/login",
      "/setup",
      "/api/health",
      "/mcp",
      "/api/v1/items",
      "/api/v1/photos",
      "/_next/static/chunks/a.js",
      "/favicon.ico",
      "/manifest.webmanifest",
      "/icon.png",
      "/apple-icon.png",
      "/wasm/zxing_reader.wasm",
      "/wasm/LICENSE",
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/mcp",
      "/.well-known/oauth-authorization-server",
    ]) {
      const response = call(path);
      expect(passes(response), path).toBe(true);
      expect(response.headers.get("location"), path).toBeNull();
    }
  });

  it("does not let a dot segment turn /.well-known/ into a way past the gate", () => {
    // The URL parser collapses the segments before the gate sees the path.
    const response = call("/.well-known/../inventory");
    expect(response.status).toBe(307);
    expect(target(response)).toBe("/login?next=%2Finventory");
  });
});

describe("proxy and the scanner's decoder (/wasm/)", () => {
  const decoder = "/wasm/zxing_reader.wasm";

  it("passes a live session through without touching the cookie or Cache-Control, so the browser can keep the file", () => {
    for (const path of [decoder, "/wasm/LICENSE"]) {
      const response = call(path, { cookie: SESSION });
      expect(passes(response), path).toBe(true);
      expect(response.headers.get("set-cookie"), path).toBeNull();
      expect(response.headers.get("cache-control"), path).toBeNull();
    }
  });

  it("passes a request with no cookie through, with no redirect", () => {
    const response = call(decoder);
    expect(passes(response)).toBe(true);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("cache-control")).toBeNull();
  });

  it("still deletes a malformed cookie there, as private, no-store", () => {
    const response = call(decoder, { cookie: "bindex_session=garbage" });
    expect(passes(response)).toBe(true);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("does not make the neighbours public", () => {
    for (const path of ["/wasm", "/wasmx/zxing_reader.wasm", "/Wasm/x.wasm"]) {
      const response = call(path);
      expect(response.status, path).toBe(307);
      // Not a page of the app, so signing in leads to the start page, not back here.
      expect(target(response), path).toBe("/login?next=%2F");
    }
  });

  it("does not let a dot segment turn /wasm/ into a way past the gate", () => {
    // The URL parser collapses the segments before the gate sees the path.
    const response = call("/wasm/../inventory");
    expect(response.status).toBe(307);
    expect(target(response)).toBe("/login?next=%2Finventory");
  });
});

describe("proxy and photo URLs", () => {
  const photo = "7c1d5e2a-8f3b-4a60-9d14-2b6e0f9a1c33";

  it("passes a bearer request for /media/<id>/full.jpg through to the handler", () => {
    for (const file of ["full.jpg", "thumb.webp"]) {
      const response = call(`/media/${photo}/${file}`, {
        headers: { authorization: "Bearer bdx_read_token" },
      });
      expect(passes(response), file).toBe(true);
      expect(response.status, file).not.toBe(307);
    }
    expect(passes(call("/media/x/full.jpg"))).toBe(true);
  });

  it("passes a cookie-less browser request through too, so the handler answers 401 rather than a redirect", () => {
    const response = call(`/media/${photo}/full.jpg`);
    expect(passes(response)).toBe(true);
    expect(response.headers.get("location")).toBeNull();
  });

  it("still redirects other /media paths without a session", () => {
    expect(call("/media/a.jpg").status).toBe(307);
    expect(call(`/media/${photo}`).status).toBe(307);
  });
});

describe("proxy with a garbage cookie", () => {
  it("treats it as signed out, deletes it, and never re-issues it", () => {
    for (const value of ["garbage", "abc123", "A".repeat(44), "a b"]) {
      const response = call("/inventory", {
        cookie: `bindex_session=${value}`,
      });
      expect(response.status, value).toBe(307);
      expect(target(response), value).toBe("/login?next=%2Finventory");
      const header = response.headers.get("set-cookie") ?? "";
      expect(header, value).toContain("bindex_session=;");
      expect(header, value).toContain("Max-Age=0");
    }
  });

  it("deletes it on a public path too, such as /login", () => {
    const response = call("/login", { cookie: "bindex_session=garbage" });
    expect(passes(response)).toBe(true);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("marks the deletion Secure behind HTTPS, like the cookie it replaces", () => {
    const header =
      call("/inventory", {
        cookie: "bindex_session=garbage",
        headers: { "x-forwarded-proto": "https" },
      }).headers.get("set-cookie") ?? "";
    expect(header).toContain("Secure");
  });
});

describe("proxy with a session cookie", () => {
  it("lets a well-formed token through; whether it is live is the page guard's job", () => {
    const response = call("/inventory?q=x", { cookie: SESSION });
    expect(passes(response)).toBe(true);
    expect(response.headers.get("location")).toBeNull();
  });

  it("refreshes the cookie so the browser keeps it as long as the server does", () => {
    const header =
      call("/inventory", { cookie: SESSION }).headers.get("set-cookie") ?? "";
    expect(header).toContain(`bindex_session=${TOKEN}`);
    expect(header).toContain(`Max-Age=${90 * 24 * 60 * 60}`);
    expect(header).toContain("HttpOnly");
    expect(header).toMatch(/SameSite=lax/i);
    expect(header).toContain("Path=/");
    expect(header).not.toContain("Secure");
  });

  it("marks the refreshed cookie Secure behind HTTPS", () => {
    const header =
      call("/inventory", {
        cookie: SESSION,
        headers: { "x-forwarded-proto": "https" },
      }).headers.get("set-cookie") ?? "";
    expect(header).toContain("Secure");
  });

  it("does not re-issue the cookie on a server action call: Next would render the page again", () => {
    // A Set-Cookie from the proxy counts as the action having set a cookie
    // (x-middleware-set-cookie is merged into its mutable cookies), and then
    // Next re-renders the page and sends it with the action's answer.
    const response = call("/places/ABC123", {
      cookie: SESSION,
      headers: { "next-action": "40abc", "content-type": "text/plain" },
    });
    expect(passes(response)).toBe(true);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("x-middleware-set-cookie")).toBeNull();
    // The gate itself is unchanged: the guard's header is still forwarded.
    expect(forwardedHeader(response, RETURN_TO_HEADER)).toBe("/places/ABC123");
  });

  it("still re-issues the cookie on page loads and on client navigations (RSC requests)", () => {
    const requests: Record<string, string>[] = [
      {},
      { rsc: "1" },
      { rsc: "1", "next-router-prefetch": "1" },
    ];
    for (const headers of requests) {
      const header =
        call("/inventory", { cookie: SESSION, headers }).headers.get(
          "set-cookie",
        ) ?? "";
      expect(header, JSON.stringify(headers)).toContain(
        `bindex_session=${TOKEN}`,
      );
    }
  });

  it("still sends a server action without a session to /login", () => {
    const response = call("/places/ABC123", {
      headers: { "next-action": "40abc" },
    });
    expect(response.status).toBe(307);
  });

  it("does not touch cookies on public paths", () => {
    expect(
      call("/login", { cookie: SESSION }).headers.get("set-cookie"),
    ).toBeNull();
  });

  /** Request headers the proxy forwards, as Next reads them back. */
  function forwardedHeader(response: Response, name: string): string | null {
    return response.headers.get(`x-middleware-request-${name}`);
  }

  it("forwards the path and query for the page guard to build /login from", () => {
    const response = call("/inventory?q=m3", { cookie: SESSION });
    expect(forwardedHeader(response, RETURN_TO_HEADER)).toBe("/inventory?q=m3");
  });

  it("discards a return-to header the client sent", () => {
    const spoofed = { [RETURN_TO_HEADER]: "//evil.example.org" };
    const gated = call("/inventory", { cookie: SESSION, headers: spoofed });
    expect(forwardedHeader(gated, RETURN_TO_HEADER)).toBe("/inventory");

    const open = call("/login", { headers: spoofed });
    expect(forwardedHeader(open, RETURN_TO_HEADER)).toBeNull();
    expect(open.headers.get("x-middleware-override-headers")).not.toContain(
      RETURN_TO_HEADER,
    );
  });
});

describe("proxy matcher", () => {
  // The regular expression Next itself compiles from config.matcher.
  const patterns = getMiddlewareMatchers(config.matcher, {}).map(
    (matcher) => new RegExp(matcher.regexp),
  );
  const runs = (path: string) => patterns.some((pattern) => pattern.test(path));

  it("excludes /api/v1/photos entirely, so uploads are not buffered", () => {
    expect(runs("/api/v1/photos")).toBe(false);
    expect(runs("/api/v1/photos/abc")).toBe(false);
    expect(runs("/api/v1/photos/abc/thumb")).toBe(false);
  });

  it("excludes static build output, the favicon and the manifest", () => {
    expect(runs("/_next/static/chunks/a.js")).toBe(false);
    expect(runs("/_next/image")).toBe(false);
    expect(runs("/favicon.ico")).toBe(false);
    expect(runs("/manifest.webmanifest")).toBe(false);
  });

  it("excludes only at a path segment boundary", () => {
    for (const path of [
      "/favicon.icoX/secret",
      "/favicon.ico/secret",
      "/manifest.webmanifestX",
      "/api/v1/photos-export",
      "/api/v1/photosX/1",
      "/_next/staticx/a.js",
      "/_next/images",
    ]) {
      expect(runs(path), path).toBe(true);
    }
  });

  it("still runs for pages and other API paths", () => {
    for (const path of [
      "/",
      "/inventory",
      "/I/ABC123",
      "/api/v1/items",
      "/login",
      "/media/x.jpg",
    ]) {
      expect(runs(path), path).toBe(true);
    }
  });

  it("redirects a path the old matcher let skip the proxy", () => {
    expect(runs("/favicon.icoX/secret")).toBe(true);
    expect(call("/favicon.icoX/secret").status).toBe(307);
  });
});

describe("proxy and shared caches", () => {
  // A response that sets or deletes the session cookie must never be one a
  // shared cache may store: Next answers a prerendered route ("/"), a file
  // from public/ and its own 404 with their own Cache-Control, and the proxy's
  // value replaces it (measured on the production build: e2e/89).
  const cacheControl = (response: Response) =>
    response.headers.get("cache-control");
  const setsSessionCookie = (response: Response) =>
    (response.headers.get("set-cookie") ?? "").includes("bindex_session=");

  it("marks the re-issued cookie private, no-store, on a page, on the home address and on a file", () => {
    for (const path of [
      "/inventory",
      "/",
      "/?x=1",
      "/media/a.jpg",
      "/nope",
      "/places/ABC123",
      "/I/ABC123",
    ]) {
      const response = call(path, { cookie: SESSION });
      expect(setsSessionCookie(response), path).toBe(true);
      expect(cacheControl(response), path).toBe("private, no-store");
    }
  });

  it("marks the re-issued cookie private, no-store on a client navigation and a prefetch too", () => {
    const requests: Record<string, string>[] = [
      { rsc: "1" },
      { rsc: "1", "next-router-prefetch": "1" },
    ];
    for (const headers of requests) {
      const response = call("/", { cookie: SESSION, headers });
      expect(setsSessionCookie(response)).toBe(true);
      expect(cacheControl(response), JSON.stringify(headers)).toBe(
        "private, no-store",
      );
    }
  });

  it("marks the deletion of a malformed cookie private, no-store: on a public path, on a file and on the redirect to /login", () => {
    for (const path of [
      "/login",
      "/setup",
      "/api/health",
      "/icons/icon-192.png",
      "/icon.svg",
      "/inventory",
      "/",
    ]) {
      const response = call(path, { cookie: "bindex_session=garbage" });
      expect(response.headers.get("set-cookie"), path).toContain("Max-Age=0");
      expect(cacheControl(response), path).toBe("private, no-store");
    }
  });

  it("leaves Cache-Control alone when it does not touch the cookie, so the route's own value stands", () => {
    const untouched: [string, Parameters<typeof call>[1]][] = [
      ["/login", { cookie: SESSION }],
      ["/login", {}],
      ["/api/health", {}],
      ["/inventory", {}],
      ["/", {}],
      ["/inventory", { cookie: "bindex_session=" }],
      ["/inventory", { cookie: "theme=dark" }],
      [
        "/places/ABC123",
        { cookie: SESSION, headers: { "next-action": "40abc" } },
      ],
    ];
    for (const [path, init] of untouched) {
      const response = call(path, init);
      expect(response.headers.get("set-cookie"), path).toBeNull();
      expect(cacheControl(response), path).toBeNull();
    }
  });

  it("never lets a response that sets or deletes the cookie go without private or no-store", () => {
    const paths = [
      "/",
      "/?x=1",
      "/inventory",
      "/places/ABC123/grid",
      "/i/ABC123",
      "/I/ABC123",
      "/wasm/zxing_reader.wasm",
      "/_not-found",
      "/dev/ui",
      "/login",
      "/setup",
      "/enter",
      "/api/health",
      "/api/v1/items",
      "/mcp",
      "/icons/icon-192.png",
      "/brand/lockup.svg",
      "/media/a/full.jpg",
      "/media/a.jpg",
      "/favicon.icoX/secret",
    ];
    const cookies = [
      undefined,
      "bindex_session=",
      "bindex_session=garbage",
      SESSION,
    ];
    const headerSets: Record<string, string>[] = [
      {},
      { rsc: "1" },
      { rsc: "1", "next-router-prefetch": "1" },
      { "next-action": "40abc" },
      { "x-forwarded-proto": "https" },
    ];
    let seen = 0;
    for (const path of paths) {
      for (const cookie of cookies) {
        for (const headers of headerSets) {
          const response = call(path, { cookie, headers });
          if (!setsSessionCookie(response)) continue;
          seen += 1;
          const label = `${path} ${cookie ?? "no cookie"} ${JSON.stringify(headers)}`;
          expect(cacheControl(response), label).toMatch(
            /(?:^|[\s,])(?:private|no-store)(?:[\s,]|$)/,
          );
        }
      }
    }
    // The matrix is not vacuous: it did reach both kinds of response.
    expect(seen).toBeGreaterThan(100);
  });
});
