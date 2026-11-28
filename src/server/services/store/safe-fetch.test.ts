import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  assertFetchable,
  createPinnedFetch,
  type FetchLike,
  hostAllowed,
  isPrivateAddress,
  MAX_REDIRECTS,
  pinnedLookup,
  SafeFetchError,
  type SafeFetchReason,
  safeFetch,
  USER_AGENT,
} from "./safe-fetch";

const ALLOW = ["store.example.com", "*.store.example.com"];
const options = { allowHosts: ALLOW, maxBytes: 1024 * 1024, timeoutMs: 2000 };

let server: Server;
let port = 0;
const seen: {
  url: string;
  headers: Record<string, string | string[] | undefined>;
}[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "/";
    seen.push({ url, headers: req.headers });
    const redirect = (to: string) => {
      res.writeHead(302, { location: to });
      res.end();
    };
    switch (url) {
      case "/ok":
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end("<p>héllo</p>");
        return;
      case "/missing":
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("nope");
        return;
      case "/to-ok":
        return redirect("https://uk.store.example.com/ok");
      case "/to-relative":
        return redirect("/ok");
      case "/to-evil":
        return redirect("https://evil.example.org/ok");
      case "/to-http":
        return redirect("http://uk.store.example.com/ok");
      case "/to-ip":
        return redirect("https://192.0.2.10/ok");
      case "/to-ipv6":
        return redirect("https://[::1]/ok");
      case "/to-port":
        return redirect("https://uk.store.example.com:8443/ok");
      case "/to-userinfo":
        return redirect("https://user:pw@uk.store.example.com/ok");
      case "/to-nowhere":
        res.writeHead(302);
        res.end();
        return;
      case "/loop":
        return redirect("https://store.example.com/loop");
      case "/hop1":
        return redirect("https://store.example.com/hop2");
      case "/hop2":
        return redirect("https://store.example.com/hop3");
      case "/hop3":
        return redirect("https://store.example.com/ok");
      case "/declared-big":
        res.writeHead(200, { "content-length": String(5 * 1024 * 1024) });
        res.end(Buffer.alloc(5 * 1024 * 1024, 97));
        return;
      case "/streamed-big": {
        // No Content-Length: chunked, and it never stops on its own.
        res.writeHead(200, { "content-type": "text/plain" });
        const chunk = Buffer.alloc(64 * 1024, 97);
        const timer = setInterval(() => {
          if (!res.write(chunk)) return;
        }, 1);
        res.on("close", () => clearInterval(timer));
        return;
      }
      case "/slow-headers":
        setTimeout(() => {
          res.writeHead(200);
          res.end("late");
        }, 1500);
        return;
      case "/slow-body": {
        res.writeHead(200, { "content-type": "text/plain" });
        res.write("a");
        const timer = setInterval(() => res.write("a"), 50);
        res.on("close", () => clearInterval(timer));
        return;
      }
      default:
        res.writeHead(500);
        res.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** Sends https://<host>/<path> to the local server, as a transport that resolves every name to it. */
function localTransport(): {
  fetch: FetchLike;
  calls: { url: string; init: RequestInit }[];
} {
  const calls: { url: string; init: RequestInit }[] = [];
  const transport: FetchLike = (input, init) => {
    calls.push({ url: input, init });
    const parsed = new URL(input);
    return fetch(
      `http://127.0.0.1:${port}${parsed.pathname}${parsed.search}`,
      init,
    );
  };
  return { fetch: transport, calls };
}

async function refusal(promise: Promise<unknown>): Promise<SafeFetchReason> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(SafeFetchError);
    return (error as SafeFetchError).reason;
  }
  throw new Error("expected the request to be refused");
}

