import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { PICTURE_VERSION } from "@/lib/part-picture/url";
import { createSession } from "@/server/auth/sessions";
import { intakes, labelPrintJobs, sessions, stock } from "@/server/db/schema";
import { resetEnvCache } from "@/server/env";
import { PICTURE_DIR_NAME } from "@/server/part-pictures/store";
import { createIntake } from "@/server/services/intake";
import { attachPhoto, storePhoto } from "@/server/services/media";
import { makeJpeg, makeMediaDir } from "@/server/services/media.fixtures";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
  makeUser,
} from "../../../test/helpers/factories";
import {
  cancelStalePrintJobs,
  checkStockDrift,
  cleanMedia,
  discardStaleIntakes,
  HOUSEKEEPING_TASKS,
  type HousekeepingTask,
  prunePartPictures,
  purgeSessions,
  runHousekeeping,
  STALE_PRINT_JOB_DAYS,
  sweepExtractions,
} from "./housekeeping";

const t = setupTestDb();
const DAY = 24 * 60 * 60 * 1000;
let mediaDir: string;

beforeAll(async () => {
  mediaDir = await makeMediaDir();
  process.env.MEDIA_DIR = mediaDir;
  process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex_unused";
  resetEnvCache();
});

afterAll(async () => {
  await rm(mediaDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await resetData(t.db);
  for (const entry of await readdir(mediaDir)) {
    await rm(path.join(mediaDir, entry), { recursive: true, force: true });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

const quiet = { logError: () => {}, logInfo: () => {} };

async function exists(file: string): Promise<boolean> {
  return stat(file).then(
    () => true,
    () => false,
  );
}

describe("purgeSessions", () => {
  it("removes expired sessions and keeps live ones", async () => {
    const user = await makeUser(t.db);
    const live = await createSession(t.db, user.id);
    const old = await createSession(t.db, user.id);
    await t.db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessions.id, old.sessionId));

    expect(await purgeSessions(t.db)).toEqual({ removed: 1 });
    const left = await t.db.select({ id: sessions.id }).from(sessions);
    expect(left.map((row) => row.id)).toEqual([live.sessionId]);
  });
});

describe("sweepExtractions", () => {
  it("marks readings that have run for over three minutes as interrupted, and no others", async () => {
    const stale = await createIntake(t.db);
    const fresh = await createIntake(t.db);
    const idle = await createIntake(t.db);
    await t.db
      .update(intakes)
      .set({
        extractionStatus: "running",
        extractionStartedAt: new Date(Date.now() - 10 * 60_000),
      })
      .where(eq(intakes.id, stale.id));
    await t.db
      .update(intakes)
      .set({ extractionStatus: "running", extractionStartedAt: new Date() })
      .where(eq(intakes.id, fresh.id));

    expect(await sweepExtractions(t.db)).toEqual({ swept: 1 });
    const rows = await t.db.select().from(intakes);
    const status = (id: string) =>
      rows.find((row) => row.id === id)?.extractionStatus;
    expect(status(stale.id)).toBe("error");
    expect(status(fresh.id)).toBe("running");
    expect(status(idle.id)).toBe("idle");
  });
});

describe("discardStaleIntakes", () => {
  it("discards drafts untouched for 30 days and leaves newer drafts and saved ones", async () => {
    const abandoned = await createIntake(t.db);
    const recent = await createIntake(t.db);
    const saved = await createIntake(t.db);
    const longAgo = new Date(Date.now() - 31 * DAY);
    await t.db
      .update(intakes)
      .set({ updatedAt: longAgo })
      .where(eq(intakes.id, abandoned.id));
    await t.db
      .update(intakes)
      .set({ status: "done", updatedAt: longAgo })
      .where(eq(intakes.id, saved.id));
    // A raw update re-stamps updatedAt ($onUpdate), so set the old date again last.
    await t.db
      .update(intakes)
      .set({ updatedAt: new Date(Date.now() - 2 * DAY) })
      .where(eq(intakes.id, recent.id));

    expect(await discardStaleIntakes(t.db)).toEqual({ discarded: 1 });
    const rows = await t.db.select().from(intakes);
    const status = (id: string) => rows.find((row) => row.id === id)?.status;
    expect(status(abandoned.id)).toBe("discarded");
    expect(status(recent.id)).toBe("draft");
    expect(status(saved.id)).toBe("done");
  });
});

describe("cleanMedia", () => {
  it("removes unattached photos older than 30 days and stray old files; keeps attached photos, young files and files that are not ours", async () => {
    const item = await makeItem(t.db);
    const attached = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 210 }),
    });
    await attachPhoto(t.db, attached.id, { itemId: item.id });
    const orphan = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 220 }),
    });

    const strayHash = "ab".repeat(32);
    const strayDir = path.join(mediaDir, "ab", "ab");
    await mkdir(strayDir, { recursive: true });
    const strayFile = path.join(strayDir, `${strayHash}.jpg`);
    await writeFile(strayFile, "stray");
    const tempFile = path.join(strayDir, ".tmp-0123456789abcdef");
    await writeFile(tempFile, "half written");
    const foreign = path.join(mediaDir, "notes.txt");
    await writeFile(foreign, "not ours");

    // Right now nothing is old enough: the orphan row is young, the files are fresh.
    expect(await cleanMedia(t.db)).toEqual({
      orphanFiles: 0,
      tempFiles: 0,
      orphanRows: 0,
    });
    expect(await exists(strayFile)).toBe(true);

    // Forty days on, everything unreferenced is old enough.
    const later = new Date(Date.now() + 40 * DAY);
    expect(await cleanMedia(t.db, later)).toEqual({
      orphanFiles: 1,
      tempFiles: 1,
      orphanRows: 1,
    });
    expect(await exists(strayFile)).toBe(false);
    expect(await exists(tempFile)).toBe(false);
    expect(await exists(foreign)).toBe(true);

    const [keptRow] = await t.db.query.photos.findMany();
    expect(keptRow?.id).toBe(attached.id);
    expect(orphan.id).not.toBe(attached.id);
    expect(await exists(path.join(mediaDir, keptRow?.storageKey ?? "x"))).toBe(
      true,
    );
  });
});

