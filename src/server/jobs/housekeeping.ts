import "server-only";
import { and, inArray, lte, sql } from "drizzle-orm";
import { purgeExpiredSessions } from "@/server/auth/sessions";
import { labelPrintJobs, stockDrift } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { prunePictures } from "@/server/part-pictures/service";
import {
  discardAbandonedIntakes,
  sweepStaleExtractions,
} from "@/server/services/intake";
import { cleanupOrphanMedia } from "@/server/services/media";
import { rowsOf } from "@/server/services/stock";

/**
 * Housekeeping: idempotent clean-up that runs inside the app process (there is
 * no worker container, see docs/architecture.md).
 *
 * Each task is a plain function taking a database and the current time and
 * returning counts. `runHousekeeping` takes an advisory lock so two processes
 * never run it together, runs the tasks one after another, and catches and
 * logs a failing task so it cannot stop the others.
 *
 * How the lock and the tasks fit together: the lock is a transaction-level
 * advisory lock (`pg_try_advisory_xact_lock`), so it needs no dedicated
 * connection and is released by PostgreSQL even if the process dies. Each
 * task runs in its own short transaction that takes the lock first, so a
 * task that fails is rolled back alone, a task's row locks are released as
 * soon as it commits, and nothing is held while a slow task (the media
 * directory walk) is still going.
 *
 * A task that deletes files (`transactional: false`, clean-media) is run on
 * the plain database, outside any transaction: each row it deletes is
 * committed before its files are removed, so a failing commit can never bring
 * back a row whose files are already gone, and the task holds no row locks
 * during its walk. It runs without the lock; two runs racing on it at worst
 * make one of them report "Photo not found" and try again an hour later.
 */

/** How long a print job may sit waiting or failed before housekeeping cancels it. */
export const STALE_PRINT_JOB_DAYS = 7;

/** The advisory lock's name; hashed to the lock key by PostgreSQL. */
export const HOUSEKEEPING_LOCK_NAME = "bindex.housekeeping";

export type TaskCounts = Record<string, number>;

export type HousekeepingTask = {
  name: string;
  run: (db: Database, now: Date) => Promise<TaskCounts>;
  /**
   * Default true: the task runs in its own transaction, holding the lock. Set
   * false for a task that deletes files from disk: it then receives the plain
   * database and must not rely on a surrounding transaction.
   */
  transactional?: boolean;
};

export type TaskReport = {
  name: string;
  status: "ok" | "failed";
  durationMs: number;
  /** What the task removed, changed or found. Empty when it failed. */
  counts: TaskCounts;
  /** A message fit to show, set when the task failed. */
  error?: string;
  /** Set when the task ran but found something a person should look at. */
  warning?: string;
};

export type HousekeepingReport = {
  /** "skipped" when another process held the lock; no task ran then. */
  status: "ran" | "skipped";
  startedAt: string;
  finishedAt: string;
  tasks: TaskReport[];
  /** True when the run happened and no task failed or warned. */
  ok: boolean;
};

// --- Tasks ----------------------------------------------------------------------

/** Deletes expired browser sessions. */
export async function purgeSessions(
  db: Database,
  now: Date = new Date(),
): Promise<TaskCounts> {
  return { removed: await purgeExpiredSessions(db, now) };
}

/** Marks photo readings that stopped answering (a restart mid-read) as interrupted. */
export async function sweepExtractions(
  db: Database,
  now: Date = new Date(),
): Promise<TaskCounts> {
  return { swept: await sweepStaleExtractions(db, now) };
}

/** Discards add-from-photo drafts nobody touched for 30 days. */
export async function discardStaleIntakes(
  db: Database,
  now: Date = new Date(),
): Promise<TaskCounts> {
  return { discarded: await discardAbandonedIntakes(db, now) };
}

/** Removes photo files and rows that nothing refers to any more. */
export async function cleanMedia(
  db: Database,
  now: Date = new Date(),
): Promise<TaskCounts> {
  const counts = await cleanupOrphanMedia(db, now);
  return { ...counts };
}

/**
 * Clears the part pictures that are drawn again on demand: those of an older
 * drawing version, stray temp files, and the oldest beyond the cap (3000).
 * It reads no database table.
 */
export async function prunePartPictures(
  _db: Database,
  now: Date = new Date(),
): Promise<TaskCounts> {
  return { removed: await prunePictures(now) };
}

/**
 * Cancels print jobs that have waited or failed for more than seven days, so
 * the tray does not keep labels nobody will print. The age is that of the
 * newest sign of life (the last send attempt, else the creation), so a job a
 * person has just retried is left alone.
 */
export async function cancelStalePrintJobs(
  db: Database,
  now: Date = new Date(),
): Promise<TaskCounts> {
  const cutoff = new Date(
    now.getTime() - STALE_PRINT_JOB_DAYS * 24 * 60 * 60 * 1000,
  );
  const cancelled = await db
    .update(labelPrintJobs)
    .set({ status: "cancelled" })
    .where(
      and(
        inArray(labelPrintJobs.status, ["pending", "failed"]),
        lte(
          sql`coalesce(${labelPrintJobs.sentAt}, ${labelPrintJobs.createdAt})`,
          cutoff,
        ),
      ),
    )
    .returning({ id: labelPrintJobs.id });
  return { cancelled: cancelled.length };
}

/**
 * Counts the rows of the stock_drift view: places whose quantity differs from
 * their ledger. Anything but zero is a bug, so it is logged as an error and
 * returned as a warning; the task does not try to repair it.
 */
