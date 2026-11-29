import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cp, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "pg";
import { runMigrations } from "../scripts/migrate-core";
import {
  type FakeMode,
  type FakeZebra,
  startFakeZebra,
} from "../test/helpers/fake-zebra";
import { PUBLIC_BASE_URL } from "./support/env";

/**
 * Brings the whole stack up for the suite, and returns the function that takes
 * it down again:
 *
 *  1. refuses unless E2E_DATABASE_URL names a database ending in _e2e (it is
 *     wiped), empties it and applies the repository's own migrations;
 *  2. starts the fake Zebra printer, plus a small control interface so specs
 *     (which run in another process) can read what it received;
 *  3. lays out the production build the way the Docker image does (standalone
 *     server, .next/static, public) in a temporary folder and starts it on a
 *     free port with a temporary media folder;
 *  4. reads the one-time setup code from the server's output.
 *
 * It never builds: a missing build is one sentence telling the person to run
 * "npm run build".
 */

const ROOT = resolve(__dirname, "..");
const STARTUP_TIMEOUT_MS = 90_000;

type Started = {
  server?: ChildProcess;
  serverLog: string[];
  fake?: FakeZebra;
  control?: Server;
  tmp?: string;
};

function databaseName(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("E2E_DATABASE_URL is not a valid postgres:// URL.");
  }
  return decodeURIComponent(parsed.pathname.replace(/^\//, ""));
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function requireBuild(): Promise<void> {
  const needed = [
    join(ROOT, ".next", "standalone", "server.js"),
    join(ROOT, ".next", "static"),
    join(ROOT, ".next", "BUILD_ID"),
  ];
  for (const path of needed) {
    if (!(await exists(path))) {
      throw new Error(
        'There is no production build to test. Run "npm run build" first, then "npm run e2e".',
      );
    }
  }
}

/** Drops and recreates the schemas, creating the database first when absent. */
async function resetDatabase(url: string): Promise<void> {
  const connect = async (target: string) => {
    const client = new Client({ connectionString: target });
    await client.connect();
    return client;
  };
  let client: Client;
  try {
    client = await connect(url);
  } catch (error) {
    if ((error as { code?: string }).code !== "3D000") throw error;
    const admin = new URL(url);
    const name = databaseName(url);
    admin.pathname = "/postgres";
    const maintenance = await connect(admin.toString());
    try {
      await maintenance.query(`create database "${name.replace(/"/g, '""')}"`);
    } finally {
      await maintenance.end();
    }
    client = await connect(url);
  }
  try {
    await client.query("drop schema if exists drizzle cascade");
    await client.query("drop schema if exists public cascade");
    await client.query("create schema public");
  } finally {
    await client.end();
  }
}

async function freePort(): Promise<number> {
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

function startControl(fake: FakeZebra): Promise<Server> {
  const server = createServer(async (request, response) => {
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    try {
      if (request.method === "GET" && request.url === "/state") {
        send(200, {
          host: fake.host,
          port: fake.port,
          mode: fake.mode,
          labels: fake.labelBlocks(),
          files: Object.fromEntries(
            [...fake.state.files.entries()].sort(([a], [b]) =>
              a.localeCompare(b),
            ),
          ),
          connections: fake.jobs.length,
        });
      } else if (request.method === "POST" && request.url === "/clear") {
        fake.clearJobs();
        send(200, {});
      } else if (request.method === "POST" && request.url === "/mode") {
        let text = "";
        for await (const chunk of request) text += chunk;
        const { mode } = JSON.parse(text) as { mode: FakeMode };
        await fake.setMode(mode);
        send(200, { mode: fake.mode });
      } else {
        send(404, { error: "not found" });
      }
    } catch (error) {
      send(500, { error: String(error) });
    }
  });
  return new Promise((resolveServer, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolveServer(server));
  });
}

/** The server's environment: the process's own, minus anything that would leak in. */
function serverEnvironment(extra: Record<string, string>): NodeJS.ProcessEnv {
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

async function waitFor<T>(
  what: string,
  probe: () => Promise<T | undefined> | T | undefined,
  started: Started,
): Promise<T> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  for (;;) {
    const value = await probe();
    if (value !== undefined) return value;
    if (started.server?.exitCode != null) {
      throw new Error(
        `The app server exited (code ${started.server.exitCode}) while waiting for ${what}.\n${tail(started)}`,
      );
    }
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}.\n${tail(started)}`);
    }
    await new Promise((done) => setTimeout(done, 150));
  }
}

function tail(started: Started): string {
  return `--- server output (last lines) ---\n${started.serverLog.join("").split("\n").slice(-30).join("\n")}`;
}

async function stopServer(child: ChildProcess | undefined): Promise<void> {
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

async function teardown(started: Started): Promise<void> {
  await stopServer(started.server);
  await started.fake?.close();
  await new Promise<void>((done) => {
    if (started.control) started.control.close(() => done());
    else done();
  });
  try {
    await mkdir(join(ROOT, "test-results"), { recursive: true });
    await writeFile(
      join(ROOT, "test-results", "server.log"),
      started.serverLog.join(""),
    );
  } catch {
    // The log is a convenience for debugging a failed run.
  }
  if (started.tmp) await rm(started.tmp, { recursive: true, force: true });
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  const databaseUrl = process.env.E2E_DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error(
      "E2E_DATABASE_URL is not set. Point it at a throw-away database whose name ends in _e2e, for example postgres://bindex@127.0.0.1:5432/bindex_e2e.",
    );
  }
  if (!databaseName(databaseUrl).endsWith("_e2e")) {
    throw new Error(
      `Refusing to run: the database name must end in _e2e because the suite wipes it (got "${databaseName(databaseUrl)}").`,
    );
  }
  await requireBuild();

  const started: Started = { serverLog: [] };
  try {
    await resetDatabase(databaseUrl);
    await runMigrations({
      url: databaseUrl,
      folder: join(ROOT, "drizzle"),
      waitSeconds: 30,
      log: () => {},
    });

    started.fake = await startFakeZebra();
    started.control = await startControl(started.fake);
    const controlAddress = started.control.address();
    const controlPort =
      typeof controlAddress === "object" && controlAddress
        ? controlAddress.port
        : 0;

    // The layout of the Docker image: the standalone server, with .next/static
    // and public beside it. Copied, so the build output itself is never touched
    // (the server writes a cache next to itself).
    started.tmp = await mkdtemp(join(tmpdir(), "bindex-e2e-"));
    const appDir = join(started.tmp, "app");
    const mediaDir = join(started.tmp, "media");
    await cp(join(ROOT, ".next", "standalone"), appDir, { recursive: true });
    await cp(join(ROOT, ".next", "static"), join(appDir, ".next", "static"), {
      recursive: true,
    });
    await cp(join(ROOT, "public"), join(appDir, "public"), {
      recursive: true,
    });
    await mkdir(mediaDir, { recursive: true });

    const port = await freePort();
    const server = spawn(process.execPath, ["server.js"], {
      cwd: appDir,
      env: serverEnvironment({
        PORT: String(port),
        DATABASE_URL: databaseUrl,
        MEDIA_DIR: mediaDir,
        PUBLIC_BASE_URL,
      }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    started.server = server;
    const collect = (chunk: Buffer) => {
      started.serverLog.push(chunk.toString());
    };
    server.stdout?.on("data", collect);
    server.stderr?.on("data", collect);

    const appUrl = `http://127.0.0.1:${port}`;
    const setupCode = await waitFor(
      "the one-time setup code in the server output",
      () =>
        /FIRST-RUN SETUP[\s\S]*?\b([0-9A-Z]{4}-[0-9A-Z]{4})\b/.exec(
          started.serverLog.join(""),
        )?.[1],
      started,
    );
    await waitFor(
      "the app to answer /api/health",
      async () => {
        try {
          const response = await fetch(`${appUrl}/api/health`);
          return response.ok ? true : undefined;
        } catch {
          return undefined;
        }
      },
      started,
    );

    process.env.E2E_APP_URL = appUrl;
    process.env.E2E_SETUP_CODE = setupCode;
    process.env.E2E_OWNER_PASSWORD = `e2e-${randomBytes(12).toString("hex")}`;
    process.env.E2E_PRINTER_CONTROL = `http://127.0.0.1:${controlPort}`;
    process.env.E2E_PRINTER_PORT = String(started.fake.port);
  } catch (error) {
    await teardown(started);
    throw error;
  }
  return () => teardown(started);
}
