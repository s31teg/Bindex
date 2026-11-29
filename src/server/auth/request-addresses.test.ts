import { describe, expect, it } from "vitest";
import {
  cameThroughCloudflare,
  carriesAccessHeader,
  isIpLiteral,
  isLocalName,
  isSameOriginClick,
  normaliseAddress,
  openAddressSchema,
  requestAddresses,
} from "./request-addresses";

const headers = (init: Record<string, string>) => new Headers(init);

describe("normaliseAddress", () => {
  it("normalises case, port and one trailing dot", () => {
    expect(normaliseAddress("Bindex.Example.COM")).toBe("bindex.example.com");
    expect(normaliseAddress("bindex.example.com:3060")).toBe(
      "bindex.example.com",
    );
    expect(normaliseAddress("bindex.example.com.")).toBe("bindex.example.com");
    expect(normaliseAddress("  BINDEX.example.com.:443 ")).toBe(
      "bindex.example.com",
    );
    expect(normaliseAddress("bindex.example.com..")).toBeNull();
  });

  it("accepts dotted IPv4 from 0.0.0.0 to 255.255.255.255 and refuses 256.1.1.1, 1.2.3 and 01.2.3.4 as IPv4", () => {
    for (const ip of ["0.0.0.0", "192.0.2.10", "255.255.255.255"]) {
      expect(normaliseAddress(ip)).toBe(ip);
      expect(isIpLiteral(ip)).toBe(true);
    }
    expect(normaliseAddress("192.0.2.10:3060")).toBe("192.0.2.10");
    for (const notIp of ["256.1.1.1", "1.2.3", "01.2.3.4"]) {
      expect(isIpLiteral(notIp)).toBe(false);
    }
  });

  it("keeps bracketed IPv6 with and without a port", () => {
    expect(normaliseAddress("[2001:DB8::1]")).toBe("[2001:db8::1]");
    expect(normaliseAddress("[2001:db8::1]:3060")).toBe("[2001:db8::1]");
    expect(isIpLiteral("[2001:db8::1]")).toBe(true);
    expect(normaliseAddress("[not-an-address]")).toBeNull();
    expect(normaliseAddress("[::1")).toBeNull();
    expect(normaliseAddress("[::1]x")).toBeNull();
  });

  it("refuses two colons outside brackets", () => {
    expect(normaliseAddress("::1")).toBeNull();
    expect(normaliseAddress("a:1:2")).toBeNull();
    expect(normaliseAddress("host:notaport")).toBeNull();
  });

  it("refuses names that cannot be host names", () => {
    for (const bad of [
      "",
      " ",
      "-a.example.com",
      "a-.example.com",
      "a..example.com",
      "a b.example.com",
      "a_b.example.com",
      "ex@mple.com",
      "a/b",
      "x".repeat(64),
      `${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.${"e".repeat(60)}`,
    ]) {
      expect(normaliseAddress(bad), bad).toBeNull();
    }
  });

  it("treats 2130706433 as a name, and as local", () => {
    expect(normaliseAddress("2130706433")).toBe("2130706433");
    expect(isIpLiteral("2130706433")).toBe(false);
    expect(isLocalName("2130706433")).toBe(true);
  });
});

describe("isLocalName", () => {
  it("is true for localhost, x.localhost, 127.0.0.1, 127.9.9.9, [::1], 0.0.0.0 and app", () => {
    for (const local of [
      "localhost",
      "x.localhost",
      "127.0.0.1",
      "127.9.9.9",
      "[::1]",
      "0.0.0.0",
      "app",
    ]) {
      expect(isLocalName(local), local).toBe(true);
    }
  });

  it("is true for every spelling of ::1, :: and mapped loopback", () => {
    for (const local of [
      "[0::1]",
      "[0:0:0:0:0:0:0:1]",
      "[::0001]",
      "[::ffff:7f00:1]",
      "[::ffff:7f12:3456]",
      "[::ffff:127.0.0.1]",
      "[0:0:0:0:0:ffff:7f00:1]",
      "[::127.0.0.1]",
      "[::ffff:0.0.0.0]",
      "[0:0:0:0:0:0:0:0]",
    ]) {
      expect(isLocalName(local), local).toBe(true);
    }
  });

  it("is false for other IPv6 addresses, including mapped ones that are not loopback", () => {
    for (const other of [
      "[2001:db8::1]",
      "[::2]",
      "[::ffff:c000:20a]",
      "[::ffff:0:1]",
      "[1::1]",
      "[fe80::1]",
    ]) {
      expect(isLocalName(other), other).toBe(false);
    }
  });

  it("is false for bindex.example.com and 192.0.2.10", () => {
    expect(isLocalName("bindex.example.com")).toBe(false);
    expect(isLocalName("192.0.2.10")).toBe(false);
    expect(isLocalName("[2001:db8::1]")).toBe(false);
  });
});

describe("requestAddresses", () => {
  it("reads Host and every X-Forwarded-Host value in order, deduplicated", () => {
    expect(
      requestAddresses(
        headers({
          host: "Bindex.example.com:3060",
          "x-forwarded-host":
            "bindex.example.com, evil.example, EVIL.example:80",
        }),
      ),
    ).toEqual(["bindex.example.com", "evil.example"]);
    expect(requestAddresses(headers({ host: "192.0.2.10:3060" }))).toEqual([
      "192.0.2.10",
    ]);
  });

  it("returns null when Host is missing or any value is bad", () => {
    expect(requestAddresses(headers({}))).toBeNull();
    expect(
      requestAddresses(headers({ "x-forwarded-host": "bindex.example.com" })),
    ).toBeNull();
    expect(requestAddresses(headers({ host: "bad host" }))).toBeNull();
    expect(
      requestAddresses(
        headers({
          host: "bindex.example.com",
          "x-forwarded-host": "ok.example, ",
        }),
      ),
    ).toBeNull();
    expect(
      requestAddresses(
        headers({ host: "bindex.example.com", "x-forwarded-host": "" }),
      ),
    ).toBeNull();
  });
});