export async function checkStockDrift(
  db: Database,
  _now: Date = new Date(),
): Promise<TaskCounts> {
  const rows = await db.select().from(stockDrift);
  if (rows.length > 0) {
    console.error(
      `[housekeeping] stock_drift has ${rows.length} row(s): stock disagrees with the ledger for ${rows
        .slice(0, 5)
        .map((row) => `item ${row.itemId} at ${row.locationId}`)
        .join(", ")}${rows.length > 5 ? ", ..." : ""}`,
    );
  }
  return { driftRows: rows.length };
}

/** The tasks in the order they run. */
export const HOUSEKEEPING_TASKS: readonly HousekeepingTask[] = [
  { name: "purge-sessions", run: purgeSessions },
  { name: "sweep-extractions", run: sweepExtractions },
  { name: "discard-intakes", run: discardStaleIntakes },
  // Deletes files, so it must not run inside a transaction that could roll back.
  { name: "clean-media", run: cleanMedia, transactional: false },
  // Deletes files too: a picture is drawn again when asked for.
  { name: "prune-part-pictures", run: prunePartPictures, transactional: false },
  { name: "cancel-print-jobs", run: cancelStalePrintJobs },
  { name: "check-stock-drift", run: checkStockDrift },
];

// --- The runner ----------------------------------------------------------------------

export type RunOptions = {
  /** The clock the tasks use; tests pass a fixed one. */
  now?: Date;
  /** Replaces the default task list (tests). */
  tasks?: readonly HousekeepingTask[];
  /** Where failures are logged. Default console.error. */
  logError?: (message: string) => void;
  /** Where a run with changes is summarised. Default console.info. */
  logInfo?: (message: string) => void;
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function skipped(startedAt: Date): HousekeepingReport {
  return {
    status: "skipped",
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    tasks: [],
    ok: false,
  };
}

function warningFor(task: HousekeepingTask, counts: TaskCounts) {
  if (task.name === "check-stock-drift" && (counts.driftRows ?? 0) > 0) {
    return `${counts.driftRows} stock row(s) disagree with the ledger`;
  }
  return undefined;
}

/**
 * Runs every task once and returns a report per task. Returns
 * `{ status: "skipped" }` without running anything when another runner holds
 * the lock. Never throws because of a task; it throws only when the database
 * itself cannot be reached.
 */
export async function runHousekeeping(
  db: Database,
  options: RunOptions = {},
): Promise<HousekeepingReport> {
  const tasks = options.tasks ?? HOUSEKEEPING_TASKS;
  const logError =
    options.logError ??
    ((message) => console.error(`[housekeeping] ${message}`));
  const logInfo =
    options.logInfo ?? ((message) => console.info(`[housekeeping] ${message}`));
  const startedAt = new Date();
  const now = options.now ?? startedAt;

  const lockQuery = (wait: boolean) =>
    wait
      ? sql`select pg_advisory_xact_lock(hashtext(${HOUSEKEEPING_LOCK_NAME})) is not null as locked`
      : sql`select pg_try_advisory_xact_lock(hashtext(${HOUSEKEEPING_LOCK_NAME})) as locked`;
  // Takes the lock inside `tx`. The first task only tries, so a run that finds
  // another one going is skipped; later tasks wait for the other run's current
  // task (a short one) instead of abandoning the run half way.
  const takeLock = async (tx: Database, wait: boolean) =>
    rowsOf<{ locked: boolean }>(await tx.execute(lockQuery(wait)))[0]
      ?.locked === true;

  const reports: TaskReport[] = [];
  let first = true;
  for (const task of tasks) {
    const began = Date.now();
    const wait = !first;
    first = false;
    try {
      let counts: TaskCounts | null;
      if (task.transactional === false) {
        if (!wait) {
          // Nothing has run yet: find out whether another run is going.
          const free = await db.transaction((tx) => takeLock(tx, false));
          if (!free) return skipped(startedAt);
        }
        counts = await task.run(db, now);
      } else {
        counts = await db.transaction(async (tx) => {
          if (!(await takeLock(tx, wait))) return null;
          return task.run(tx, now);
        });
        if (counts === null) return skipped(startedAt);
      }
      const warning = warningFor(task, counts);
      reports.push({
        name: task.name,
        status: "ok",
        durationMs: Date.now() - began,
        counts,
        ...(warning ? { warning } : {}),
      });
    } catch (error) {
      const message = messageOf(error);
      logError(`task "${task.name}" failed: ${message}`);
      reports.push({
        name: task.name,
        status: "failed",
        durationMs: Date.now() - began,
        counts: {},
        error: message,
      });
    }
  }

  const finishedAt = new Date().toISOString();
  const changed = reports
    .filter((r) => r.status === "ok")
    .map((r) => ({
      name: r.name,
      parts: Object.entries(r.counts).filter(
        ([key, value]) => key !== "driftRows" && value > 0,
      ),
    }))
    .filter((r) => r.parts.length > 0);
  if (changed.length > 0) {
    logInfo(
      changed
        .map(
          (r) =>
            `${r.name}: ${r.parts.map(([k, v]) => `${k} ${v}`).join(", ")}`,
        )
        .join("; "),
    );
  }
  return {
    status: "ran",
    startedAt: startedAt.toISOString(),
    finishedAt,
    tasks: reports,
    ok: reports.every((r) => r.status === "ok" && !r.warning),
  };
}
