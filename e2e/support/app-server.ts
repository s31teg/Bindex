import type { ChildProcess } from "node:child_process";
import net from "node:net";

/**
 * What starting an app server needs, shared by global setup and by the specs
 * that start a second server of their own (flow 93, which points a server at a
 * fake model). Nothing here knows about Playwright.
 */

export const STARTUP_TIMEOUT_MS = 90_000;

/** A process whose output is kept, so a failed wait can show its last lines. */
export type Watched = {
  server?: ChildProcess;
  serverLog: string[];
};

/** A port nobody listens on, on 127.0.0.1. */
export async function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolvePort(port));
    });
  });
}

/** The server's environment: the process's own, minus anything that would leak in. */
export function serverEnvironment(
  extra: Record<string, string>,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const name of [
    "ANTHROPIC_API_KEY",
    "BINDEX_VISION_MODEL",
    "TRUSTED_PROXY_HOPS",
    "LOG_LEVEL",
    "TEST_DATABASE_URL",
    "E2E_DATABASE_URL",
    // The suite runs the server as a home network: sign-in needed until a
    // spec turns it off (e2e/90-no-sign-in.spec.ts), with no Access settings.
    "BINDEX_SIGN_IN",
    "BINDEX_ACCESS_TEAM_DOMAIN",
    "BINDEX_ACCESS_AUD",
  ]) {
    delete env[name];
  }
  return {
    ...env,
    NODE_ENV: "production" as const,
    NEXT_TELEMETRY_DISABLED: "1",
    HOSTNAME: "127.0.0.1",
    ...extra,
  };
}

export function tail(watched: Watched): string {
  return `--- server output (last lines) ---\n${watched.serverLog.join("").split("\n").slice(-30).join("\n")}`;
}

/** Polls `probe` until it answers something other than undefined; fails when the server exits or time runs out. */
export async function waitFor<T>(
  what: string,
  probe: () => Promise<T | undefined> | T | undefined,
  watched: Watched,
): Promise<T> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  for (;;) {
    const value = await probe();
    if (value !== undefined) return value;
    if (watched.server?.exitCode != null) {
      throw new Error(
        `The app server exited (code ${watched.server.exitCode}) while waiting for ${what}.\n${tail(watched)}`,
      );
    }
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}.\n${tail(watched)}`);
    }
    await new Promise((done) => setTimeout(done, 150));
  }
}

/** Stops a child by its process number (SIGTERM, then SIGKILL after 5 s) and waits for it to exit. */
export async function stopServer(
  child: ChildProcess | undefined,
): Promise<void> {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((done) => {
    const kill = setTimeout(() => child.kill("SIGKILL"), 5000);
    child.once("exit", () => {
      clearTimeout(kill);
      done();
    });
    child.kill("SIGTERM");
  });
}
