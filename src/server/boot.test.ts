import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetData, setupTestDb } from "../../test/helpers/db";
import { makeUser } from "../../test/helpers/factories";
import { ensureSetupCode } from "./auth/setup";
import { hashToken } from "./auth/tokens";
import {
  boot,
  registerStartupTask,
  resetBootFlag,
  startupTaskNames,
} from "./boot";
import { appSettings } from "./db/schema";
import { getSetting } from "./services/settings";

const t = setupTestDb();

const VALID_ENV = {
  DATABASE_URL: "postgres://bindex:hunter2secret@192.0.2.10:5432/bindex",
};

function capture() {
  const chunks: string[] = [];
  return { write: (text: string) => void chunks.push(text), chunks };
}

beforeEach(async () => {
  await resetData(t.db);
  resetBootFlag();
});

afterEach(() => {
  vi.restoreAllMocks();
  resetBootFlag();
});

describe("boot", () => {
  it("on a fresh instance prints a setup banner and stores only the hash", async () => {
    const out = capture();
    const result = await boot({
      source: VALID_ENV,
      db: t.db,
      write: out.write,
      watchSetupCode: false,
    });
    expect(result).toEqual({ status: "done", setupRequired: true });
    const text = out.chunks.join("");
    const printed = /([0-9A-Z]{4}-[0-9A-Z]{4})/.exec(text)?.[1];
    expect(printed).toBeDefined();
    const stored = await getSetting(t.db, "setupCode");
    expect(stored?.hash).toBe(hashToken((printed ?? "").replace("-", "")));
    expect(text).not.toContain(stored?.hash ?? "x");
  });

  it("prints no banner and leaves no code once an account exists", async () => {
    await makeUser(t.db);
    const out = capture();
    const result = await boot({
      source: VALID_ENV,
      db: t.db,
      write: out.write,
      watchSetupCode: false,
    });
    expect(result).toEqual({ status: "done", setupRequired: false });
    expect(out.chunks).toEqual([]);
    expect(await getSetting(t.db, "setupCode")).toBeUndefined();
  });

  it("issues a new code on every start, since the old plaintext is gone", async () => {
    const first = capture();
    await boot({
      source: VALID_ENV,
      db: t.db,
      write: first.write,
      watchSetupCode: false,
    });
    const before = await getSetting(t.db, "setupCode");
    resetBootFlag();
    const second = capture();
    await boot({
      source: VALID_ENV,
      db: t.db,
      write: second.write,
      watchSetupCode: false,
    });
    const after = await getSetting(t.db, "setupCode");
    expect(second.chunks.join("")).not.toBe("");
    expect(after?.hash).not.toBe(before?.hash);
  });

  it("runs only once per process, however often it is called", async () => {
    const out = capture();
    const options = {
      source: VALID_ENV,
      db: t.db,
      write: out.write,
      watchSetupCode: false,
    };
    expect((await boot(options)).status).toBe("done");
    const bannerCount = out.chunks.length;
    expect(await boot(options)).toEqual({ status: "skipped" });
    expect(await boot(options)).toEqual({ status: "skipped" });
    expect(out.chunks).toHaveLength(bannerCount);
  });

  it("logs a clear message for an invalid environment without leaking secrets", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await boot({
      source: {
        DATABASE_URL: "mysql://root:topsecretvalue@192.0.2.10/db",
        LOG_LEVEL: "topsecretvalue",
        ANTHROPIC_API_KEY: "",
      },
      db: t.db,
      watchSetupCode: false,
    });
    expect(result).toEqual({ status: "invalid-env" });
    const logged = error.mock.calls.flat().join("\n");
    expect(logged).toContain("DATABASE_URL");
    expect(logged).toContain("LOG_LEVEL");
    expect(logged).not.toContain("topsecretvalue");
    expect(logged).not.toContain("root:");
    // And it did no database work.
    expect(await getSetting(t.db, "setupCode")).toBeUndefined();
  });

  it("names a missing DATABASE_URL", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await boot({ source: {}, db: t.db })).toEqual({
      status: "invalid-env",
    });
    expect(error.mock.calls.flat().join("\n")).toContain("DATABASE_URL");
  });

  it("does not echo the database password when the setup check fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      select() {
        throw new Error(
          "connect failed for postgres://bindex:hunter2secret@192.0.2.10:5432/bindex",
        );
      },
    };
    const result = await boot({
      source: VALID_ENV,
      db: broken as never,
      watchSetupCode: false,
    });
    expect(result.status).toBe("done");
    const logged = error.mock.calls.flat().join("\n");
    expect(logged).toContain("first-run setup");
    expect(logged).not.toContain("hunter2secret");
  });
});

