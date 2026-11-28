import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isSecureRequest, sessionCookieOptions } from "@/lib/auth-paths";
import {
  clearSessionCookie,
  parseCookieHeader,
  readSessionCookie,
  SESSION_COOKIE_MAX_AGE_SECONDS,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from "./cookies";

type Call = { name: string; value: string; options: Record<string, unknown> };

const jar = vi.hoisted(() => ({
  calls: [] as Array<{
    name: string;
    value: string;
    options: Record<string, unknown>;
  }>,
  incoming: {} as Record<string, string>,
  headers: new Headers(),
}));

vi.mock("next/headers", () => ({
  headers: async () => jar.headers,
  cookies: async () => ({
    set: (name: string, value: string, options: Record<string, unknown>) => {
      jar.calls.push({ name, value, options });
    },
    get: (name: string) =>
      name in jar.incoming ? { name, value: jar.incoming[name] } : undefined,
  }),
}));

beforeEach(() => {
  jar.calls.length = 0;
  jar.incoming = {};
  jar.headers = new Headers();
});

/** The Set-Cookie header a browser would receive for a recorded call. */
function setCookieHeader(call: Call): string {
  const response = NextResponse.next();
  response.cookies.set(call.name, call.value, call.options);
  return response.headers.get("set-cookie") ?? "";
}

describe("session cookie", () => {
  it("is named bindex_session and lasts 90 days", () => {
    expect(SESSION_COOKIE_NAME).toBe("bindex_session");
    expect(SESSION_COOKIE_MAX_AGE_SECONDS).toBe(90 * 24 * 60 * 60);
  });

  it("is HttpOnly, SameSite=Lax, Path=/ with a 90-day Max-Age", async () => {
    await setSessionCookie("token-value");
    expect(jar.calls).toHaveLength(1);
    const header = setCookieHeader(jar.calls[0] as Call);
    expect(header).toContain("bindex_session=token-value");
    expect(header).toContain("HttpOnly");
    expect(header).toMatch(/SameSite=lax/i);
    expect(header).toContain("Path=/");
    expect(header).toContain(`Max-Age=${90 * 24 * 60 * 60}`);
    expect(header).not.toMatch(/SameSite=strict/i);
  });

  it("is not Secure over plain HTTP", async () => {
    await setSessionCookie("t");
    expect(setCookieHeader(jar.calls[0] as Call)).not.toContain("Secure");
  });

  it("is Secure when the request arrived over HTTPS (x-forwarded-proto)", async () => {
    jar.headers = new Headers({ "x-forwarded-proto": "https" });
    await setSessionCookie("t");
    expect(setCookieHeader(jar.calls[0] as Call)).toContain("Secure");
  });

  it("is not Secure when the forwarded protocol is http", async () => {
    jar.headers = new Headers({ "x-forwarded-proto": "http" });
    await setSessionCookie("t");
    expect(setCookieHeader(jar.calls[0] as Call)).not.toContain("Secure");
  });

  it("is cleared with the same attributes and a zero Max-Age", async () => {
    jar.headers = new Headers({ "x-forwarded-proto": "https" });
    await clearSessionCookie();
    const header = setCookieHeader(jar.calls[0] as Call);
    expect(header).toContain("bindex_session=;");
    expect(header).toContain("Max-Age=0");
    expect(header).toContain("Secure");
    expect(header).toContain("HttpOnly");
    expect(header).toContain("Path=/");
  });

  it("is read back from the request, empty counting as absent", async () => {
    expect(await readSessionCookie()).toBeUndefined();
    jar.incoming = { bindex_session: "abc" };
    expect(await readSessionCookie()).toBe("abc");
    jar.incoming = { bindex_session: "" };
    expect(await readSessionCookie()).toBeUndefined();
  });
});

describe("isSecureRequest", () => {
  const check = (value: string | null) =>
    isSecureRequest({
      get: (name) => (name === "x-forwarded-proto" ? value : null),
    });

  it("honours x-forwarded-proto", () => {
    expect(check("https")).toBe(true);
    expect(check("HTTPS")).toBe(true);
    expect(check(" https ")).toBe(true);
    expect(check("https, http")).toBe(true);
    expect(check("http")).toBe(false);
    expect(check("http, https")).toBe(false);
    expect(check("")).toBe(false);
    expect(check(null)).toBe(false);
  });

  it("builds options that follow it", () => {
    expect(sessionCookieOptions(true).secure).toBe(true);
    expect(sessionCookieOptions(false).secure).toBe(false);
  });
});

describe("parseCookieHeader", () => {
  it("finds a cookie among others", () => {
    expect(
      parseCookieHeader("a=1; bindex_session=tok; b=2", "bindex_session"),
    ).toBe("tok");
    expect(parseCookieHeader("bindex_session=tok", "bindex_session")).toBe(
      "tok",
    );
  });

  it("does not match a longer name or a value", () => {
    expect(
      parseCookieHeader("x_bindex_session=1", "bindex_session"),
    ).toBeUndefined();
    expect(
      parseCookieHeader("a=bindex_session=1", "bindex_session"),
    ).toBeUndefined();
  });

  it("handles quotes, encoding, empties and absence", () => {
    expect(parseCookieHeader('bindex_session="tok"', "bindex_session")).toBe(
      "tok",
    );
    expect(parseCookieHeader("bindex_session=a%2Bb", "bindex_session")).toBe(
      "a+b",
    );
    expect(parseCookieHeader("bindex_session=%E0%A4%A", "bindex_session")).toBe(
      "%E0%A4%A",
    );
    expect(
      parseCookieHeader("bindex_session=", "bindex_session"),
    ).toBeUndefined();
    expect(parseCookieHeader("", "bindex_session")).toBeUndefined();
    expect(parseCookieHeader(null, "bindex_session")).toBeUndefined();
  });
});
