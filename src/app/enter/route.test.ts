import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE_NAME } from "@/lib/auth-paths";
import { createAccessKeyStore } from "@/server/auth/cloudflare-access";
import { createSession, validateSession } from "@/server/auth/sessions";
import { appSettings as appSettingsTable, sessions } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import type { FetchLike } from "@/server/services/store/safe-fetch";
import {
  AUD,
  certsBody,
  makeKey,
  OTHER_AUD,
  signToken,
  TEAM,
  type TestKey,
} from "../../../test/helpers/access";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeUser } from "../../../test/helpers/factories";
import {
  accessRow,
  networkRow,
  OPEN_HOST,
  writeSignInRow,
} from "../../../test/helpers/sign-in";

// `connection()` only works inside a Next.js request; NextResponse is real.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

import * as route from "./route";
import { GET, HEAD } from "./route";

const t = setupTestDb();
let ownerId: string;

beforeEach(async () => {
  await resetData(t.db);
  holder.db = t.db as Database;
  ownerId = (await makeUser(t.db)).id;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete (globalThis as { __bindexAccessKeyStore?: unknown })
    .__bindexAccessKeyStore;
});

const sessionCount = async () =>
  (await t.db.select({ id: sessions.id }).from(sessions)).length;

type Result = {
  status: number;
  location: string | null;
  cookies: string[];
  body: string;
  headers: Headers;
};

async function enter(
  headers: Record<string, string> = {},
  query = "?next=%2FI%2FABC",
  method: "GET" | "HEAD" = "GET",
): Promise<Result> {
  const request = new Request(`http://${OPEN_HOST}/enter${query}`, {
    method,
    headers: { host: OPEN_HOST, ...headers },
  });
  const response = await (method === "GET" ? GET : HEAD)(request);
  return {
    status: response.status,
    location: response.headers.get("location"),
    cookies: response.headers.getSetCookie(),
    body: await response.text(),
    headers: response.headers,
  };
}

const sessionCookie = (result: Result) =>
  result.cookies.filter((cookie) =>
    cookie.startsWith(`${SESSION_COOKIE_NAME}=`),
  );

const LOGIN = "/login?next=%2FI%2FABC&entered=0";
const CHECK = "/enter?next=%2FI%2FABC&back=1";

/** Asserts the answer sent the browser to sign in, and made no session. */
async function expectSignInNeeded(result: Result, location = LOGIN) {
  expect(result.status).toBe(303);
  expect(result.location).toBe(location);
  expect(result.cookies).toEqual([]);
  expect(await sessionCount()).toBe(0);
}

async function expectOpened(result: Result, location = CHECK) {
  expect(result.status).toBe(303);
  expect(result.location).toBe(location);
  expect(sessionCookie(result)).toHaveLength(1);
  expect(await sessionCount()).toBe(1);
}

describe("E1: GET /enter with no cookie and no Sec-Fetch headers", () => {
  it("N: sends to /login, no row", async () => {
    await expectSignInNeeded(await enter());
  });

  it("O: 303 to the page with a session cookie (HttpOnly, SameSite=lax, 90 days, no Secure), one row", async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
    const result = await enter();
    await expectOpened(result);
    const cookie = sessionCookie(result)[0] as string;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Max-Age=7776000/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/Secure/i);
    const token = /^bindex_session=([^;]+)/.exec(cookie)?.[1];
    expect((await validateSession(t.db, token))?.user.id).toBe(ownerId);
  });

  it("F: forced with a valid row present: sends to /login, no row", async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
    vi.stubEnv("BINDEX_SIGN_IN", "always");
    await expectSignInNeeded(await enter());
  });

  it("F: forced with any non-empty value, even one that is no valid setting", async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
    vi.stubEnv("BINDEX_SIGN_IN", "never");
    await expectSignInNeeded(await enter());
  });

  it("U: unclaimed with a leftover row: sends to /login, no row", async () => {
    await resetData(t.db);
    await writeSignInRow(t.db, networkRow(ownerId));
    await expectSignInNeeded(await enter());
  });
});

