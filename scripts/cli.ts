/**
 * Bindex admin command-line tool.
 *
 * Bundled by `npm run build:scripts` to dist/cli.cjs, so it runs in the
 * production image next to the app:
 *
 *   docker compose exec app node dist/cli.cjs --help
 *
 * This file only wires the commands (scripts/cli/run.ts) to the real process:
 * argv, standard input and output, the DATABASE_URL pool and the exit code.
 * The bundle resolves "server-only" to its empty module (esbuild's
 * react-server condition), keeps native modules external, and loads the
 * housekeeping code (which needs sharp) only for the housekeeping command.
 */

import { readSecret } from "./cli/io";
import { type CliContext, runCli } from "./cli/run";

const context: CliContext = {
  io: {
    out: (text) => void process.stdout.write(text),
    err: (text) => void process.stderr.write(text),
    readSecret: (prompt, options) =>
      readSecret(
        process.stdin,
        (text) => void process.stderr.write(text),
        prompt,
        options,
      ),
  },
  getDb: async () => {
    const { getEnv } = await import("@/server/env");
    getEnv(); // a clear message when DATABASE_URL is missing or malformed
    return (await import("@/server/db/client")).getDb();
  },
  publicBaseUrl: () => process.env.PUBLIC_BASE_URL?.trim() || undefined,
  environment: () => process.env,
};

async function main(): Promise<number> {
  try {
    return await runCli(process.argv.slice(2), context);
  } finally {
    // Close the pool so the process can end.
    try {
      await (await import("@/server/db/client")).closeDb();
    } catch {
      // nothing to close
    }
  }
}

main().then(
  (code) => process.exit(code),
  (error) => {
    process.stderr.write(
      `error: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(1);
  },
);
