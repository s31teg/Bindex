import "server-only";
import type { Database } from "@/server/db/types";
import { type Env, parseEnv } from "@/server/env";
import { ensureSetupCode, isSetupRequired } from "./auth/setup";

/**
 * Start-up work, run once per server process from src/instrumentation.ts
 * (never during `next build`, and only in the Node.js runtime):
 *
 *   1. validate the environment once, logging a clear message without secrets;
 *   2. while no user exists, make sure a setup code exists and print its banner.
 *      If the database cannot answer yet, the watcher keeps trying, so the
 *      banner appears once it can;
 *   3. run the start-up tasks other features registered.
 *
 * A feature adds start-up work with `registerStartupTask`, from a module that
 * is imported before boot runs (see the marked block below).
 */

export type StartupContext = { db: Database; env: Env };
export type StartupTask = {
  name: string;
  run: (context: StartupContext) => void | Promise<void>;
};

const tasks: StartupTask[] = [];

/** Adds a task to run at start-up. Re-registering a name replaces the earlier task. */
export function registerStartupTask(
  name: string,
  run: StartupTask["run"],
): void {
  const index = tasks.findIndex((task) => task.name === name);
  if (index === -1) tasks.push({ name, run });
  else tasks[index] = { name, run };
}

/** The registered tasks' names, in the order they run. */
export function startupTaskNames(): string[] {
  return tasks.map((task) => task.name);
}

// Feature start-up tasks: import the module that calls registerStartupTask()
// here, e.g. `import "./jobs/register";`. Keep the imports above boot().

// Housekeeping: hourly clean-up, first run a minute after start. Loaded lazily
// (it pulls in the photo and intake services), and registered here rather than
// from jobs/ so there is no import cycle with this file.
registerStartupTask("housekeeping", async ({ db }) => {
  const { startHousekeepingTimer } = await import("./jobs/scheduler");
  startHousekeepingTimer(db);
});

// Photo readings that were running when the previous process stopped can never
// finish; mark them interrupted at once so the draft offers "Read again".
registerStartupTask("interrupted-readings", async ({ db }) => {
  const { interruptRunningExtractions } = await import("./services/intake");
  const count = await interruptRunningExtractions(db);
  if (count > 0) {
    console.warn(
      `[bindex] ${count} photo reading${count === 1 ? " was" : "s were"} interrupted by the restart.`,
    );
  }
});

// Sign-in off: a leftover "off" row is cleared when BINDEX_SIGN_IN is set, and a
// start while sign-in is off or mismatched says so in the log (retried until the
// database answers). Lazy, like the others.
registerStartupTask("sign-in", async ({ db }) => {
  const { startSignInStartup } = await import("./auth/sign-in-startup");
  await startSignInStartup(db, { source: process.env, write: console.warn });
});

const BOOT_FLAG = "__bindexBooted";
const WATCH_INTERVAL_MS = 60_000;

type BootGlobals = typeof globalThis & { [BOOT_FLAG]?: boolean };

export type BootOptions = {
  /** Environment to validate; defaults to process.env. */
  source?: Record<string, string | undefined>;
  /** Database to use; defaults to the shared pool. Tests pass their own. */
  db?: Database;
  /** Where the setup banner goes; defaults to stdout. */
  write?: (text: string) => void;
  /**
   * Re-issue an expired setup code while setup is still pending, and issue the
   * first one if the database was not reachable at start-up. Default true.
   */
  watchSetupCode?: boolean;
  /** How often the watcher looks. Default 60 seconds. */
  watchIntervalMs?: number;
};

export type BootResult =
  | { status: "skipped" }
  | { status: "invalid-env" }
  | { status: "done"; setupRequired: boolean | null };

/** Test helper: allow boot() to run again in this process. */
export function resetBootFlag(): void {
  (globalThis as BootGlobals)[BOOT_FLAG] = undefined;
}

/**
 * Error text with values removed: only the variable names and the rule that
 * failed, and any env value that happens to appear in a message is masked, so
 * a connection string or API key never reaches the log.
 */
function redact(message: string, source: Record<string, string | undefined>) {
  let out = message;
  for (const value of Object.values(source)) {
    if (value && value.length >= 6) out = out.split(value).join("[redacted]");
  }
  return out;
}

/** Runs the start-up work once per process. Safe to call twice. */
export async function boot(options: BootOptions = {}): Promise<BootResult> {
  const flags = globalThis as BootGlobals;
  if (flags[BOOT_FLAG]) return { status: "skipped" };
  flags[BOOT_FLAG] = true;

  const source = options.source ?? process.env;
  let env: Env;
  try {
    env = parseEnv(source);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    console.error(
      `[bindex] The configuration is invalid and the app cannot start work that needs it.\n${redact(message, source)}\n` +
        "[bindex] Fix the variables named above (see .env.example) and restart.",
    );
    return { status: "invalid-env" };
  }

  let db: Database;
  try {
    db = options.db ?? (await import("@/server/db/client")).getDb();
  } catch (error) {
    console.error(
      "[bindex] Could not open the database connection:",
      error instanceof Error ? redact(error.message, source) : "unknown error",
    );
    return { status: "done", setupRequired: null };
  }

  let setupRequired: boolean | null = null;
  // True while a code has not been issued by this process yet.
  let needsFirstCode = false;
  try {
    setupRequired = await isSetupRequired(db);
    if (setupRequired) {
      // A new process cannot know the old code's plaintext, so always issue one.
      await ensureSetupCode(db, { force: true, write: options.write });
    }
  } catch (error) {
    // Setup state unknown: the database may still be starting or not yet
    // migrated. Do not give up, or /setup could never succeed until a restart.
    setupRequired = null;
    needsFirstCode = true;
    console.error(
      "[bindex] Could not prepare first-run setup (is the database migrated and reachable?); will keep trying:",
      error instanceof Error ? redact(error.message, source) : "unknown error",
    );
  }
  if (options.watchSetupCode !== false && (setupRequired || needsFirstCode)) {
    watchSetupCode(db, {
      write: options.write,
      intervalMs: options.watchIntervalMs ?? WATCH_INTERVAL_MS,
      needsFirstCode,
      source,
    });
  }

  for (const task of tasks) {
    try {
      await task.run({ db, env });
    } catch (error) {
      console.error(
        `[bindex] Start-up task "${task.name}" failed:`,
        error instanceof Error
          ? redact(error.message, source)
          : "unknown error",
      );
    }
  }
  return { status: "done", setupRequired };
}

/**
 * While setup is pending, issues a fresh code (and prints its banner) each
 * time the previous one expires, and stops once an account exists. When
 * `needsFirstCode` is set (start-up could not reach the database), the first
 * tick that can reach it issues a new code even if an unexpired one is stored,
 * because that one belongs to an earlier process and its plaintext is gone.
 * The timer does not keep the process alive.
 */
function watchSetupCode(
  db: Database,
  options: {
    write?: (text: string) => void;
    intervalMs: number;
    needsFirstCode: boolean;
    source: Record<string, string | undefined>;
  },
): void {
  let running = false;
  let force = options.needsFirstCode;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await ensureSetupCode(db, { write: options.write, force });
      force = false;
      if (!(await isSetupRequired(db))) clearInterval(timer);
    } catch (error) {
      console.error(
        "[bindex] Could not refresh the setup code:",
        error instanceof Error
          ? redact(error.message, options.source)
          : "unknown error",
      );
    } finally {
      running = false;
    }
  }, options.intervalMs);
  timer.unref();
}
