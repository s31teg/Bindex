import type { Database } from "@/server/db/types";
import { isAppError } from "@/server/errors";
import { type CliIo, UsageError } from "./io";
import { resetPassword } from "./reset-password";
import { checkDemoUser, seedDemo } from "./seed-demo";
import { setupCode } from "./setup-code";
import { signInOn, signInStatus } from "./sign-in";

/**
 * The command line, as a function: `runCli(argv, context)` returns the exit
 * code and prints through `context.io`. scripts/cli.ts wires it to the real
 * process; tests call it with a test database.
 */

export type CliContext = {
  io: CliIo;
  /** The database, opened only when a command needs it (so --help works without one). */
  getDb: () => Database | Promise<Database>;
  /** The environment's PUBLIC_BASE_URL, which seed-demo treats as "already set". */
  publicBaseUrl?: () => string | undefined;
  /** The server's environment, for `sign-in status` (BINDEX_SIGN_IN and the Access variables). */
  environment?: () => Record<string, string | undefined>;
  /** Replaces housekeeping, which is loaded lazily because it needs the photo libraries. */
  loadHousekeeping?: () => Promise<
    typeof import("@/server/jobs/housekeeping")["runHousekeeping"]
  >;
};

export const USAGE = `Bindex admin tool

Usage: node dist/cli.cjs <command> [options]

Commands:
  reset-password <username>   Set a new password and sign the user out everywhere.
                              The password is read from standard input.
  setup-code                  Print a fresh first-run setup code (only while no
                              account exists).
  sign-in on                  Turn sign-in back on and sign every browser out.
  sign-in status              Say whether sign-in is needed, off or forced.
  housekeeping                Run the hourly clean-up once and print the result.
  seed-demo [--force] [--with-user <name>]
                              Fill an empty database with the demo data. With
                              --with-user also create an owner account whose
                              password is read from standard input (local
                              demonstrations only).

Options:
  -h, --help                  Show this help.

Exit status: 0 on success, 1 when a command fails, 2 for a command line that
cannot be understood.
`;

function noMoreArguments(command: string, rest: string[]): void {
  if (rest.length > 0) {
    // The text is never echoed: an extra argument may be a password.
    throw new UsageError(
      `${command}: unexpected extra argument. (Passwords are never accepted as arguments; they are read from standard input.)`,
    );
  }
}

async function cmdResetPassword(args: string[], ctx: CliContext) {
  const [username, ...rest] = args;
  if (!username || username.startsWith("-")) {
    throw new UsageError("reset-password needs a username");
  }
  noMoreArguments("reset-password", rest);
  const password = await ctx.io.readSecret("New password: ", { confirm: true });
  if (password === "") {
    throw new UsageError("No password was given on standard input");
  }
  const result = await resetPassword(await ctx.getDb(), username, password);
  ctx.io.out(
    `Password changed for "${result.username}". ${result.revokedSessions} browser session(s) signed out.\n`,
  );
}

async function cmdSetupCode(args: string[], ctx: CliContext) {
  noMoreArguments("setup-code", args);
  const issued = await setupCode(await ctx.getDb());
  ctx.io.out(
    [
      `Setup code: ${issued.code}`,
      `Valid until ${issued.expiresAt.toISOString()}. It replaces any earlier code.`,
      "Open /setup in your browser and enter it.",
      "",
    ].join("\n"),
  );
}

const SIGN_IN_USAGE =
  'sign-in: use "sign-in on" or "sign-in status". Sign-in is turned off in Settings > Account, with the password.';

async function cmdSignIn(args: string[], ctx: CliContext) {
  const [sub, ...rest] = args;
  if ((sub !== "on" && sub !== "status") || rest.length > 0) {
    throw new UsageError(SIGN_IN_USAGE);
  }
  const environment = ctx.environment?.() ?? {};
  const db = await ctx.getDb();
  ctx.io.out(
    sub === "on"
      ? await signInOn(db, environment)
      : await signInStatus(db, environment),
  );
}

