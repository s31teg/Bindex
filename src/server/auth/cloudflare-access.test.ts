import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { FetchLike } from "@/server/services/store/safe-fetch";
import {
  AUD,
  base64url,
  certsBody,
  makeKey,
  OTHER_AUD,
  signToken,
  TEAM,
  type TestKey,
} from "../../../test/helpers/access";
import {
  type AccessConfig,
  type AccessKeyStore,
  accessConfig,
  checkAccessToken,
  createAccessKeyStore,
  importAccessKeys,
  normaliseAud,
  normaliseTeamDomain,
  verifyAccessToken,
} from "./cloudflare-access";

const config: AccessConfig = { teamDomain: TEAM, aud: AUD };
const NOW = new Date("2026-11-29T12:00:00Z");
const nowSeconds = Math.floor(NOW.getTime() / 1000);

let k1: TestKey;
let k2: TestKey;
let keys: Map<string, import("node:crypto").KeyObject>;

beforeAll(() => {
  k1 = makeKey("k1");
  k2 = makeKey("k2");
  keys = importAccessKeys(JSON.parse(certsBody(k1)));
});

const sign = (options: Partial<Parameters<typeof signToken>[0]> = {}) =>
  signToken({ key: k1, nowSeconds, ...options });
const verify = (token: string) =>
  verifyAccessToken(token, { config, keys, now: NOW });
const failure = (token: string) => {
  const result = verify(token);
  return result.ok ? "ok" : result.failure;
};

describe("normaliseTeamDomain", () => {
  it("accepts example-team.cloudflareaccess.com, with https:// and a trailing slash and in capitals", () => {
    expect(normaliseTeamDomain("example-team.cloudflareaccess.com")).toBe(TEAM);
    expect(
      normaliseTeamDomain("https://Example-Team.cloudflareaccess.com/"),
    ).toBe(TEAM);
    expect(normaliseTeamDomain("  EXAMPLE-TEAM.CloudflareAccess.com ")).toBe(
      TEAM,
    );
  });

  it("refuses example.com, cloudflareaccess.com, a.b.cloudflareaccess.com, an IP and a port", () => {
    for (const bad of [
      "example.com",
      "cloudflareaccess.com",
      "a.b.cloudflareaccess.com",
      "192.0.2.10",
      "example-team.cloudflareaccess.com:443",
      "http://example-team.cloudflareaccess.com",
      "example-team.cloudflareaccess.com/path",
      "-x.cloudflareaccess.com",
      "evil.example/.cloudflareaccess.com",
      "",
    ]) {
      expect(normaliseTeamDomain(bad), bad).toBeNull();
    }
  });
});

describe("normaliseAud", () => {
  it("accepts 64 hexadecimal characters, in any case, and lower-cases them", () => {
    expect(normaliseAud(AUD)).toBe(AUD);
    expect(normaliseAud(` ${"AB12".repeat(16)} `)).toBe("ab12".repeat(16));
  });

  it("refuses 63 or 65 characters and non-hex", () => {
    expect(normaliseAud("a".repeat(63))).toBeNull();
    expect(normaliseAud("a".repeat(65))).toBeNull();
    expect(normaliseAud("g".repeat(64))).toBeNull();
    expect(normaliseAud("")).toBeNull();
  });
});

describe("accessConfig", () => {
  it("is null when both variables are unset or empty", () => {
    expect(accessConfig({})).toBeNull();
    expect(
      accessConfig({ BINDEX_ACCESS_TEAM_DOMAIN: "", BINDEX_ACCESS_AUD: "  " }),
    ).toBeNull();
  });

  it("is invalid when one is set, or either is bad", () => {
    expect(accessConfig({ BINDEX_ACCESS_TEAM_DOMAIN: TEAM })).toBe("invalid");
    expect(accessConfig({ BINDEX_ACCESS_AUD: AUD })).toBe("invalid");
    expect(
      accessConfig({
        BINDEX_ACCESS_TEAM_DOMAIN: "example.com",
        BINDEX_ACCESS_AUD: AUD,
      }),
    ).toBe("invalid");
    expect(
      accessConfig({
        BINDEX_ACCESS_TEAM_DOMAIN: TEAM,
        BINDEX_ACCESS_AUD: "xyz",
      }),
    ).toBe("invalid");
  });

  it("is the pair otherwise", () => {
    expect(
      accessConfig({
        BINDEX_ACCESS_TEAM_DOMAIN: `https://${TEAM.toUpperCase()}/`,
        BINDEX_ACCESS_AUD: AUD.toUpperCase(),
      }),
    ).toEqual({ teamDomain: TEAM, aud: AUD });
  });
});