describe("openAddressSchema", () => {
  it("accepts only an address in the form normaliseAddress returns", () => {
    expect(openAddressSchema.safeParse("bindex.example.com").success).toBe(
      true,
    );
    for (const bad of [
      "Bindex.example.com",
      "bindex.example.com:80",
      "x.",
      "",
    ]) {
      expect(openAddressSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});

describe("cameThroughCloudflare and carriesAccessHeader", () => {
  it("reads Cf-Ray (any value) and a non-empty Cf-Access-Jwt-Assertion", () => {
    expect(cameThroughCloudflare(headers({}))).toBe(false);
    expect(cameThroughCloudflare(headers({ "cf-ray": "x" }))).toBe(true);
    expect(cameThroughCloudflare(headers({ "cf-ray": "" }))).toBe(true);
    expect(carriesAccessHeader(headers({}))).toBe(false);
    expect(
      carriesAccessHeader(headers({ "cf-access-jwt-assertion": " " })),
    ).toBe(false);
    expect(
      carriesAccessHeader(headers({ "cf-access-jwt-assertion": "a.b.c" })),
    ).toBe(true);
  });
});

describe("isSameOriginClick", () => {
  const at = (referer: string | null, extra: Record<string, string> = {}) =>
    headers({
      host: "bindex.example.com",
      ...(referer === null ? {} : { referer }),
      ...extra,
    });

  it("is true for same-origin with a Referer on a Bindex page at this host", () => {
    for (const path of [
      "/places/AB12",
      "/check",
      "/scan",
      "/check/start?place=X",
    ]) {
      expect(
        isSameOriginClick(
          at(`https://bindex.example.com${path}`, {
            "sec-fetch-site": "same-origin",
          }),
        ),
        path,
      ).toBe(true);
    }
  });

  it("is true with Sec-Fetch-Site absent and such a Referer", () => {
    expect(isSameOriginClick(at("http://bindex.example.com/places/AB12"))).toBe(
      true,
    );
  });

  it("is false for a Referer of /login, /enter, /setup, /login/", () => {
    for (const path of [
      "/login?next=%2Fcheck",
      "/enter",
      "/setup",
      "/login/",
    ]) {
      expect(
        isSameOriginClick(at(`https://bindex.example.com${path}`)),
        path,
      ).toBe(false);
    }
  });

  it("is false for every spelling of /login, /enter and /setup, so it does not depend on Next.js normalising the path", () => {
    for (const path of [
      "//login",
      "/%6Cogin",
      "/%6cogin",
      "/LOGIN",
      "/Enter",
      "/SETUP/",
      "/login;x=1",
      "/login%2F",
      "/%2Flogin",
      "/%252Flogin",
      "/./login",
      "/places/../login",
      "///enter",
      "/login%5C",
      "/%5Clogin",
    ]) {
      expect(
        isSameOriginClick(at(`https://bindex.example.com${path}`)),
        path,
      ).toBe(false);
    }
  });

  it("is false when the Referer path cannot be decoded, and true for a decoded page of Bindex", () => {
    expect(isSameOriginClick(at("https://bindex.example.com/%E0%A4%A"))).toBe(
      false,
    );
    expect(
      isSameOriginClick(at("https://bindex.example.com/places/%E2%9C%93")),
    ).toBe(true);
    expect(
      isSameOriginClick(at("https://bindex.example.com/login-help/x")),
    ).toBe(true);
  });

  it("is false without a Referer, with one of another host, with another Sec-Fetch-Site, and with an unparsable one", () => {
    expect(isSameOriginClick(at(null))).toBe(false);
    expect(isSameOriginClick(at("https://evil.example/places/AB12"))).toBe(
      false,
    );
    for (const site of ["cross-site", "same-site", "none"]) {
      expect(
        isSameOriginClick(
          at("https://bindex.example.com/check", { "sec-fetch-site": site }),
        ),
        site,
      ).toBe(false);
    }
    expect(isSameOriginClick(at("not a url"))).toBe(false);
    expect(isSameOriginClick(at("ftp://bindex.example.com/check"))).toBe(false);
    expect(
      isSameOriginClick(at(`https://bindex.example.com/${"a".repeat(5000)}`)),
    ).toBe(false);
  });

  it("is true when the Referer's host is any of the request's names, and false when the request names an unparsable one", () => {
    expect(
      isSameOriginClick(
        at("https://bindex.example.com/check", {
          "x-forwarded-host": "evil.example",
        }),
      ),
    ).toBe(true);
    expect(
      isSameOriginClick(
        headers({
          host: "bindex.example.com",
          "x-forwarded-host": "other.example",
          referer: "https://bindex.example.com/check",
        }),
      ),
    ).toBe(true);
    expect(
      isSameOriginClick(
        headers({
          host: "bindex.example.com",
          "x-forwarded-host": "bad host",
          referer: "https://bindex.example.com/check",
        }),
      ),
    ).toBe(false);
  });
});