async function cmdHousekeeping(
  args: string[],
  ctx: CliContext,
): Promise<number> {
  noMoreArguments("housekeeping", args);
  const load =
    ctx.loadHousekeeping ??
    (async () => (await import("@/server/jobs/housekeeping")).runHousekeeping);
  const run = await load();
  const report = await run(await ctx.getDb());
  if (report.status === "skipped") {
    ctx.io.err(
      "Housekeeping did not run: another run holds the lock. Try again in a moment.\n",
    );
    return 1;
  }
  const width = Math.max(...report.tasks.map((task) => task.name.length));
  for (const task of report.tasks) {
    const detail =
      task.status === "failed"
        ? `FAILED: ${task.error}`
        : Object.entries(task.counts)
            .map(([key, value]) => `${key} ${value}`)
            .join(", ");
    const note = task.warning ? `  WARNING: ${task.warning}` : "";
    ctx.io.out(
      `${task.name.padEnd(width)}  ${task.status === "ok" ? "ok    " : "failed"}  ${detail}${note}\n`,
    );
  }
  ctx.io.out(
    report.ok
      ? "Housekeeping finished.\n"
      : "Housekeeping finished with problems (see above).\n",
  );
  return report.ok ? 0 : 1;
}

function parseSeedArgs(args: string[]) {
  let force = false;
  let withUser: string | undefined;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] as string;
    if (arg === "--force") force = true;
    else if (arg === "--with-user") {
      withUser = args[++index];
      if (!withUser || withUser.startsWith("-")) {
        throw new UsageError("--with-user needs a username");
      }
    } else if (arg.startsWith("--with-user=")) {
      withUser = arg.slice("--with-user=".length);
      if (!withUser) throw new UsageError("--with-user needs a username");
    } else {
      // The text is never echoed: a stray argument may be a password.
      throw new UsageError(
        "seed-demo: unknown option. (Passwords are never accepted as arguments; they are read from standard input.)",
      );
    }
  }
  return { force, withUser };
}

async function cmdSeedDemo(args: string[], ctx: CliContext) {
  const { force, withUser } = parseSeedArgs(args);
  let owner: { username: string; password: string } | undefined;
  if (withUser) {
    const password = await ctx.io.readSecret(`Password for ${withUser}: `, {
      confirm: true,
    });
    owner = checkDemoUser({ username: withUser, password });
  }
  const summary = await seedDemo(await ctx.getDb(), {
    force,
    withUser: owner,
    env: { PUBLIC_BASE_URL: ctx.publicBaseUrl?.() },
  });
  ctx.io.out(
    [
      "Demo data created:",
      `  ${summary.places} places (rooms, shelves, boxes with their compartments, a cabinet and drawers)`,
      `  ${summary.parts} parts and ${summary.tools} tools, ${summary.stockRows} stock rows, ${summary.units} units in total`,
      `  ${summary.supplierLinks} supplier links (https://store.example.com)`,
      summary.publicBaseUrl === "set"
        ? "  public base URL set to https://bindex.example.com"
        : "  public base URL left as it was",
      summary.user
        ? `  owner account "${summary.user}" created (for local demonstrations only)`
        : "  no account created",
      "",
    ].join("\n"),
  );
}

/** One indented line per validation issue an AppError carries, or "". */
function issueLines(error: unknown): string {
  if (!isAppError(error)) return "";
  const issues = error.details?.issues;
  if (!Array.isArray(issues)) return "";
  return issues
    .map((issue) =>
      issue && typeof issue === "object" && "message" in issue
        ? `  - ${String(issue.message)}\n`
        : "",
    )
    .join("");
}

/** Runs one command line (without `node` and the script name). Returns the exit code. */
export async function runCli(
  argv: readonly string[],
  ctx: CliContext,
): Promise<number> {
  const [command, ...args] = argv;
  try {
    if (
      command === undefined ||
      command === "help" ||
      command === "--help" ||
      command === "-h"
    ) {
      (command === undefined ? ctx.io.err : ctx.io.out)(USAGE);
      return command === undefined ? 2 : 0;
    }
    if (args.includes("--help") || args.includes("-h")) {
      ctx.io.out(USAGE);
      return 0;
    }
    switch (command) {
      case "reset-password":
        await cmdResetPassword(args, ctx);
        return 0;
      case "setup-code":
        await cmdSetupCode(args, ctx);
        return 0;
      case "sign-in":
        await cmdSignIn(args, ctx);
        return 0;
      case "housekeeping":
        return await cmdHousekeeping(args, ctx);
      case "seed-demo":
        await cmdSeedDemo(args, ctx);
        return 0;
      default:
        throw new UsageError(`Unknown command "${command}"`);
    }
  } catch (error) {
    if (error instanceof UsageError) {
      ctx.io.err(`error: ${error.message}\n\n${USAGE}`);
      return 2;
    }
    const message = isAppError(error)
      ? error.message
      : error instanceof Error
        ? error.message
        : String(error);
    ctx.io.err(`error: ${message}\n${issueLines(error)}`);
    return 1;
  }
}