describe("prunePartPictures", () => {
  it("removes pictures of an older drawing version and keeps the current ones; clean-media leaves the folder alone", async () => {
    const dir = path.join(mediaDir, PICTURE_DIR_NAME);
    await mkdir(dir, { recursive: true });
    const current = path.join(
      dir,
      `v${PICTURE_VERSION}_nut_M3_-_-_steel_64x64_r1_light.webp`,
    );
    const older = path.join(
      dir,
      `v${PICTURE_VERSION + 1}_nut_M3_-_-_steel_64x64_r1_light.webp`,
    );
    await writeFile(current, "x");
    await writeFile(older, "x");

    const later = new Date(Date.now() + 40 * DAY);
    // The photo clean-up does not see this folder at all.
    await cleanMedia(t.db, later);
    expect(await exists(current)).toBe(true);
    expect(await exists(older)).toBe(true);

    expect(await prunePartPictures(t.db, later)).toEqual({ removed: 1 });
    expect(await exists(current)).toBe(true);
    expect(await exists(older)).toBe(false);
    expect(await prunePartPictures(t.db, later)).toEqual({ removed: 0 });
    await rm(dir, { recursive: true, force: true });
  });
});

describe("cancelStalePrintJobs", () => {
  it("cancels waiting and failed jobs older than seven days and leaves everything else", async () => {
    const old = new Date(Date.now() - (STALE_PRINT_JOB_DAYS + 1) * DAY);
    const recent = new Date(Date.now() - 2 * DAY);
    const job = async (
      status: "pending" | "failed" | "sent" | "browser",
      createdAt: Date,
      sentAt: Date | null = null,
    ) => {
      const [row] = await t.db
        .insert(labelPrintJobs)
        .values({ template: "part", status, createdAt, sentAt })
        .returning({ id: labelPrintJobs.id });
      return row?.id ?? 0;
    };
    const oldPending = await job("pending", old);
    const oldFailed = await job("failed", old);
    const oldSent = await job("sent", old);
    const oldBrowser = await job("browser", old);
    const youngFailed = await job("failed", recent);
    const retriedJustNow = await job("pending", old, new Date());

    expect(await cancelStalePrintJobs(t.db)).toEqual({ cancelled: 2 });
    const rows = await t.db.select().from(labelPrintJobs);
    const status = (id: number) => rows.find((row) => row.id === id)?.status;
    expect(status(oldPending)).toBe("cancelled");
    expect(status(oldFailed)).toBe("cancelled");
    expect(status(oldSent)).toBe("sent");
    expect(status(oldBrowser)).toBe("browser");
    expect(status(youngFailed)).toBe("failed");
    expect(status(retriedJustNow)).toBe("pending");
  });
});