describe("E2: X-Forwarded-Proto https", () => {
  it("O: the cookie has Secure", async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
    const result = await enter({ "x-forwarded-proto": "https" });
    await expectOpened(result);
    expect(sessionCookie(result)[0]).toMatch(/Secure/i);
  });

  it("N and F: as E1", async () => {
    await expectSignInNeeded(await enter({ "x-forwarded-proto": "https" }));
    await writeSignInRow(t.db, networkRow(ownerId));
    vi.stubEnv("BINDEX_SIGN_IN", "always");
    await expectSignInNeeded(await enter({ "x-forwarded-proto": "https" }));
  });
});

describe("the address list (E3 to E8)", () => {
  beforeEach(async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
  });

  it("E3: a Host not on the list is refused", async () => {
    await expectSignInNeeded(await enter({ host: "evil.example" }));
  });

  it("E4: a listed Host with X-Forwarded-Host evil.example is refused", async () => {
    await expectSignInNeeded(
      await enter({ "x-forwarded-host": "evil.example" }),
    );
  });

  it("E5: Host evil.example with a listed X-Forwarded-Host is refused", async () => {
    await expectSignInNeeded(
      await enter({ host: "evil.example", "x-forwarded-host": OPEN_HOST }),
    );
  });

  it("E6: X-Forwarded-Host '<listed>, evil.example' is refused", async () => {
    await expectSignInNeeded(
      await enter({ "x-forwarded-host": `${OPEN_HOST}, evil.example` }),
    );
  });

  it("E7: localhost, 127.0.0.1, [::1] and the label host are refused when not listed (nothing is automatic)", async () => {
    for (const host of [
      "localhost",
      "localhost:3060",
      "127.0.0.1:3060",
      "[::1]:3060",
    ]) {
      await expectSignInNeeded(await enter({ host }));
    }
  });

  it("E7: the same names open once the owner lists them", async () => {
    await writeSignInRow(
      t.db,
      networkRow(ownerId, [OPEN_HOST, "127.0.0.1", "localhost"]),
    );
    await expectOpened(await enter({ host: "127.0.0.1:3060" }));
  });

  it("E8: a listed name in upper case, with a trailing dot and a port, opens", async () => {
    await expectOpened(
      await enter({ host: `${OPEN_HOST.toUpperCase()}.:3060` }),
    );
  });

  it("E23 (M1 pinned): straight to the port, Host a listed name, no Cf-Ray, no token: it opens, because on a home network the list does not keep out anything that can reach the port", async () => {
    await expectOpened(await enter({ host: OPEN_HOST }));
  });
});

describe("Cloudflare on a home network (E9, E10)", () => {
  beforeEach(async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
  });

  it("E9: Cf-Ray without an Access header is refused", async () => {
    await expectSignInNeeded(await enter({ "cf-ray": "abc123-LHR" }));
  });

  it("E10: Cf-Ray and Cf-Access-Jwt-Assertion is refused too", async () => {
    await expectSignInNeeded(
      await enter({ "cf-ray": "abc123-LHR", "cf-access-jwt-assertion": "y" }),
    );
  });

  it("a fake Access header alone proves nothing", async () => {
    await expectOpened(await enter({ "cf-access-jwt-assertion": "y" }));
  });
});