describe("photo readings at start-up", () => {
  it("marks a reading that was running when the process stopped as interrupted at once", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { createIntake } = await import("./services/intake");
    const { intakes } = await import("./db/schema");
    const { eq } = await import("drizzle-orm");
    const running = await createIntake(t.db);
    const idle = await createIntake(t.db);
    // Started a few seconds ago: far short of the three-minute sweep.
    await t.db
      .update(intakes)
      .set({ extractionStatus: "running", extractionStartedAt: new Date() })
      .where(eq(intakes.id, running.id));
    await boot({ source: VALID_ENV, db: t.db, watchSetupCode: false });
    const row = async (id: string) =>
      (await t.db.select().from(intakes).where(eq(intakes.id, id)))[0];
    expect((await row(running.id))?.extractionStatus).toBe("error");
    expect((await row(running.id))?.extractionError).toMatch(/interrupted/);
    expect((await row(idle.id))?.extractionStatus).toBe("idle");
  });
});

describe("start-up tasks", () => {
  it("run in registration order with the database and validated env, and survive a failing task", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const order: string[] = [];
    registerStartupTask("test-first", async ({ db, env }) => {
      order.push("first");
      expect(db).toBe(t.db);
      expect(env.DATABASE_URL).toBe(VALID_ENV.DATABASE_URL);
    });
    registerStartupTask("test-broken", () => {
      throw new Error("boom");
    });
    registerStartupTask("test-last", () => {
      order.push("last");
    });
    expect(startupTaskNames().slice(-3)).toEqual([
      "test-first",
      "test-broken",
      "test-last",
    ]);

    await boot({
      source: VALID_ENV,
      db: t.db,
      write: () => {},
      watchSetupCode: false,
    });
    expect(order).toEqual(["first", "last"]);
    expect(error.mock.calls.flat().join("\n")).toContain(
      '"test-broken" failed',
    );
  });

  it("registering a name again replaces the task instead of running it twice", async () => {
    let runs = 0;
    registerStartupTask("test-replace", () => {
      runs += 100;
    });
    registerStartupTask("test-replace", () => {
      runs += 1;
    });
    expect(
      startupTaskNames().filter((name) => name === "test-replace"),
    ).toHaveLength(1);
    await boot({
      source: VALID_ENV,
      db: t.db,
      write: () => {},
      watchSetupCode: false,
    });
    expect(runs).toBe(1);
  });
});