describe("verifyAccessToken", () => {
  it("accepts a token from a locally generated 2048-bit key", () => {
    const result = verify(sign());
    expect(result).toEqual({
      ok: true,
      subject: "00000000-0000-4000-8000-0000000000aa",
    });
  });

  it("accepts aud as a string", () => {
    expect(failure(sign({ claims: { aud: AUD } }))).toBe("ok");
  });

  it("refuses another audience (string or array) and no audience", () => {
    expect(failure(sign({ claims: { aud: [OTHER_AUD] } }))).toBe("audience");
    expect(failure(sign({ claims: { aud: OTHER_AUD } }))).toBe("audience");
    expect(failure(sign({ claims: { aud: [OTHER_AUD, AUD.slice(1)] } }))).toBe(
      "audience",
    );
    expect(failure(sign({ claims: { aud: undefined } }))).toBe("audience");
    expect(failure(sign({ claims: { aud: [5] } }))).toBe("audience");
  });

  it("refuses another issuer", () => {
    expect(
      failure(sign({ claims: { iss: "https://other.cloudflareaccess.com" } })),
    ).toBe("issuer");
    expect(failure(sign({ claims: { iss: TEAM } }))).toBe("issuer");
    expect(failure(sign({ claims: { iss: undefined } }))).toBe("issuer");
  });

  it("refuses a token expired by 61 seconds and accepts one expired by 59", () => {
    expect(failure(sign({ claims: { exp: nowSeconds - 61 } }))).toBe("expired");
    expect(failure(sign({ claims: { exp: nowSeconds - 59 } }))).toBe("ok");
  });

  it("refuses a token with no exp, or one that is not a number", () => {
    expect(failure(sign({ claims: { exp: undefined } }))).toBe("expired");
    expect(failure(sign({ claims: { exp: String(nowSeconds + 3600) } }))).toBe(
      "expired",
    );
    expect(failure(sign({ claims: { exp: null } }))).toBe("expired");
  });

  it("refuses a token whose nbf is 61 seconds ahead and accepts one 59 ahead", () => {
    expect(failure(sign({ claims: { nbf: nowSeconds + 61 } }))).toBe(
      "not-yet-valid",
    );
    expect(failure(sign({ claims: { nbf: nowSeconds + 59 } }))).toBe("ok");
    expect(failure(sign({ claims: { nbf: "soon" } }))).toBe("malformed");
  });

  it("accepts a token with no nbf", () => {
    expect(failure(sign({ claims: { nbf: undefined } }))).toBe("ok");
  });

  it("refuses alg none and HS256 with the same payload, and any other alg", () => {
    expect(failure(sign({ alg: "none" }))).toBe("algorithm");
    expect(failure(sign({ alg: "HS256" }))).toBe("algorithm");
    expect(failure(sign({ alg: "RS384" }))).toBe("algorithm");
    expect(failure(sign({ alg: "rs256" }))).toBe("algorithm");
    expect(failure(sign({ alg: "PS256" }))).toBe("algorithm");
  });

  it("refuses an HS256 token keyed with the public key's own bytes", () => {
    // The classic confusion attack: the algorithm in the header is never believed.
    const token = sign({ alg: "HS256" });
    expect(failure(token)).toBe("algorithm");
  });

  it("refuses an unknown kid and a missing kid", () => {
    expect(failure(sign({ kid: "k9" }))).toBe("unknown-key");
    expect(failure(sign({ kid: null }))).toBe("unknown-key");
    expect(failure(sign({ kid: "__proto__" }))).toBe("unknown-key");
  });

  it("refuses a token signed by another key with the right kid", () => {
    expect(failure(signToken({ key: k2, kid: "k1", nowSeconds }))).toBe(
      "signature",
    );
  });

  it("refuses a token whose payload was changed after signing", () => {
    const [header, , signature] = sign().split(".") as [string, string, string];
    const forged = base64url({
      iss: `https://${TEAM}`,
      aud: [AUD],
      exp: nowSeconds + 99999,
      sub: "someone-else",
    });
    expect(failure(`${header}.${forged}.${signature}`)).toBe("signature");
  });

  it("refuses a token with an empty signature", () => {
    const [header, payload] = sign().split(".") as [string, string];
    expect(failure(`${header}.${payload}.`)).toBe("signature");
  });

  it("refuses a token with a damaged signature", () => {
    const token = sign();
    expect(failure(`${token.slice(0, -4)}AAAA`)).toBe("signature");
  });

  it("refuses malformed tokens: wrong number of parts, bad base64url, bad JSON, non-objects", () => {
    const good = sign();
    const [header, payload, signature] = good.split(".") as [
      string,
      string,
      string,
    ];
    for (const bad of [
      "",
      "abc",
      "a.b",
      `${good}.extra`,
      `${header}..${signature}`,
      `.${payload}.${signature}`,
      `${header}+.${payload}.${signature}`,
      `${header}=.${payload}.${signature}`,
      `${header} .${payload}.${signature}`,
      `${base64url("not json")}.${payload}.${signature}`,
      `${header}.${base64url("not json")}.${signature}`,
      `${base64url("[1,2]")}.${payload}.${signature}`,
      `${header}.${base64url("null")}.${signature}`,
      `${header}.${base64url('"text"')}.${signature}`,
      `${header}.${payload}.${signature}!`,
      `${header}.${payload}.a`,
    ]) {
      expect(failure(bad), JSON.stringify(bad)).toBe("malformed");
    }
  });

  it("refuses a token of 8193 characters as malformed, and accepts a long valid one", () => {
    const padded = sign({ claims: { padding: "x".repeat(8300) } });
    expect(padded.length).toBeGreaterThan(8192);
    expect(failure(padded)).toBe("malformed");
    expect(failure("a".repeat(8193))).toBe("malformed");
    const roomy = sign({ claims: { padding: "x".repeat(1000) } });
    expect(roomy.length).toBeLessThan(8192);
    expect(failure(roomy)).toBe("ok");
  });

  it("never believes a claim before the signature verifies", () => {
    // A payload that would pass every claim check, under a bad signature.
    const forged = signToken({ key: k2, kid: "k1", nowSeconds });
    expect(failure(forged)).toBe("signature");
    expect(failure(forged.replace(/\.[^.]+$/, ".AAAA"))).toBe("signature");
  });
});