describe("checkStockDrift", () => {
  it("reports zero when stock agrees with the ledger", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await makeMovement(t.db, item.id, place.id, 5);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await checkStockDrift(t.db)).toEqual({ driftRows: 0 });
    expect(error).not.toHaveBeenCalled();
  });

  it("logs an error and counts the rows when stock has drifted", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await makeMovement(t.db, item.id, place.id, 5);
    await t.db.update(stock).set({ qty: 9 }).where(eq(stock.itemId, item.id));
    try {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      expect(await checkStockDrift(t.db)).toEqual({ driftRows: 1 });
      expect(error).toHaveBeenCalledTimes(1);
      expect(String(error.mock.calls[0]?.[0])).toContain("stock_drift");

      const report = await runHousekeeping(t.db, {
        tasks: HOUSEKEEPING_TASKS.filter((x) => x.name === "check-stock-drift"),
        ...quiet,
      });
      expect(report.ok).toBe(false);
      expect(report.tasks[0]?.status).toBe("ok");
      expect(report.tasks[0]?.warning).toMatch(/disagree/);
    } finally {
      // Put the row right, because every test asserts the view is empty afterwards.
      await t.db.update(stock).set({ qty: 5 }).where(eq(stock.itemId, item.id));
    }
  });
});

describe("runHousekeeping", () => {
  it("runs every task in order and reports each one", async () => {
    const report = await runHousekeeping(t.db, quiet);
    expect(report.status).toBe("ran");
    expect(report.ok).toBe(true);
    expect(report.tasks.map((task) => task.name)).toEqual([
      "purge-sessions",
      "sweep-extractions",
      "discard-intakes",
      "clean-media",
      "prune-part-pictures",
      "cancel-print-jobs",
      "check-stock-drift",
    ]);
    for (const task of report.tasks) {
      expect(task.status).toBe("ok");
      expect(task.durationMs).toBeGreaterThanOrEqual(0);
    }
    expect(report.tasks[3]?.counts).toEqual({
      orphanFiles: 0,
      tempFiles: 0,
      orphanRows: 0,
    });
  });

  it("does the work of the tasks, using the given clock", async () => {
    const user = await makeUser(t.db);
    const session = await createSession(t.db, user.id);
    const later = new Date(Date.now() + 100 * DAY);
    const report = await runHousekeeping(t.db, { now: later, ...quiet });
    expect(report.tasks[0]?.counts).toEqual({ removed: 1 });
    expect(
      await t.db
        .select()
        .from(sessions)
        .where(eq(sessions.id, session.sessionId)),
    ).toHaveLength(0);
  });

  it("logs a failing task and still runs the tasks after it", async () => {
    const order: string[] = [];
    const tasks: HousekeepingTask[] = [
      {
        name: "first",
        run: async () => {
          order.push("first");
          return { done: 1 };
        },
      },
      {
        name: "broken",
        run: async (db) => {
          order.push("broken");
          // Leave the transaction in an aborted state to prove the next task still runs.
          await db.execute("select * from table_that_does_not_exist" as never);
          return {};
        },
      },
      {
        name: "last",
        run: async (db) => {
          order.push("last");
          await db.select().from(sessions);
          return { done: 1 };
        },
      },
    ];
    const logError = vi.fn();
    const report = await runHousekeeping(t.db, {
      tasks,
      logError,
      logInfo: () => {},
    });
    expect(order).toEqual(["first", "broken", "last"]);
    expect(report.tasks.map((task) => task.status)).toEqual([
      "ok",
      "failed",
      "ok",
    ]);
    expect(report.tasks[1]?.error).toBeTruthy();
    expect(report.ok).toBe(false);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError.mock.calls[0]?.[0]).toContain('task "broken" failed');
  });

  it("rolls back what a failing task had already written", async () => {
    const user = await makeUser(t.db);
    const issued = await createSession(t.db, user.id);
    const tasks: HousekeepingTask[] = [
      {
        name: "half-done",
        run: async (db) => {
          await db.delete(sessions);
          throw new Error("boom");
        },
      },
    ];
    await runHousekeeping(t.db, { tasks, ...quiet });
    expect(
      await t.db
        .select()
        .from(sessions)
        .where(eq(sessions.id, issued.sessionId)),
    ).toHaveLength(1);
  });

  it("a second runner skips while the first holds the lock", async (context) => {
    if (t.kind === "pglite") {
      // PGlite has one connection, so two runners cannot overlap; the real-server run covers this.
      context.skip();
    }
    const ran: string[] = [];
    const tasks: HousekeepingTask[] = [
      {
        name: "slow",
        run: async () => {
          ran.push("outer");
          // While this run holds the lock, another runner starts.
          const inner = await runHousekeeping(t.db, {
            tasks: [
              {
                name: "inner",
                run: async () => {
                  ran.push("inner");
                  return {};
                },
              },
            ],
            ...quiet,
          });
          expect(inner.status).toBe("skipped");
          expect(inner.tasks).toEqual([]);
          expect(inner.ok).toBe(false);
          return {};
        },
      },
    ];
    const outer = await runHousekeeping(t.db, { tasks, ...quiet });
    expect(outer.status).toBe("ran");
    expect(ran).toEqual(["outer"]);

    // The lock goes with the transaction: the next run is not blocked.
    const again = await runHousekeeping(t.db, { tasks: [], ...quiet });
    expect(again.status).toBe("ran");
  });

  it("runs clean-media outside any transaction, so a failed commit cannot restore rows whose files are gone", async () => {
    const orphan = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 230 }),
    });
    const [orphanRow] = await t.db.query.photos.findMany();
    expect(orphanRow?.id).toBe(orphan.id);
    const orphanFile = path.join(mediaDir, orphanRow?.storageKey ?? "none");
    expect(await exists(orphanFile)).toBe(true);

    // A database whose every transaction fails to commit: the work done in it
    // is rolled back, as when the final COMMIT fails.
    const failingCommits = new Proxy(t.db, {
      get(target, prop, receiver) {
        if (prop === "transaction") {
          return (fn: (tx: never) => Promise<unknown>) =>
            target.transaction(async (tx) => {
              await fn(tx as never);
              throw new Error("commit failed");
            });
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const later = new Date(Date.now() + 40 * DAY);
    const report = await runHousekeeping(failingCommits, {
      now: later,
      ...quiet,
    });
    const byName = new Map(report.tasks.map((task) => [task.name, task]));
    // The tasks in transactions failed and were rolled back ...
    expect(byName.get("purge-sessions")?.status).toBe("failed");
    // ... while clean-media committed each row before it removed the files.
    expect(byName.get("clean-media")).toMatchObject({
      status: "ok",
      counts: { orphanRows: 1 },
    });
    const rowStillThere = (await t.db.query.photos.findMany()).some(
      (row) => row.id === orphan.id,
    );
    expect(rowStillThere).toBe(false);
    expect(await exists(orphanFile)).toBe(false);
  });

  it("gives a task that is not transactional the plain database, and the others their own transaction", async () => {
    const seen: Record<string, boolean> = {};
    const tasks: HousekeepingTask[] = [
      {
        name: "in-tx",
        run: async (db) => {
          seen["in-tx"] = db !== t.db;
          return {};
        },
      },
      {
        name: "plain",
        transactional: false,
        run: async (db) => {
          seen.plain = db === t.db;
          return {};
        },
      },
    ];
    const report = await runHousekeeping(t.db, { tasks, ...quiet });
    expect(report.ok).toBe(true);
    expect(seen).toEqual({ "in-tx": true, plain: true });
  });

  it("commits a task before the next starts, so its row locks are not held through the later tasks", async () => {
    const user = await makeUser(t.db);
    const session = await createSession(t.db, user.id);
    const later = new Date(Date.now() + 100 * DAY);
    let visibleToLaterTask: number | null = null;
    const tasks: HousekeepingTask[] = [
      HOUSEKEEPING_TASKS[0] as HousekeepingTask,
      {
        name: "probe",
        transactional: false,
        run: async (db) => {
          visibleToLaterTask = (
            await db
              .select()
              .from(sessions)
              .where(eq(sessions.id, session.sessionId))
          ).length;
          return {};
        },
      },
    ];
    await runHousekeeping(t.db, { tasks, now: later, ...quiet });
    // The plain-database task already sees the first task's committed delete.
    expect(visibleToLaterTask).toBe(0);
  });

  it("skips without running any task when the lock is not available", async () => {
    const executed = vi.fn();
    const tasks: HousekeepingTask[] = [
      {
        name: "never",
        run: async () => {
          executed();
          return {};
        },
      },
    ];
    const fakeDb = {
      transaction: async (fn: (tx: unknown) => unknown) =>
        fn({ execute: async () => ({ rows: [{ locked: false }] }) }),
    };
    const report = await runHousekeeping(fakeDb as never, { tasks, ...quiet });
    expect(report.status).toBe("skipped");
    expect(executed).not.toHaveBeenCalled();
  });
});