describe("the Sec-Fetch rule (E11 to E14)", () => {
  beforeEach(async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
  });

  it("E11: cross-site no-cors is 403 with the sentence, and no row", async () => {
    const result = await enter({
      "sec-fetch-site": "cross-site",
      "sec-fetch-mode": "no-cors",
    });
    expect(result.status).toBe(403);
    expect(result.body).toBe("Bindex opens only as a page of its own.");
    expect(result.headers.get("content-type")).toBe(
      "text/plain; charset=utf-8",
    );
    expect(result.cookies).toEqual([]);
    expect(await sessionCount()).toBe(0);
  });

  it("E12: same-site cors is 403, no row", async () => {
    const result = await enter({
      "sec-fetch-site": "same-site",
      "sec-fetch-mode": "cors",
    });
    expect(result.status).toBe(403);
    expect(await sessionCount()).toBe(0);
  });

  it("E13: cross-site navigate (the return from Cloudflare Access) opens", async () => {
    await expectOpened(
      await enter({
        "sec-fetch-site": "cross-site",
        "sec-fetch-mode": "navigate",
      }),
    );
  });

  it("E14: same-origin cors with RSC: 1 (a client-side navigation) opens", async () => {
    await expectOpened(
      await enter({
        "sec-fetch-site": "same-origin",
        "sec-fetch-mode": "cors",
        rsc: "1",
      }),
    );
  });

  it("Sec-Fetch-Site none (typed address, bookmark) opens", async () => {
    await expectOpened(
      await enter({ "sec-fetch-site": "none", "sec-fetch-mode": "navigate" }),
    );
  });

  it("a refused fetch tells nobody whether sign-in is off: an address that would not open goes to /login first", async () => {
    const result = await enter({
      host: "evil.example",
      "sec-fetch-site": "cross-site",
      "sec-fetch-mode": "no-cors",
    });
    expect(result.status).toBe(303);
  });

  it("E11 in N and F: sent to /login, never the 403", async () => {
    await t.db.delete(sessions);
    vi.stubEnv("BINDEX_SIGN_IN", "always");
    const forced = await enter({
      "sec-fetch-site": "cross-site",
      "sec-fetch-mode": "no-cors",
    });
    await expectSignInNeeded(forced);
  });
});

describe("E15, E16: methods", () => {
  it("E15: HEAD answers 303 to /login in every state and makes no row", async () => {
    for (const state of ["needed", "off", "forced"]) {
      await resetData(t.db);
      ownerId = (await makeUser(t.db)).id;
      if (state !== "needed") await writeSignInRow(t.db, networkRow(ownerId));
      if (state === "forced") vi.stubEnv("BINDEX_SIGN_IN", "always");
      const result = await enter({}, "?next=%2FI%2FABC", "HEAD");
      expect(result.status, state).toBe(303);
      expect(result.location).toBe(LOGIN);
      expect(result.headers.get("cache-control")).toBe("no-store");
      expect(result.cookies).toEqual([]);
      expect(await sessionCount()).toBe(0);
      vi.unstubAllEnvs();
    }
  });

  it("E16: only GET and HEAD are exported, so Next answers 405 to POST", () => {
    expect(Object.keys(route).sort()).toEqual(["GET", "HEAD"]);
  });
});

describe("cookies (E17 to E19)", () => {
  beforeEach(async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
  });

  it("E17: a live session cookie goes to next with no Set-Cookie and no new row", async () => {
    const live = await createSession(t.db, ownerId);
    const result = await enter({
      cookie: `${SESSION_COOKIE_NAME}=${live.token}`,
    });
    expect(result.status).toBe(303);
    expect(result.location).toBe("/I/ABC");
    expect(result.cookies).toEqual([]);
    expect(await sessionCount()).toBe(1);
  });

  it("E18: a plausible dead cookie (43 x A) gets one new row and a new cookie", async () => {
    const result = await enter({
      cookie: `${SESSION_COOKIE_NAME}=${"A".repeat(43)}`,
    });
    await expectOpened(result);
  });

  it("E19: a garbage cookie: the last bindex_session Set-Cookie of the answer is the new token", async () => {
    const result = await enter({ cookie: `${SESSION_COOKIE_NAME}=garbage!!` });
    await expectOpened(result);
    const last = sessionCookie(result).at(-1) as string;
    const token = /^bindex_session=([^;]+)/.exec(last)?.[1];
    expect((await validateSession(t.db, token))?.user.id).toBe(ownerId);
  });
});

