import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sessions } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { getSetting } from "@/server/services/settings";
import { TEAM } from "../../../test/helpers/access";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeUser } from "../../../test/helpers/factories";
import {
  ACCESS_ENV,
  accessRow,
  networkRow,
  OPEN_HOST,
  writeSignInRow,
} from "../../../test/helpers/sign-in";
import { createSession } from "./sessions";
import { runSignInStartup, startSignInStartup } from "./sign-in-startup";

const t = setupTestDb();
beforeEach(async () => {
  await resetData(t.db);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const NONE: Record<string, string | undefined> = {};
const sessionCount = async () =>
  (await t.db.select({ id: sessions.id }).from(sessions)).length;

function lines() {
  const out: string[] = [];
  return { out, write: (line: string) => void out.push(line) };
}

describe("runSignInStartup", () => {
  it("S1: no variable, no row: nothing logged", async () => {
    await makeUser(t.db);
    const log = lines();
    await runSignInStartup(t.db, { source: NONE, write: log.write });
    expect(log.out).toEqual([]);
  });

  it("S2: no variable, row valid for the one account: the off line for its mode", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id, [OPEN_HOST, "192.0.2.10"]));
    const home = lines();
    await runSignInStartup(t.db, { source: NONE, write: home.write });
    expect(home.out).toEqual([
      `[bindex] Sign-in is off for a home network: anything that can reach Bindex and names ${OPEN_HOST}, 192.0.2.10 can see and change everything in it without a password. Turn it on in Settings > Account, or run: docker compose exec app node dist/cli.cjs sign-in on`,
    ]);

    await writeSignInRow(t.db, accessRow(user.id));
    const access = lines();
    await runSignInStartup(t.db, { source: ACCESS_ENV, write: access.write });
    expect(access.out).toEqual([
      `[bindex] Sign-in is off behind Cloudflare Access (${TEAM}): a browser with a valid Access token at ${OPEN_HOST} can see and change everything in Bindex without a password. Turn it on in Settings > Account, or run: docker compose exec app node dist/cli.cjs sign-in on`,
    ]);
    expect(await getSetting(t.db, "signInOff")).toBeDefined();
  });

  it("S3: variable set, row present: row deleted, every session revoked, the forced line", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    await createSession(t.db, user.id);
    await createSession(t.db, user.id);
    const log = lines();
    await runSignInStartup(t.db, {
      source: { BINDEX_SIGN_IN: "always" },
      write: log.write,
    });
    expect(await getSetting(t.db, "signInOff")).toBeUndefined();
    expect(await sessionCount()).toBe(0);
    expect(log.out).toEqual([
      "[bindex] BINDEX_SIGN_IN is set, so sign-in is on again and every browser was signed out (2).",
    ]);
  });

  it("S3: an unparsable leftover row is deleted too", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, { since: 5 });
    await createSession(t.db, user.id);
    const log = lines();
    await runSignInStartup(t.db, {
      source: { BINDEX_SIGN_IN: "1" },
      write: log.write,
    });
    expect(await sessionCount()).toBe(0);
    expect(log.out).toHaveLength(1);
  });

  it("S4: variable set, no row: nothing changed, nothing logged", async () => {
    const user = await makeUser(t.db);
    await createSession(t.db, user.id);
    const log = lines();
    await runSignInStartup(t.db, {
      source: { BINDEX_SIGN_IN: "always" },
      write: log.write,
    });
    expect(await sessionCount()).toBe(1);
    expect(log.out).toEqual([]);
  });

  it("S7: a valid row that no longer matches the Access variables: the mismatch line, and nothing deleted", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    const log = lines();
    await runSignInStartup(t.db, { source: ACCESS_ENV, write: log.write });
    expect(log.out).toEqual([
      "[bindex] Sign-in was turned off, but the Cloudflare Access settings have changed since, so nothing opens without a password. Turn sign-in on in Settings > Account, or run: docker compose exec app node dist/cli.cjs sign-in on",
    ]);
    expect(await getSetting(t.db, "signInOff")).toBeDefined();
  });

  it("with no address the off line says 'no address'", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id, []));
    const log = lines();
    await runSignInStartup(t.db, { source: NONE, write: log.write });
    expect(log.out[0]).toContain("names no address can see");
  });

  it("throws when the database does not answer and a row would have to be cleared", async () => {
    const broken = {
      transaction: async () => {
        throw new Error("down");
      },
    } as unknown as Database;
    await expect(
      runSignInStartup(broken, {
        source: { BINDEX_SIGN_IN: "1" },
        write: () => {},
      }),
    ).rejects.toThrow("down");
  });

  it("with no variable, a database that does not answer is logged by the state read and is no failure to retry", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      select: () => {
        throw new Error(
          "connect failed for postgres://bindex:hunter2secret@192.0.2.10:5432/bindex",
        );
      },
    } as unknown as Database;
    const log = lines();
    await runSignInStartup(broken, { source: NONE, write: log.write });
    expect(log.out).toEqual([]);
    const logged = error.mock.calls.flat().join("\n");
    expect(logged).toContain("Could not read the sign-in setting");
    expect(logged).not.toContain("hunter2secret");
    expect(logged).toContain("postgres://***@192.0.2.10");
  });
});