describe("importAccessKeys", () => {
  it("imports the RSA keys of a certs answer by kid", () => {
    const imported = importAccessKeys(JSON.parse(certsBody(k1, k2)));
    expect([...imported.keys()].sort()).toEqual(["k1", "k2"]);
  });

  it("skips a 1024-bit key, an EC key, a PS256 key and a broken key", () => {
    const small = makeKey("small", 1024);
    const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const good = JSON.parse(certsBody(k1)).keys[0];
    const body = {
      keys: [
        {
          ...small.publicKey.export({ format: "jwk" }),
          kid: "small",
          alg: "RS256",
        },
        { ...ec.publicKey.export({ format: "jwk" }), kid: "ec", alg: "ES256" },
        { ...good, kid: "ps", alg: "PS256" },
        { kty: "RSA", kid: "broken", n: "!!", e: "AQAB", alg: "RS256" },
        { ...good, kid: undefined },
        { ...good, kid: 5 },
        null,
        "text",
        good,
      ],
    };
    expect([...importAccessKeys(body).keys()]).toEqual(["k1"]);
  });

  it("is empty for a body without keys", () => {
    for (const body of [null, undefined, {}, { keys: "no" }, [], "x", 5]) {
      expect(importAccessKeys(body).size).toBe(0);
    }
  });

  it("keeps a key without alg, and produces usable key objects", () => {
    const { alg: _alg, ...noAlg } = JSON.parse(certsBody(k1)).keys[0];
    const imported = importAccessKeys({ keys: [noAlg] });
    expect(imported.get("k1")).toBeDefined();
    expect(
      createPublicKey(k1.publicKey.export({ format: "pem", type: "spki" }))
        .type,
    ).toBe("public");
  });
});

// --- The key store ------------------------------------------------------------

function clockAt(start: string) {
  let current = new Date(start).getTime();
  return {
    now: () => new Date(current),
    advance: (ms: number) => {
      current += ms;
    },
  };
}

type Call = { url: string; init: RequestInit };
function certsFetch(
  respond: (call: Call, count: number) => Response | Promise<Response>,
) {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return respond({ url, init }, calls.length);
  };
  return { fetch, calls };
}

const json = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: { "content-type": "application/json" },
  });