describe("setup code watcher", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("issues a fresh banner once the code expires, and stops when an account exists", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    const out = capture();
    await boot({ source: VALID_ENV, db: t.db, write: out.write });
    expect(out.chunks).toHaveLength(1);
    const first = await getSetting(t.db, "setupCode");

    // Database round trips take real time, so each step lets them settle.
    const settle = () => new Promise((done) => setTimeout(done, 300));

    // Move the clock, then let exactly one tick fire (a tick that overlaps
    // a running one is skipped, so many ticks at once would test nothing).
    const tickAt = async (minutes: number) => {
      vi.setSystemTime(new Date(Date.UTC(2030, 0, 1, 0, minutes)));
      await vi.advanceTimersByTimeAsync(60_000);
      await settle();
    };

    // Within the hour nothing new is printed.
    await tickAt(30);
    expect(out.chunks).toHaveLength(1);

    // After expiry a tick issues and prints a new code.
    await tickAt(61);
    expect(out.chunks).toHaveLength(2);
    const second = await getSetting(t.db, "setupCode");
    expect(second?.hash).not.toBe(first?.hash);

    // Once the owner exists the watcher removes the code and goes quiet.
    await makeUser(t.db);
    await tickAt(62);
    expect(await getSetting(t.db, "setupCode")).toBeUndefined();
    await tickAt(200);
    expect(out.chunks).toHaveLength(2);
  });

  /** A database handle that throws on every call while `state.down` is set. */
  function flaky(state: { down: boolean }) {
    return new Proxy(t.db, {
      get(target, prop) {
        const value = Reflect.get(target, prop, target);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          if (state.down)
            throw new Error("connect ECONNREFUSED 192.0.2.10:5432");
          return value.apply(target, args);
        };
      },
    });
  }

  const settle = () => new Promise((done) => setTimeout(done, 300));

  it("keeps trying when the database is down at start-up, and prints a code once it answers", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    // A code left by an earlier process: still unexpired, plaintext unknown.
    await ensureSetupCode(t.db, { write: () => {} });
    const stale = await getSetting(t.db, "setupCode");

    const state = { down: true };
    const out = capture();
    const result = await boot({
      source: VALID_ENV,
      db: flaky(state) as never,
      write: out.write,
    });
    expect(result).toEqual({ status: "done", setupRequired: null });
    expect(out.chunks).toHaveLength(0);
    expect(error.mock.calls.flat().join("\n")).toContain("first-run setup");
    expect(vi.getTimerCount()).toBe(1);

    // Still down: the tick fails quietly and nothing is printed.
    await vi.advanceTimersByTimeAsync(60_000);
    await settle();
    expect(out.chunks).toHaveLength(0);
    expect(error.mock.calls.flat().join("\n")).toContain(
      "Could not refresh the setup code",
    );

    // The database comes up: the next tick issues a NEW code (the stored one
    // is unusable, its plaintext is gone) and prints it.
    state.down = false;
    await vi.advanceTimersByTimeAsync(60_000);
    await settle();
    expect(out.chunks).toHaveLength(1);
    const fresh = await getSetting(t.db, "setupCode");
    expect(fresh?.hash).not.toBe(stale?.hash);
    const printed = /([0-9A-Z]{4}-[0-9A-Z]{4})/.exec(out.chunks.join(""))?.[1];
    expect(fresh?.hash).toBe(hashToken((printed ?? "").replace("-", "")));

    // Later ticks leave the live code alone.
    await vi.advanceTimersByTimeAsync(60_000);
    await settle();
    expect(out.chunks).toHaveLength(1);

    // And once the owner exists the watcher stops.
    await makeUser(t.db);
    await vi.advanceTimersByTimeAsync(60_000);
    await settle();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not start a watcher when an account already exists", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    await makeUser(t.db);
    await boot({ source: VALID_ENV, db: t.db, write: () => {} });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("the sign-in start-up task", () => {
  it("registers the sign-in task", () => {
    expect(startupTaskNames()).toContain("sign-in");
  });

  it("clears a leftover signInOff row while BINDEX_SIGN_IN is set", async () => {
    const user = await makeUser(t.db);
    await t.db.insert(appSettings).values({
      key: "signInOff",
      value: {
        mode: "network",
        since: "2026-11-29T10:00:00.000Z",
        ownerId: user.id,
        addresses: ["bindex.example.com"],
      },
    });
    vi.stubEnv("BINDEX_SIGN_IN", "always");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await boot({
        source: { ...VALID_ENV, BINDEX_SIGN_IN: "always" },
        db: t.db,
        write: () => {},
        watchSetupCode: false,
      });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(await t.db.select().from(appSettings)).toEqual([]);
  });

  it("an invalid BINDEX_SIGN_IN runs no task and touches no row", async () => {
    const user = await makeUser(t.db);
    await t.db.insert(appSettings).values({
      key: "signInOff",
      value: {
        mode: "network",
        since: "2026-11-29T10:00:00.000Z",
        ownerId: user.id,
        addresses: ["bindex.example.com"],
      },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await boot({
      source: { ...VALID_ENV, BINDEX_SIGN_IN: "never" },
      db: t.db,
      write: () => {},
    });
    expect(result).toEqual({ status: "invalid-env" });
    expect(await t.db.select().from(appSettings)).toHaveLength(1);
  });
});
