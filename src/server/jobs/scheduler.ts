import "server-only";
import type { Database } from "@/server/db/types";
import { type HousekeepingReport, runHousekeeping } from "./housekeeping";

/** First run a minute after start, then every hour. */
export const FIRST_RUN_DELAY_MS = 60_000;
export const RUN_INTERVAL_MS = 60 * 60 * 1000;

export type SchedulerOptions = {
  firstDelayMs?: number;
  intervalMs?: number;
  /** What one run does; tests replace it. */
  run?: (db: Database) => Promise<HousekeepingReport>;
};

export type Scheduler = {
  /** Cancels the timers. A run in progress finishes. */
  stop(): void;
};

/**
 * Runs housekeeping on a timer. Neither timer keeps the process alive
 * (unref), a run never overlaps the previous one in this process, and a run
 * that throws (the database was unreachable) is logged and tried again at the
 * next tick.
 */
export function startHousekeepingTimer(
  db: Database,
  options: SchedulerOptions = {},
): Scheduler {
  const run = options.run ?? ((database) => runHousekeeping(database));
  let running = false;
  let interval: ReturnType<typeof setInterval> | undefined;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await run(db);
    } catch (error) {
      console.error(
        "[housekeeping] run failed:",
        error instanceof Error ? error.message : "unknown error",
      );
    } finally {
      running = false;
    }
  };

  const first = setTimeout(() => {
    void tick();
    interval = setInterval(
      () => void tick(),
      options.intervalMs ?? RUN_INTERVAL_MS,
    );
    interval.unref();
  }, options.firstDelayMs ?? FIRST_RUN_DELAY_MS);
  first.unref();

  return {
    stop() {
      clearTimeout(first);
      if (interval) clearInterval(interval);
    },
  };
}