describe("E20: next", () => {
  it("an off-site or looping next becomes /", async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
    for (const next of [
      "https://evil.example",
      "//evil.example",
      "/login",
      "/enter",
      "/enter?next=%2F",
      "/setup",
    ]) {
      await t.db.delete(sessions);
      const result = await enter({}, `?next=${encodeURIComponent(next)}`);
      expect(result.location, next).toBe("/enter?next=%2F&back=1");
      expect(sessionCookie(result), next).toHaveLength(1);
    }
  });

  it("N: sends to /login with next=%2F for the same values", async () => {
    for (const next of ["https://evil.example", "//evil.example", "/enter"]) {
      const result = await enter({}, `?next=${encodeURIComponent(next)}`);
      expect(result.location, next).toBe("/login?next=%2F&entered=0");
    }
    expect((await enter({}, "")).location).toBe("/login?next=%2F&entered=0");
    expect(await sessionCount()).toBe(0);
  });

  it("keeps a safe path and query", async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
    const result = await enter(
      {},
      `?next=${encodeURIComponent("/inventory?q=m3")}`,
    );
    expect(result.location).toBe(
      `/enter?next=${encodeURIComponent("/inventory?q=m3")}&back=1`,
    );
  });
});

describe("E21: the row names another owner", () => {
  it("is as needed", async () => {
    await writeSignInRow(
      t.db,
      networkRow("00000000-0000-4000-8000-000000000001"),
    );
    await expectSignInNeeded(await enter());
  });
});

describe("E22: every answer carries Cache-Control: no-store", () => {
  it("opened, refused, forbidden, forced and HEAD alike", async () => {
    const answers: Result[] = [];
    answers.push(await enter());
    await writeSignInRow(t.db, networkRow(ownerId));
    answers.push(await enter());
    answers.push(await enter({ host: "evil.example" }));
    answers.push(
      await enter({
        "sec-fetch-site": "cross-site",
        "sec-fetch-mode": "no-cors",
      }),
    );
    answers.push(await enter({}, "", "HEAD"));
    vi.stubEnv("BINDEX_SIGN_IN", "always");
    answers.push(await enter());
    for (const answer of answers) {
      expect(answer.headers.get("cache-control")).toBe("no-store");
    }
  });
});

describe("E24: no bindex_device cookie", () => {
  it("an answer that sets bindex_session never sets bindex_device", async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
    const result = await enter();
    expect(sessionCookie(result)).toHaveLength(1);
    expect(
      result.cookies.some((cookie) => cookie.startsWith("bindex_device")),
    ).toBe(false);
  });
});