describe("hostAllowed", () => {
  it("matches exact names and wildcard siblings only", () => {
    expect(hostAllowed("store.example.com", ALLOW)).toBe(true);
    expect(hostAllowed("STORE.example.com", ALLOW)).toBe(true);
    expect(hostAllowed("uk.store.example.com", ALLOW)).toBe(true);
    expect(hostAllowed("a.b.store.example.com", ALLOW)).toBe(true);
    expect(hostAllowed("example.com", ALLOW)).toBe(false);
    expect(hostAllowed("evilstore.example.com", ALLOW)).toBe(false);
    expect(hostAllowed("store.example.com.evil.org", ALLOW)).toBe(false);
    expect(hostAllowed("xstore.example.com", ["*.store.example.com"])).toBe(
      false,
    );
    expect(hostAllowed(".store.example.com", ["*.store.example.com"])).toBe(
      false,
    );
    expect(hostAllowed("store.example.com", ["*.store.example.com"])).toBe(
      false,
    );
  });
});

describe("isPrivateAddress", () => {
  it.each([
    "0.0.0.0",
    "10.1.2.3",
    "127.0.0.1",
    "100.64.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "198.18.0.1",
    "224.0.0.1",
    "::",
    "::1",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "not an address",
    // IPv6 forms that carry an IPv4 address or a local scope.
    "64:ff9b::a00:1", // NAT64 to 10.0.0.1
    "64:ff9b::7f00:1",
    "64:ff9b::169.254.169.254",
    "2002:a00:1::", // 6to4
    "2002:c000:204::1",
    "::7f00:1", // IPv4-compatible
    "::127.0.0.1",
    "::10.0.0.1",
    "::ffff:0:7f00:1", // IPv4-translated
    "::ffff:0:10.0.0.1",
    "fec0::1", // site-local
    "2001:0:4136:e378:8000:63bf:3fff:fdd2", // Teredo
    "100::1", // discard-only
    "4000::1", // outside 2000::/3
    "fe80::1%eth0",
    "::ffff:169.254.169.254",
    "1:2:3:4:5:6:7:8:9",
  ])("refuses %s", (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each([
    "203.0.113.5",
    "93.184.216.34",
    "172.32.0.1",
    "2001:db8::1",
    "::ffff:203.0.113.5",
    "64:ff9b::cb00:7105", // NAT64 to 203.0.113.5
    "2606:4700:4700::1111",
    "2a00:1450:4009:81f::200e",
  ])("accepts %s", (address) => {
    expect(isPrivateAddress(address)).toBe(false);
  });
});

describe("assertFetchable: addresses refused before any request", () => {
  it.each<[string, string, SafeFetchReason]>([
    ["plain http", "http://store.example.com/ok", "scheme"],
    ["another scheme", "ftp://store.example.com/ok", "scheme"],
    ["a data URL", "data:text/html,hi", "scheme"],
    ["another host", "https://evil.example.org/ok", "host"],
    ["a look-alike suffix", "https://store.example.com.evil.org/ok", "host"],
    ["a look-alike prefix", "https://evilstore.example.com/ok", "host"],
    ["IPv4 literal", "https://192.0.2.10/ok", "ip_literal"],
    ["IPv4 literal in decimal", "https://3221225994/ok", "ip_literal"],
    ["IPv4 literal in hex", "https://0xc000020a/ok", "ip_literal"],
    ["loopback literal", "https://127.0.0.1/ok", "ip_literal"],
    ["IPv6 literal", "https://[::1]/ok", "ip_literal"],
    ["user-info", "https://user:pw@store.example.com/ok", "user_info"],
    ["a user name alone", "https://user@store.example.com/ok", "user_info"],
    ["a port", "https://store.example.com:8443/ok", "port"],
    ["not a URL", "store.example.com/ok", "invalid_url"],
  ])("%s", async (_label, url, reason) => {
    const transport = localTransport();
    expect(
      await refusal(safeFetch(url, { ...options, fetch: transport.fetch })),
    ).toBe(reason);
    expect(transport.calls).toHaveLength(0);
    expect(() => assertFetchable(url, ALLOW)).toThrow(SafeFetchError);
  });

  it("accepts the default https port written out", () => {
    expect(
      assertFetchable("https://store.example.com:443/ok", ALLOW).port,
    ).toBe("");
  });
});

describe("safeFetch against a local server", () => {
  it("returns the body, status and content type", async () => {
    const transport = localTransport();
    const result = await safeFetch("https://uk.store.example.com/ok", {
      ...options,
      fetch: transport.fetch,
    });
    expect(result).toMatchObject({
      status: 200,
      body: "<p>héllo</p>",
      url: "https://uk.store.example.com/ok",
      redirects: 0,
    });
    expect(result.contentType).toContain("text/html");
  });

  it("returns a non-success status to the caller instead of throwing", async () => {
    const result = await safeFetch("https://store.example.com/missing", {
      ...options,
      fetch: localTransport().fetch,
    });
    expect(result.status).toBe(404);
    expect(result.body).toBe("nope");
  });

  it("sends a plain User-Agent and no cookies or credentials", async () => {
    const transport = localTransport();
    seen.length = 0;
    await safeFetch("https://store.example.com/ok", {
      ...options,
      fetch: transport.fetch,
    });
    const init = transport.calls[0]?.init;
    expect(init?.redirect).toBe("manual");
    expect(init?.credentials).toBe("omit");
    const sent = seen.at(-1)?.headers ?? {};
    expect(sent["user-agent"]).toBe(USER_AGENT);
    expect(USER_AGENT).toMatch(/^Bindex\/\d+\.\d+\.\d+/);
    expect(sent.cookie).toBeUndefined();
    expect(sent.authorization).toBeUndefined();
    expect(sent.referer).toBeUndefined();
  });

  it("follows redirects within the allow-list, absolute and relative", async () => {
    const absolute = await safeFetch("https://store.example.com/to-ok", {
      ...options,
      fetch: localTransport().fetch,
    });
    expect(absolute).toMatchObject({
      status: 200,
      redirects: 1,
      url: "https://uk.store.example.com/ok",
    });
    const relative = await safeFetch("https://store.example.com/to-relative", {
      ...options,
      fetch: localTransport().fetch,
    });
    expect(relative).toMatchObject({
      status: 200,
      redirects: 1,
      url: "https://store.example.com/ok",
    });
  });

  it("follows exactly three redirects and refuses the fourth", async () => {
    expect(MAX_REDIRECTS).toBe(3);
    const three = await safeFetch("https://store.example.com/hop1", {
      ...options,
      fetch: localTransport().fetch,
    });
    expect(three).toMatchObject({ status: 200, redirects: 3 });
    const transport = localTransport();
    expect(
      await refusal(
        safeFetch("https://store.example.com/loop", {
          ...options,
          fetch: transport.fetch,
        }),
      ),
    ).toBe("redirects");
    expect(transport.calls).toHaveLength(MAX_REDIRECTS + 1);
  });

  it.each<[string, string, SafeFetchReason]>([
    ["leaves the allow-list", "/to-evil", "host"],
    ["downgrades to http", "/to-http", "scheme"],
    ["points at an IPv4 address", "/to-ip", "ip_literal"],
    ["points at an IPv6 address", "/to-ipv6", "ip_literal"],
    ["adds a port", "/to-port", "port"],
    ["adds user-info", "/to-userinfo", "user_info"],
    ["has no destination", "/to-nowhere", "network"],
  ])("refuses a redirect that %s, without following it", async (_label, path, reason) => {
    const transport = localTransport();
    expect(
      await refusal(
        safeFetch(`https://store.example.com${path}`, {
          ...options,
          fetch: transport.fetch,
        }),
      ),
    ).toBe(reason);
    expect(transport.calls).toHaveLength(1);
  });

  it("refuses a body whose Content-Length is over the limit before reading it", async () => {
    expect(
      await refusal(
        safeFetch("https://store.example.com/declared-big", {
          ...options,
          maxBytes: 1024,
          fetch: localTransport().fetch,
        }),
      ),
    ).toBe("too_large");
  });

  it("cuts off a streamed body that never ends once it passes the limit", async () => {
    const started = Date.now();
    expect(
      await refusal(
        safeFetch("https://store.example.com/streamed-big", {
          ...options,
          maxBytes: 200 * 1024,
          timeoutMs: 5000,
          fetch: localTransport().fetch,
        }),
      ),
    ).toBe("too_large");
    expect(Date.now() - started).toBeLessThan(4000);
  });

  it("times out on a body that trickles forever", async () => {
    const started = Date.now();
    expect(
      await refusal(
        safeFetch("https://store.example.com/slow-body", {
          ...options,
          timeoutMs: 400,
          fetch: localTransport().fetch,
        }),
      ),
    ).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it("times out on a server that is slow to answer", async () => {
    expect(
      await refusal(
        safeFetch("https://store.example.com/slow-headers", {
          ...options,
          timeoutMs: 300,
          fetch: localTransport().fetch,
        }),
      ),
    ).toBe("timeout");
  });

  it("times out even when the transport ignores the abort signal", async () => {
    const hang: FetchLike = () => new Promise<Response>(() => {});
    expect(
      await refusal(
        safeFetch("https://store.example.com/x", {
          ...options,
          timeoutMs: 100,
          fetch: hang,
        }),
      ),
    ).toBe("timeout");
  });

  it("reports a transport failure as a network error", async () => {
    const broken: FetchLike = () =>
      Promise.reject(new TypeError("fetch failed"));
    expect(
      await refusal(
        safeFetch("https://store.example.com/x", { ...options, fetch: broken }),
      ),
    ).toBe("network");
  });
});

describe("safeFetch address check", () => {
  it("refuses a host that resolves to a private address", async () => {
    const transport = localTransport();
    const lookup = vi.fn(async () => [{ address: "10.0.0.5", family: 4 }]);
    expect(
      await refusal(
        safeFetch("https://store.example.com/ok", {
          ...options,
          fetch: transport.fetch,
          lookup,
        }),
      ),
    ).toBe("private_address");
    expect(transport.calls).toHaveLength(0);
  });

  it("refuses when any one of several answers is private", async () => {
    const lookup = async () => [
      { address: "203.0.113.5", family: 4 },
      { address: "::ffff:127.0.0.1", family: 6 },
    ];
    expect(
      await refusal(
        safeFetch("https://store.example.com/ok", {
          ...options,
          fetch: localTransport().fetch,
          lookup,
        }),
      ),
    ).toBe("private_address");
  });

  it("checks each redirect hop's host as well", async () => {
    const lookup = vi.fn(async (host: string) => [
      {
        address:
          host === "uk.store.example.com" ? "192.168.0.9" : "203.0.113.5",
        family: 4,
      },
    ]);
    expect(
      await refusal(
        safeFetch("https://store.example.com/to-ok", {
          ...options,
          fetch: localTransport().fetch,
          lookup,
        }),
      ),
    ).toBe("private_address");
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("goes ahead when every answer is public", async () => {
    const lookup = async () => [{ address: "203.0.113.5", family: 4 }];
    const result = await safeFetch("https://store.example.com/ok", {
      ...options,
      fetch: localTransport().fetch,
      lookup,
    });
    expect(result.status).toBe(200);
  });

  it("reports a failed lookup as a network error", async () => {
    const lookup = async () => {
      throw new Error("ENOTFOUND");
    };
    expect(
      await refusal(
        safeFetch("https://store.example.com/ok", {
          ...options,
          fetch: localTransport().fetch,
          lookup,
        }),
      ),
    ).toBe("network");
  });
});

describe("the connection is pinned to the checked address", () => {
  const resolverOf = (...addresses: string[]) =>
    vi.fn(async () =>
      addresses.map((address) => ({
        address,
        family: address.includes(":") ? 6 : 4,
      })),
    );

  function lookupResult(
    lookup: ReturnType<typeof pinnedLookup>,
    options: { all?: boolean } = {},
  ) {
    return new Promise<{
      error: Error | null;
      address: unknown;
      family?: number;
    }>((resolve) => {
      lookup("store.example.com", options, (error, address, family) =>
        resolve({ error, address, family }),
      );
    });
  }

  it("hands the socket only the addresses it checked, in either call shape", async () => {
    const lookup = pinnedLookup(resolverOf("203.0.113.5"));
    expect(await lookupResult(lookup)).toEqual({
      error: null,
      address: "203.0.113.5",
      family: 4,
    });
    expect(await lookupResult(lookup, { all: true })).toEqual({
      error: null,
      address: [{ address: "203.0.113.5", family: 4 }],
      family: undefined,
    });
  });

  it.each([
    "127.0.0.1",
    "169.254.169.254",
    "64:ff9b::a00:1",
    "::ffff:127.0.0.1",
  ])("refuses to connect when the name answers %s", async (address) => {
    const refusals: SafeFetchError[] = [];
    const lookup = pinnedLookup(resolverOf(address), (e) => refusals.push(e));
    const { error } = await lookupResult(lookup);
    expect(error).toBeInstanceOf(SafeFetchError);
    expect((error as SafeFetchError).reason).toBe("private_address");
    expect(refusals).toHaveLength(1);
  });

  it("is consulted for the connection itself, so a name that rebinds after an earlier answer is refused", async () => {
    // First answer public, second (the one the connection would use) private.
    const resolve = vi
      .fn()
      .mockResolvedValueOnce([{ address: "203.0.113.5", family: 4 }])
      .mockResolvedValue([{ address: "127.0.0.1", family: 4 }]);
    const sawRequests: string[] = [];
    const fakeRequest = ((
      _url: unknown,
      opts: { lookup: ReturnType<typeof pinnedLookup> },
    ) => {
      const listeners: Record<string, (e: Error) => void> = {};
      const req = {
        on(name: string, fn: (e: Error) => void) {
          listeners[name] = fn;
          return req;
        },
        end() {
          sawRequests.push("end");
          // The socket would call lookup once, here.
          opts.lookup("store.example.com", {}, (error) => {
            if (error) listeners.error?.(new Error("socket destroyed"));
          });
        },
      };
      return req;
    }) as never;
    const pinned = createPinnedFetch(resolve, fakeRequest);
    // The first answer is spent on something else, as a pre-check would.
    await resolve("store.example.com");
    await expect(
      pinned("https://store.example.com/ok", { method: "GET" }),
    ).rejects.toMatchObject({ reason: "private_address" });
  });

  it("turns a node:https response into a streaming Response without following redirects", async () => {
    const { request } = await import("node:http");
    // A request function that talks to the local server, standing in for node:https.
    const viaLocal = ((_url: unknown, opts: object, cb: never) =>
      request(
        `http://127.0.0.1:${port}/to-ok`,
        { ...opts, lookup: undefined },
        cb,
      )) as never;
    const pinned = createPinnedFetch(resolverOf("203.0.113.5"), viaLocal);
    const response = await pinned("https://store.example.com/to-ok", {
      method: "GET",
      headers: { "User-Agent": "test" },
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://uk.store.example.com/ok",
    );
    const ok = createPinnedFetch(resolverOf("203.0.113.5"), ((
      _u: unknown,
      opts: object,
      cb: never,
    ) =>
      request(
        `http://127.0.0.1:${port}/ok`,
        { ...opts, lookup: undefined },
        cb,
      )) as never);
    const page = await ok("https://store.example.com/ok", { method: "GET" });
    expect(page.status).toBe(200);
    expect(await page.text()).toBe("<p>héllo</p>");
  });

  it("safeFetch with the default transport refuses a name that resolves to loopback, before any request", async () => {
    expect(
      await refusal(
        safeFetch("https://store.example.com/ok", {
          ...options,
          lookup: resolverOf("127.0.0.1"),
        }),
      ),
    ).toBe("private_address");
  });
});