describe("what the start-up task logs about a failure", () => {
  it("is the first line of the error and of its cause, with no parameter", async () => {
    const broken = {
      transaction: async () => {
        throw new Error(
          'Failed query: delete from "app_settings" where "key" = $1\nparams: signInOff,Mozilla/5.0 (X11)',
          { cause: new Error("permission denied for table app_settings") },
        );
      },
    } as unknown as Database;
    const log = lines();
    const stop = await startSignInStartup(broken, {
      source: { BINDEX_SIGN_IN: "always" },
      write: log.write,
      intervalMs: 3_600_000,
    });
    stop();
    expect(log.out).toEqual([
      '[bindex] Could not apply the sign-in setting at start-up, trying again in a minute: Failed query: delete from "app_settings" where "key" = $1: permission denied for table app_settings',
    ]);
  });
});

describe("startSignInStartup", () => {
  it("S6: the database refuses the first attempt and answers the second: the retry line, then a minute later the row is deleted and sessions revoked", async () => {
    vi.useFakeTimers();
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    await createSession(t.db, user.id);

    let failures = 1;
    const flaky = new Proxy(t.db, {
      get(target, property, receiver) {
        if (property === "transaction" && failures > 0) {
          return async () => {
            failures -= 1;
            throw new Error("the database is starting");
          };
        }
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }) as Database;

    const log = lines();
    const stop = await startSignInStartup(flaky, {
      source: { BINDEX_SIGN_IN: "always" },
      write: log.write,
    });
    expect(log.out).toEqual([
      "[bindex] Could not apply the sign-in setting at start-up, trying again in a minute: the database is starting",
    ]);
    expect(await getSetting(t.db, "signInOff")).toBeDefined();
    expect(await sessionCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(60_000);
    await vi.waitFor(async () => {
      expect(await getSetting(t.db, "signInOff")).toBeUndefined();
    });
    expect(await sessionCount()).toBe(0);
    expect(log.out.at(-1)).toBe(
      "[bindex] BINDEX_SIGN_IN is set, so sign-in is on again and every browser was signed out (1).",
    );

    // It stopped retrying: a later tick does nothing more.
    const before = log.out.length;
    await vi.advanceTimersByTimeAsync(180_000);
    expect(log.out).toHaveLength(before);
    stop();
  });

  it("never throws, and never runs two attempts at once", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    let running = 0;
    let peak = 0;
    let attempts = 0;
    const slow = {
      transaction: async () => {
        attempts += 1;
        running += 1;
        peak = Math.max(peak, running);
        await new Promise((resolve) => setTimeout(resolve, 150_000));
        running -= 1;
        throw new Error("still down");
      },
    } as unknown as Database;
    const log = lines();
    const started = startSignInStartup(slow, {
      source: { BINDEX_SIGN_IN: "1" },
      write: log.write,
      intervalMs: 60_000,
    });
    await vi.advanceTimersByTimeAsync(150_000);
    const stop = await started;
    await vi.advanceTimersByTimeAsync(600_000);
    expect(peak).toBe(1);
    expect(attempts).toBeGreaterThan(1);
    expect(
      log.out.every((line) => line.includes("trying again in a minute")),
    ).toBe(true);
    stop();
  });

  it("does not leave a timer behind after a first attempt that works", async () => {
    vi.useFakeTimers();
    const interval = vi.spyOn(globalThis, "setInterval");
    await makeUser(t.db);
    const stop = await startSignInStartup(t.db, {
      source: NONE,
      write: () => {},
    });
    expect(interval).not.toHaveBeenCalled();
    stop();
  });
});