describe("E25: the state cannot be read", () => {
  it("sends to /login, in every state, and makes no row", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    holder.db = {
      select: () => {
        throw new Error("the database is down");
      },
      transaction: async () => {
        throw new Error("the database is down");
      },
    };
    const result = await enter();
    expect(result.status).toBe(303);
    expect(result.location).toBe(LOGIN);
    expect(result.cookies).toEqual([]);
  });

  it("a failure after the decision (the transaction) also ends in /login", async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
    vi.spyOn(console, "error").mockImplementation(() => {});
    holder.db = new Proxy(t.db, {
      get(target, property, receiver) {
        if (property === "transaction") {
          return async () => {
            throw new Error("deadlock detected");
          };
        }
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const result = await enter();
    expect(result.location).toBe(LOGIN);
    expect(result.cookies).toEqual([]);
    expect(await sessionCount()).toBe(0);
  });
});

const BACK = "?next=%2FI%2FABC&back=1";
const tokenOf = (result: Result) =>
  /^bindex_session=([^;]+)/.exec(sessionCookie(result)[0] ?? "")?.[1] ?? "";

describe("the check that the browser kept the cookie (back=1)", () => {
  beforeEach(async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
  });

  it("a client that keeps cookies ends at next, with exactly one session row after the two requests", async () => {
    const first = await enter();
    expect(first.status).toBe(303);
    expect(first.location).toBe(CHECK);
    expect(sessionCookie(first)).toHaveLength(1);
    const second = await enter(
      { cookie: `${SESSION_COOKIE_NAME}=${tokenOf(first)}` },
      BACK,
    );
    expect(second.status).toBe(303);
    expect(second.location).toBe("/I/ABC");
    expect(second.cookies).toEqual([]);
    expect(second.headers.get("cache-control")).toBe("no-store");
    expect(await sessionCount()).toBe(1);
  });

  it("a client that drops the cookie ends on /login with the marker, after one row, and the chain stops", async () => {
    const first = await enter();
    expect(first.location).toBe(CHECK);
    const second = await enter({}, BACK);
    expect(second.status).toBe(303);
    expect(second.location).toBe(LOGIN);
    expect(second.cookies).toEqual([]);
    expect(second.headers.get("cache-control")).toBe("no-store");
    expect(await sessionCount()).toBe(1);
  });

  it("back=1 without a cookie goes to /login with the marker and adds no row", async () => {
    await expectSignInNeeded(await enter({}, BACK));
  });

  it("back=1 with a cookie that is not a live session likewise: a plausible dead one, a garbage one, a revoked one", async () => {
    await expectSignInNeeded(
      await enter({ cookie: `${SESSION_COOKIE_NAME}=${"A".repeat(43)}` }, BACK),
    );
    await expectSignInNeeded(
      await enter({ cookie: `${SESSION_COOKIE_NAME}=garbage!!` }, BACK),
    );
    const revoked = await createSession(t.db, ownerId);
    await t.db.delete(sessions);
    await expectSignInNeeded(
      await enter({ cookie: `${SESSION_COOKIE_NAME}=${revoked.token}` }, BACK),
    );
  });

  it("back=1 while sign-in is needed goes to /login with the marker", async () => {
    await t.db.delete(appSettingsTable);
    await expectSignInNeeded(await enter({}, BACK));
    await writeSignInRow(t.db, networkRow(ownerId));
    vi.stubEnv("BINDEX_SIGN_IN", "always");
    await expectSignInNeeded(await enter({}, BACK));
    vi.unstubAllEnvs();
    await expectSignInNeeded(await enter({ host: "evil.example" }, BACK));
  });

  it("back=1 keeps the order of the steps: the decision, then the Sec-Fetch rule, then the cookie", async () => {
    const forbidden = {
      "sec-fetch-site": "cross-site",
      "sec-fetch-mode": "no-cors",
    };
    const refused = await enter(forbidden, BACK);
    expect(refused.status).toBe(403);
    expect(await sessionCount()).toBe(0);
    // A live cookie on a forbidden fetch is still the 403, not next.
    const live = await createSession(t.db, ownerId);
    const withCookie = await enter(
      { ...forbidden, cookie: `${SESSION_COOKIE_NAME}=${live.token}` },
      BACK,
    );
    expect(withCookie.status).toBe(403);
    // The decision comes first: an address that does not open is sent to /login.
    const unlisted = await enter({ ...forbidden, host: "evil.example" }, BACK);
    expect(unlisted.status).toBe(303);
    expect(unlisted.location).toBe(LOGIN);
  });

  it("a value other than 1 is treated as no back: a session is started and the answer checks again", async () => {
    for (const value of ["2", "", "true", "01", "1 ", "yes"]) {
      await t.db.delete(sessions);
      const result = await enter(
        {},
        `?next=%2FI%2FABC&back=${encodeURIComponent(value)}`,
      );
      expect(result.location, JSON.stringify(value)).toBe(CHECK);
      expect(sessionCookie(result), JSON.stringify(value)).toHaveLength(1);
      expect(await sessionCount(), JSON.stringify(value)).toBe(1);
    }
  });

  it("a repeated back uses the first value", async () => {
    const first = await enter({}, "?next=%2FI%2FABC&back=1&back=0");
    expect(first.location).toBe(LOGIN);
    const second = await enter({}, "?next=%2FI%2FABC&back=0&back=1");
    expect(second.location).toBe(CHECK);
  });

  it("next is still made safe on the back=1 request", async () => {
    const live = await createSession(t.db, ownerId);
    const cookie = `${SESSION_COOKIE_NAME}=${live.token}`;
    for (const next of ["https://evil.example", "//evil.example", "/enter"]) {
      const query = `?next=${encodeURIComponent(next)}&back=1`;
      expect((await enter({ cookie }, query)).location, next).toBe("/");
      expect((await enter({}, query)).location, next).toBe(
        "/login?next=%2F&entered=0",
      );
    }
  });

  it("a first visit with an unsafe next checks again at /", async () => {
    const result = await enter({}, "?next=https%3A%2F%2Fevil.example");
    expect(result.location).toBe("/enter?next=%2F&back=1");
  });

  it("the Location of a back=1 answer never leads to /enter, so two requests are the most a browser makes", async () => {
    const answers = [
      await enter({}, BACK),
      await enter({ cookie: `${SESSION_COOKIE_NAME}=${"A".repeat(43)}` }, BACK),
      await enter({ host: "evil.example" }, BACK),
    ];
    for (const answer of answers) {
      expect(answer.location).toMatch(/^\/login\?/);
      expect(answer.location).toMatch(/&entered=0$/);
    }
  });
});