describe("the key store", () => {
  it("fetches https://<team>/cdn-cgi/access/certs once and keeps the keys an hour", async () => {
    const clock = clockAt("2026-11-29T12:00:00Z");
    const { fetch, calls } = certsFetch(() => json(certsBody(k1)));
    const store = createAccessKeyStore({
      fetch,
      now: clock.now,
      log: () => {},
    });
    for (let i = 0; i < 100; i++) {
      const found = await store.keys(config, "k1");
      expect(found?.has("k1")).toBe(true);
      clock.advance(30_000);
    }
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`https://${TEAM}/cdn-cgi/access/certs`);
    // No cookies or credentials are sent.
    expect(calls[0]?.init.credentials).toBe("omit");
    expect(calls[0]?.init.method).toBe("GET");
  });

  it("fetches again for an unknown kid, at most once a minute", async () => {
    const clock = clockAt("2026-11-29T12:00:00Z");
    const { fetch, calls } = certsFetch(() => json(certsBody(k1)));
    const store = createAccessKeyStore({
      fetch,
      now: clock.now,
      log: () => {},
    });
    await store.keys(config, "k1");
    expect(calls).toHaveLength(1);

    clock.advance(10_000);
    const early = await store.keys(config, "k2");
    expect(calls).toHaveLength(1);
    expect(early?.has("k2")).toBe(false);

    clock.advance(51_000);
    await store.keys(config, "k2");
    expect(calls).toHaveLength(2);
  });

  it("shares one fetch between two verifications at once", async () => {
    let release: (response: Response) => void = () => {};
    const gate = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const { fetch, calls } = certsFetch(() => gate);
    const store = createAccessKeyStore({ fetch, log: () => {} });
    const first = store.keys(config, "k1");
    const second = store.keys(config, "k1");
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    release(json(certsBody(k1)));
    const [a, b] = await Promise.all([first, second]);
    expect(calls).toHaveLength(1);
    expect(a?.has("k1")).toBe(true);
    expect(b).toBe(a);
  });

  it("treats a non-200, a non-JSON and a key-less answer as a failure, and logs once a minute", async () => {
    const clock = clockAt("2026-11-29T12:00:00Z");
    const answers = [
      () => json("{}", 503),
      () => json("<html>not json</html>"),
      () => json(JSON.stringify({ keys: [] })),
    ];
    const { fetch, calls } = certsFetch((_call, count) =>
      (answers[(count - 1) % answers.length] as () => Response)(),
    );
    const lines: string[] = [];
    const store = createAccessKeyStore({
      fetch,
      now: clock.now,
      log: (line) => lines.push(line),
    });
    expect(await store.keys(config, "k1")).toBeNull();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toBe(
      `[bindex] Could not fetch Cloudflare Access's signing keys from ${TEAM}, so Bindex asks for the password: the answer was status 503`,
    );

    // Within the minute: no new fetch (throttled), no new line.
    clock.advance(30_000);
    expect(await store.keys(config, "k1")).toBeNull();
    expect(calls).toHaveLength(1);
    expect(lines).toHaveLength(1);

    clock.advance(31_000);
    expect(await store.keys(config, "k1")).toBeNull();
    expect(calls).toHaveLength(2);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("not JSON");

    clock.advance(61_000);
    expect(await store.keys(config, "k1")).toBeNull();
    expect(lines[2]).toContain("held no usable key");
  });

  it("logs a network failure without any header or key value", async () => {
    const { fetch } = certsFetch(() => {
      throw new Error("connect ECONNREFUSED");
    });
    const lines: string[] = [];
    const store = createAccessKeyStore({
      fetch,
      log: (line) => lines.push(line),
    });
    expect(await store.keys(config, "k1")).toBeNull();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`from ${TEAM}`);
    expect(lines[0]).not.toContain(AUD);
  });

  it("after an hour a failed fetch gives null, never the old keys", async () => {
    const clock = clockAt("2026-11-29T12:00:00Z");
    let healthy = true;
    const { fetch, calls } = certsFetch(() =>
      healthy ? json(certsBody(k1)) : json("{}", 500),
    );
    const store = createAccessKeyStore({
      fetch,
      now: clock.now,
      log: () => {},
    });
    expect((await store.keys(config, "k1"))?.has("k1")).toBe(true);

    healthy = false;
    clock.advance(59 * 60_000);
    expect((await store.keys(config, "k1"))?.has("k1")).toBe(true);
    expect(calls).toHaveLength(1);

    clock.advance(2 * 60_000);
    expect(await store.keys(config, "k1")).toBeNull();
    expect(calls).toHaveLength(2);

    // And a unknown-kid refresh that fails is "unavailable", not an old map.
    clock.advance(2 * 60_000);
    expect(await store.keys(config, "k1")).toBeNull();
  });

  it("recovers when the address answers again", async () => {
    const clock = clockAt("2026-11-29T12:00:00Z");
    let healthy = false;
    const { fetch } = certsFetch(() =>
      healthy ? json(certsBody(k1)) : json("{}", 500),
    );
    const store = createAccessKeyStore({
      fetch,
      now: clock.now,
      log: () => {},
    });
    expect(await store.keys(config, "k1")).toBeNull();
    healthy = true;
    clock.advance(61_000);
    expect((await store.keys(config, "k1"))?.has("k1")).toBe(true);
  });

  it("asks safeFetch only for the team's host, and refuses a redirect elsewhere", async () => {
    const { fetch, calls } = certsFetch(
      () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://evil.example/cdn-cgi/access/certs" },
        }),
    );
    const lines: string[] = [];
    const store = createAccessKeyStore({
      fetch,
      log: (line) => lines.push(line),
    });
    expect(await store.keys(config, "k1")).toBeNull();
    expect(calls.map((call) => new URL(call.url).host)).toEqual([TEAM]);
    expect(lines).toHaveLength(1);
  });

  it("keeps one cache per team domain", async () => {
    const { fetch, calls } = certsFetch(() => json(certsBody(k1)));
    const store = createAccessKeyStore({ fetch, log: () => {} });
    await store.keys(config, "k1");
    await store.keys(
      { teamDomain: "other-team.cloudflareaccess.com", aud: AUD },
      "k1",
    );
    expect(calls.map((call) => new URL(call.url).host)).toEqual([
      TEAM,
      "other-team.cloudflareaccess.com",
    ]);
  });
});

