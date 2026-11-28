import { describe, expect, it } from "vitest";
import {
  canonicaliseClientIp,
  clientIp,
  DEFAULT_TRUSTED_PROXY_HOPS,
  trustedProxyHops,
} from "./client-ip";

const xff = (value: string | null) => ({
  get: (name: string) => (name === "x-forwarded-for" ? value : null),
});

describe("canonicaliseClientIp", () => {
  it("keeps an IPv4 address and drops a port", () => {
    expect(canonicaliseClientIp("192.0.2.10")).toBe("192.0.2.10");
    expect(canonicaliseClientIp(" 192.0.2.10 ")).toBe("192.0.2.10");
    expect(canonicaliseClientIp("192.0.2.10:51234")).toBe("192.0.2.10");
  });

  it("reduces IPv6 to its /64, whatever the spelling", () => {
    const key = "2001:db8:0:0::/64";
    for (const text of [
      "2001:db8::1",
      "2001:db8::2",
      "2001:db8::ffff:ffff:ffff:ffff",
      "2001:0DB8:0000:0000:aaaa:bbbb:cccc:dddd",
      "[2001:db8::3]",
      "[2001:db8::3]:443",
      "2001:db8::1%eth0",
    ]) {
      expect(canonicaliseClientIp(text), text).toBe(key);
    }
  });

  it("is idempotent, so a key can be passed on to login() as is", () => {
    for (const text of ["192.0.2.10", "2001:db8::1", "::ffff:192.0.2.10"]) {
      const key = canonicaliseClientIp(text);
      expect(canonicaliseClientIp(key), text).toBe(key);
    }
  });

  it("keeps different /64s apart", () => {
    expect(canonicaliseClientIp("2001:db8:0:1::1")).toBe("2001:db8:0:1::/64");
    expect(canonicaliseClientIp("2001:db8:0:2::1")).toBe("2001:db8:0:2::/64");
    expect(canonicaliseClientIp("2001:db9::1")).toBe("2001:db9:0:0::/64");
    expect(canonicaliseClientIp("::1")).toBe("0:0:0:0::/64");
  });

  it("maps an IPv4-mapped IPv6 address to the IPv4 address it carries", () => {
    expect(canonicaliseClientIp("::ffff:192.0.2.10")).toBe("192.0.2.10");
    expect(canonicaliseClientIp("::ffff:c000:20a")).toBe("192.0.2.10");
  });

  it("returns null for anything that is not an address", () => {
    for (const text of [
      "",
      "unknown",
      "999.1.1.1",
      "192.0.2",
      "2001:db8::g",
      "2001:db8:::1",
      "1:2:3:4:5:6:7:8:9",
      "evil.example.org",
      "192.0.2.10, 192.0.2.11",
      "x".repeat(100),
    ]) {
      expect(canonicaliseClientIp(text), text).toBeNull();
    }
    expect(canonicaliseClientIp(null)).toBeNull();
    expect(canonicaliseClientIp(undefined)).toBeNull();
  });
});

describe("clientIp", () => {
  it("one trusted proxy: takes the rightmost entry, not the leftmost the client chose", () => {
    expect(clientIp(xff("198.51.100.99, 203.0.113.5"), 1)).toBe("203.0.113.5");
    expect(clientIp(xff("6.6.6.6, 7.7.7.7, 203.0.113.5"), 1)).toBe(
      "203.0.113.5",
    );
  });

  it("a client that rotates the forged part does not change its key", () => {
    const keys = new Set(
      ["1.1.1.1", "2.2.2.2", "3.3.3.3", "[2001:db8::9]"].map((fake) =>
        clientIp(xff(`${fake}, 203.0.113.5`), 1),
      ),
    );
    expect([...keys]).toEqual(["203.0.113.5"]);
  });

  it("n trusted proxies: takes the nth entry from the right", () => {
    // client, then the first proxy's address, appended by the second proxy.
    const header = "9.9.9.9, 203.0.113.5, 10.0.0.2";
    expect(clientIp(xff(header), 2)).toBe("203.0.113.5");
    expect(clientIp(xff(header), 3)).toBe("9.9.9.9");
  });

  it("no trusted proxy: the header is ignored", () => {
    expect(clientIp(xff("203.0.113.5"), 0)).toBeNull();
  });

  it("is null when the header is missing, shorter than the hop count, or junk", () => {
    expect(clientIp(xff(null), 1)).toBeNull();
    expect(clientIp(xff(""), 1)).toBeNull();
    expect(clientIp(xff("203.0.113.5"), 2)).toBeNull();
    expect(clientIp(xff("1.1.1.1, not-an-ip"), 1)).toBeNull();
    expect(clientIp(xff("1.1.1.1,"), 1)).toBeNull();
  });

  it("reduces IPv6 clients to their /64", () => {
    expect(clientIp(xff("x, 2001:db8::1"), 1)).toBe("2001:db8:0:0::/64");
    expect(clientIp(xff("x, 2001:db8::3"), 1)).toBe("2001:db8:0:0::/64");
  });

  it("reads Headers the way a route handler has them", () => {
    const headers = new Headers({ "x-forwarded-for": "6.6.6.6, 192.0.2.10" });
    expect(clientIp(headers, 1)).toBe("192.0.2.10");
  });

  it("uses TRUSTED_PROXY_HOPS by default", () => {
    const before = process.env.TRUSTED_PROXY_HOPS;
    try {
      process.env.TRUSTED_PROXY_HOPS = "0";
      expect(clientIp(xff("203.0.113.5"))).toBeNull();
      process.env.TRUSTED_PROXY_HOPS = "2";
      expect(clientIp(xff("1.1.1.1, 203.0.113.5, 10.0.0.2"))).toBe(
        "203.0.113.5",
      );
      delete process.env.TRUSTED_PROXY_HOPS;
      // Unset means no proxy is trusted: a client-supplied header is ignored.
      expect(clientIp(xff("1.1.1.1, 203.0.113.5"))).toBeNull();
    } finally {
      if (before === undefined) delete process.env.TRUSTED_PROXY_HOPS;
      else process.env.TRUSTED_PROXY_HOPS = before;
    }
  });
});

describe("trustedProxyHops", () => {
  it("defaults to none when unset, empty or invalid", () => {
    expect(DEFAULT_TRUSTED_PROXY_HOPS).toBe(0);
    for (const value of [undefined, "", "  ", "x", "-1", "1.5", "11", "99"]) {
      expect(
        trustedProxyHops({ TRUSTED_PROXY_HOPS: value }),
        String(value),
      ).toBe(0);
    }
  });

  it("does not believe a client-supplied X-Forwarded-For under the default", () => {
    const saved = process.env.TRUSTED_PROXY_HOPS;
    delete process.env.TRUSTED_PROXY_HOPS;
    try {
      expect(clientIp(xff("192.0.2.10"))).toBeNull();
      expect(clientIp(xff("198.51.100.7, 192.0.2.10"))).toBeNull();
      expect(
        clientIp(new Headers({ "x-forwarded-for": "192.0.2.10" })),
      ).toBeNull();
    } finally {
      if (saved !== undefined) process.env.TRUSTED_PROXY_HOPS = saved;
    }
  });

  it("reads a whole number from 0 to 10", () => {
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: "0" })).toBe(0);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: " 2 " })).toBe(2);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: "10" })).toBe(10);
  });
});