describe("a failure after the decision never sends the browser back to /enter", () => {
  beforeEach(async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
  });

  it("a createSession that throws gives a Location that carries the marker, and logs why without a parameter", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    holder.db = new Proxy(t.db, {
      get(target, property, receiver) {
        if (property === "transaction") {
          return (work: (tx: unknown) => Promise<unknown>) =>
            target.transaction((tx) =>
              work(
                new Proxy(tx, {
                  get(inner, name, innerReceiver) {
                    if (name === "insert") {
                      return () => {
                        throw new Error(
                          'Failed query: insert into "sessions" ("id", "user_id", "token_hash", "user_agent") values (default, $1, $2, $3)\nparams: 0f0f,deadbeefhash,Mozilla/5.0 (X11)',
                          {
                            cause: new Error(
                              "permission denied for table sessions",
                            ),
                          },
                        );
                      };
                    }
                    const value = Reflect.get(inner, name, innerReceiver);
                    return typeof value === "function"
                      ? value.bind(inner)
                      : value;
                  },
                }),
              ),
            );
        }
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const result = await enter({ "user-agent": "Mozilla/5.0 (X11)" });
    expect(result.status).toBe(303);
    expect(result.location).toBe(LOGIN);
    expect(result.location).not.toMatch(/^\/enter/);
    expect(result.cookies).toEqual([]);
    expect(await sessionCount()).toBe(0);
    const line = log.mock.calls.flat().join(" ");
    expect(line).toContain("permission denied for table sessions");
    expect(line).not.toContain("params");
    expect(line).not.toContain("deadbeefhash");
    expect(line).not.toContain("Mozilla");
  });

  it("a session that could not be created (nothing returned) goes to /login with the marker", async () => {
    holder.db = new Proxy(t.db, {
      get(target, property, receiver) {
        if (property === "transaction") return async () => null;
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const result = await enter();
    expect(result.location).toBe(LOGIN);
    expect(result.cookies).toEqual([]);
  });

  it("HEAD carries the marker", async () => {
    const result = await enter({}, "?next=%2FI%2FABC", "HEAD");
    expect(result.location).toBe(LOGIN);
  });
});

describe("E26: a home-network row while the Access variables are set (mismatch)", () => {
  it("sends to /login, no row", async () => {
    await writeSignInRow(t.db, networkRow(ownerId));
    vi.stubEnv("BINDEX_ACCESS_TEAM_DOMAIN", TEAM);
    vi.stubEnv("BINDEX_ACCESS_AUD", AUD);
    await expectSignInNeeded(await enter({ "cf-access-jwt-assertion": "x" }));
  });
});

// --- Behind Cloudflare Access ------------------------------------------------

describe("EA: off behind Cloudflare Access", () => {
  let k1: TestKey;
  let k2: TestKey;
  let certsCalls: number;
  let certs: () => Response;

  const fetchCerts: FetchLike = async () => {
    certsCalls += 1;
    return certs();
  };
  const withStore = (now?: () => Date) => {
    const store = createAccessKeyStore({
      fetch: fetchCerts,
      now,
      log: () => {},
    });
    (
      globalThis as { __bindexAccessKeyStore?: unknown }
    ).__bindexAccessKeyStore = store;
    return store;
  };
  const token = (options: Partial<Parameters<typeof signToken>[0]> = {}) =>
    signToken({ key: k1, ...options });
  const viaAccess = (jwt: string, extra: Record<string, string> = {}) =>
    enter({ "cf-ray": "abc123-LHR", "cf-access-jwt-assertion": jwt, ...extra });

  beforeEach(async () => {
    k1 ??= makeKey("k1");
    k2 ??= makeKey("k2");
    certsCalls = 0;
    certs = () =>
      new Response(certsBody(k1), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    vi.stubEnv("BINDEX_ACCESS_TEAM_DOMAIN", TEAM);
    vi.stubEnv("BINDEX_ACCESS_AUD", AUD);
    await writeSignInRow(t.db, accessRow(ownerId));
    withStore();
  });

  it("EA1: the listed Host, Cf-Ray and a valid token: 303 and a cookie, one row", async () => {
    await expectOpened(await viaAccess(token()));
  });

  it("EA2: the listed Host and no Cf-Access-Jwt-Assertion (a device at Bindex's port): sends to /login, no row, no fetch", async () => {
    await expectSignInNeeded(await enter());
    await expectSignInNeeded(await enter({ "cf-ray": "abc" }));
    expect(certsCalls).toBe(0);
  });

  it("EA3: a forged token is refused", async () => {
    await expectSignInNeeded(await viaAccess("forged"));
    await expectSignInNeeded(await viaAccess("a.b.c"));
  });

  it("EA4: a valid token for audience B is refused", async () => {
    await expectSignInNeeded(
      await viaAccess(token({ claims: { aud: [OTHER_AUD] } })),
    );
  });

  it("EA5: another issuer is refused", async () => {
    await expectSignInNeeded(
      await viaAccess(
        token({ claims: { iss: "https://other.cloudflareaccess.com" } }),
      ),
    );
  });

  it("EA6: exp 61 seconds ago is refused, 59 seconds ago opens", async () => {
    // The clock stands still for this test. On a busy machine a second can
    // pass between signing a token and the check, and "59 seconds ago" is
    // then 60: one second from the edge leaves no room for a real clock.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const now = Math.floor(Date.now() / 1000);
      await expectSignInNeeded(
        await viaAccess(token({ claims: { exp: now - 61 } })),
      );
      await expectOpened(await viaAccess(token({ claims: { exp: now - 59 } })));
    } finally {
      vi.useRealTimers();
    }
  });

  it("EA7: alg none or HS256 with the same payload is refused", async () => {
    await expectSignInNeeded(await viaAccess(token({ alg: "none" })));
    await expectSignInNeeded(await viaAccess(token({ alg: "HS256" })));
  });

  it("EA8: signed by another key with kid k1 is refused", async () => {
    await expectSignInNeeded(
      await viaAccess(signToken({ key: k2, kid: "k1" })),
    );
  });

  it("EA9: kid k2 while the certs answer holds k1 only: refused after one fetch (the unknown key); a failing fetch is refused with one log line", async () => {
    const lines: string[] = [];
    const store = createAccessKeyStore({
      fetch: fetchCerts,
      log: (line) => lines.push(line),
    });
    (
      globalThis as { __bindexAccessKeyStore?: unknown }
    ).__bindexAccessKeyStore = store;
    await expectSignInNeeded(await viaAccess(signToken({ key: k2 })));
    expect(certsCalls).toBe(1);
    expect(lines).toEqual([]);

    // A new store whose address does not answer.
    certsCalls = 0;
    certs = () => new Response("nope", { status: 503 });
    const failing = createAccessKeyStore({
      fetch: fetchCerts,
      log: (line) => lines.push(line),
    });
    (
      globalThis as { __bindexAccessKeyStore?: unknown }
    ).__bindexAccessKeyStore = failing;
    await expectSignInNeeded(await viaAccess(token()));
    await expectSignInNeeded(await viaAccess(token()));
    expect(certsCalls).toBe(1);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`Cloudflare Access's signing keys from ${TEAM}`);
  });

  it("EA10: a valid token at Host evil.example is refused", async () => {
    await expectSignInNeeded(
      await viaAccess(token(), { host: "evil.example" }),
    );
  });

  it("EA11: a valid token with no Cf-Ray opens (the token decides; Cf-Ray proves nothing)", async () => {
    await expectOpened(await enter({ "cf-access-jwt-assertion": token() }));
  });

  it("EA12: variables removed since turn-off, or a changed team or audience: refused, and no fetch", async () => {
    vi.unstubAllEnvs();
    await expectSignInNeeded(await viaAccess(token()));
    vi.stubEnv("BINDEX_ACCESS_TEAM_DOMAIN", TEAM);
    vi.stubEnv("BINDEX_ACCESS_AUD", OTHER_AUD);
    await expectSignInNeeded(
      await viaAccess(token({ claims: { aud: [OTHER_AUD] } })),
    );
    vi.stubEnv("BINDEX_ACCESS_AUD", AUD);
    vi.stubEnv("BINDEX_ACCESS_TEAM_DOMAIN", "other-team.cloudflareaccess.com");
    await expectSignInNeeded(await viaAccess(token()));
    expect(certsCalls).toBe(0);
  });

  it("EA13: 100 /enter requests with valid tokens make one certs fetch", async () => {
    const jwt = token();
    for (let i = 0; i < 100; i++) {
      const result = await viaAccess(jwt);
      expect(result.status).toBe(303);
    }
    expect(certsCalls).toBe(1);
    expect(await sessionCount()).toBe(100);
  });

  it("EA14: keys older than an hour and the fetch fails: refused", async () => {
    let clock = Date.now();
    withStore(() => new Date(clock));
    await expectOpened(await viaAccess(token()));
    expect(certsCalls).toBe(1);
    await t.db.delete(sessions);

    certs = () => new Response("down", { status: 500 });
    clock += 61 * 60_000;
    await expectSignInNeeded(await viaAccess(token()));
    expect(certsCalls).toBe(2);
  });

  it("an Access row is never opened by a token on a path with the Access variables unset", async () => {
    vi.unstubAllEnvs();
    withStore();
    await expectSignInNeeded(await viaAccess(token()));
  });

  it("needed, forced and unclaimed answer as N whatever the token", async () => {
    vi.stubEnv("BINDEX_SIGN_IN", "always");
    await expectSignInNeeded(await viaAccess(token()));
    vi.unstubAllEnvs();
    await t.db.delete(sessions);
    await resetData(t.db);
    ownerId = (await makeUser(t.db)).id;
    vi.stubEnv("BINDEX_ACCESS_TEAM_DOMAIN", TEAM);
    vi.stubEnv("BINDEX_ACCESS_AUD", AUD);
    await expectSignInNeeded(await viaAccess(token()));
    expect(certsCalls).toBe(0);
  });
});