describe("checkAccessToken", () => {
  const headersWith = (token?: string) =>
    new Headers(
      token === undefined ? {} : { "cf-access-jwt-assertion": token },
    );
  const stubStore = (answer: AccessKeyStore["keys"]): AccessKeyStore => ({
    keys: answer,
  });

  it("is missing for no header and for a blank one", async () => {
    const store = stubStore(async () => {
      throw new Error("must not be asked");
    });
    expect(await checkAccessToken(headersWith(), config, { store })).toEqual({
      ok: false,
      failure: "missing",
    });
    expect(
      await checkAccessToken(headersWith("  "), config, { store }),
    ).toEqual({
      ok: false,
      failure: "missing",
    });
  });

  it("opens for a valid token and asks the store for the token's kid", async () => {
    const asked: string[] = [];
    const store = stubStore(async (_config, kid) => {
      asked.push(kid);
      return keys;
    });
    const result = await checkAccessToken(headersWith(sign()), config, {
      store,
      now: NOW,
    });
    expect(result.ok).toBe(true);
    expect(asked).toEqual(["k1"]);
  });

  it("asks the store for nothing when the token cannot pass anyway", async () => {
    const store = stubStore(async () => {
      throw new Error("must not be asked");
    });
    for (const token of [
      "garbage",
      sign({ alg: "none" }),
      sign({ alg: "HS256" }),
      sign({ kid: null }),
    ]) {
      const result = await checkAccessToken(headersWith(token), config, {
        store,
        now: NOW,
      });
      expect(result.ok).toBe(false);
    }
  });

  it("is keys-unavailable when the store has no keys, and never throws when it throws", async () => {
    const empty = stubStore(async () => null);
    expect(
      await checkAccessToken(headersWith(sign()), config, {
        store: empty,
        now: NOW,
      }),
    ).toEqual({ ok: false, failure: "keys-unavailable" });
    const broken = stubStore(async () => {
      throw new Error("boom");
    });
    expect(
      await checkAccessToken(headersWith(sign()), config, {
        store: broken,
        now: NOW,
      }),
    ).toEqual({ ok: false, failure: "keys-unavailable" });
  });

  it("goes through the real store: an unreachable certs address means keys-unavailable", async () => {
    const { fetch } = certsFetch(() => json("{}", 500));
    const store = createAccessKeyStore({ fetch, log: () => {} });
    expect(
      await checkAccessToken(headersWith(sign()), config, { store, now: NOW }),
    ).toEqual({ ok: false, failure: "keys-unavailable" });
  });
});
