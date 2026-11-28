import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { withDatabase } from "../test/helpers/db";
import {
  applyAndCount,
  countAppliedMigrations,
  parseWaitSeconds,
  runMigrations,
  waitForDatabase,
} from "./migrate-core";

const ENTRY = fileURLToPath(new URL("./migrate.ts", import.meta.url));
const MIGRATIONS = fileURLToPath(new URL("../drizzle", import.meta.url));
// Nothing listens on port 1.
const UNREACHABLE = "postgres://bindex@127.0.0.1:1/bindex";
const serverUrl = process.env.TEST_DATABASE_URL?.trim();

const quiet = () => {};

/** How many migrations the folder holds, from its journal. */
const JOURNAL_LENGTH = (
  JSON.parse(
    readFileSync(join(MIGRATIONS, "meta", "_journal.json"), "utf8"),
  ) as {
    entries: unknown[];
  }
).entries.length;

/** Runs the real entry point in its own process, as the migrate container does. */
function runEntry(env: Record<string, string>) {
  return spawnSync(process.execPath, ["--import", "tsx", ENTRY], {
    env: { NODE_ENV: "test", PATH: process.env.PATH ?? "", ...env },
    encoding: "utf8",
    timeout: 60_000,
  });
}

describe("parseWaitSeconds", () => {
  it("defaults to 60 when unset or empty", () => {
    expect(parseWaitSeconds(undefined)).toBe(60);
    expect(parseWaitSeconds("")).toBe(60);
    expect(parseWaitSeconds("  ")).toBe(60);
  });

  it("accepts non-negative integers, including 0", () => {
    expect(parseWaitSeconds("0")).toBe(0);
    expect(parseWaitSeconds("5")).toBe(5);
    expect(parseWaitSeconds(" 120 ")).toBe(120);
  });

  it("rejects anything else rather than waiting for ever", () => {
    for (const bad of [
      "abc",
      "-1",
      "2.5",
      "1e3",
      "10s",
      "NaN",
      "99999999999999999999",
    ]) {
      expect(() => parseWaitSeconds(bad), bad).toThrow(/DB_WAIT_SECONDS/);
    }
  });
});

describe("waitForDatabase", () => {
  const failing = (code: string | undefined, message: string) => ({
    calls: 0,
    query() {
      this.calls += 1;
      return Promise.reject(Object.assign(new Error(message), { code }));
    },
  });

  it.each([
    ["3D000", 'database "nope" does not exist', /does not exist/],
    ["28P01", 'password authentication failed for user "bindex"', /password/],
    ["28000", 'role "ghost" does not exist', /user was refused/],
  ])("fails at once on SQLSTATE %s instead of waiting out the deadline", async (code, message, hint) => {
    const pool = failing(code, message);
    const started = Date.now();
    await expect(waitForDatabase(pool, 60, quiet)).rejects.toThrow(hint);
    expect(pool.calls).toBe(1);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it("explains that PostgreSQL keeps the password it was first started with", async () => {
    const pool = failing(
      "28P01",
      'password authentication failed for user "bindex"',
    );
    const error = await waitForDatabase(pool, 60, quiet).catch((e) => e);
    const message = (error as Error).message;
    expect(message).toContain("(28P01)");
    expect(message).toContain("keeps the password it was first started with");
    expect(message).toContain(
      "changing POSTGRES_PASSWORD later does not change it",
    );
    // The three ways out.
    expect(message).toContain("Put the original password back");
    // psql asks for the new password itself, so nothing needs quoting. The old
    // form put the password inside double quotes, where the shell changes $,
    // backticks and backslashes.
    expect(message).toContain(
      "docker compose exec db psql -U bindex -c '\\password bindex'",
    );
    expect(message).not.toContain("ALTER USER");
    expect(message).toContain("docker compose down -v");
    // The original reason from the server is still there.
    expect(message).toContain(
      'password authentication failed for user "bindex"',
    );
  });

  describe("when the host name does not resolve", () => {
    const lookup = (code: string, hostname: string) => ({
      query() {
        return Promise.reject(
          Object.assign(new Error(`getaddrinfo ${code} ${hostname}`), {
            code,
            hostname,
          }),
        );
      },
    });

    it.each([
      "ENOTFOUND",
      "EAI_AGAIN",
    ])("names the host that was read, and what a URL-unsafe password does (%s)", async (code) => {
      const error = await waitForDatabase(lookup(code, "ss"), 0, quiet).catch(
        (e) => e,
      );
      const message = (error as Error).message;
      expect(message).toContain(
        `not reachable after 0s (last error: getaddrinfo ${code} ss)`,
      );
      expect(message).toContain(
        'The host name in DATABASE_URL was read as "ss".',
      );
      expect(message).toContain("(@ : / # ? % or a space)");
      expect(message).toContain("percent-encode it");
      expect(message).toContain("set PGPASSWORD");
    });

    it("takes the host from the message when the error carries no hostname", async () => {
      const pool = {
        query: () =>
          Promise.reject(
            Object.assign(new Error("getaddrinfo ENOTFOUND db.internal"), {
              code: "ENOTFOUND",
            }),
          ),
      };
      const error = await waitForDatabase(pool, 0, quiet).catch((e) => e);
      expect((error as Error).message).toContain('was read as "db.internal"');
    });

    it("adds nothing for other errors", async () => {
      const refused = failing(
        "ECONNREFUSED",
        "connect ECONNREFUSED 127.0.0.1:5432",
      );
      const error = await waitForDatabase(refused, 0, quiet).catch((e) => e);
      expect((error as Error).message).not.toContain("DATABASE_URL");
      expect((error as Error).message).not.toContain("PGPASSWORD");
    });

    it('reads the pasted-password URL of the bug report as host "ss"', async () => {
      // A raw p@ss/w:rd#1 in the URL: the real driver resolves "ss".
      await expect(
        runMigrations({
          url: "postgres://bindex:p@ss/w:rd#1@db:5432/bindex",
          folder: MIGRATIONS,
          waitSeconds: 0,
          log: quiet,
        }),
      ).rejects.toThrow(/was read as "ss"/);
    });
  });

  it("keeps retrying a refused connection until the deadline", async () => {
    const pool = failing("ECONNREFUSED", "connect ECONNREFUSED 127.0.0.1:5432");
    await expect(waitForDatabase(pool, 0, quiet)).rejects.toThrow(
      /not reachable after 0s/,
    );
    const starting = failing("57P03", "the database system is starting up");
    await expect(waitForDatabase(starting, 0, quiet)).rejects.toThrow(
      /not reachable after 0s/,
    );
  });
});

describe("countAppliedMigrations", () => {
  it("counts 0 for a new database, then the migrations that were applied", async () => {
    const client = new PGlite({ extensions: { pg_trgm } });
    try {
      // No drizzle schema at all.
      expect(await countAppliedMigrations(client)).toBe(0);
      // The schema without the table counts as 0 too.
      await client.exec("create schema drizzle");
      expect(await countAppliedMigrations(client)).toBe(0);
      await client.exec("drop schema drizzle");

      await migratePglite(drizzlePglite(client), {
        migrationsFolder: MIGRATIONS,
      });
      expect(JOURNAL_LENGTH).toBeGreaterThan(0);
      expect(await countAppliedMigrations(client)).toBe(JOURNAL_LENGTH);
    } finally {
      await client.close();
    }
  });
});

describe("applyAndCount, on the in-memory database", () => {
  /** An older release: the same folder without its newest migration. */
  function olderFolder(into: string): string {
    const older = join(into, "older");
    cpSync(MIGRATIONS, older, { recursive: true });
    const journalPath = join(older, "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf8"));
    journal.entries.pop();
    writeFileSync(journalPath, JSON.stringify(journal));
    return older;
  }

  it("says how many migrations were applied, then that there was nothing to apply", async () => {
    const scratch = mkdtempSync(join(tmpdir(), "bindex-applied-"));
    const client = new PGlite({ extensions: { pg_trgm } });
    try {
      const messages: string[] = [];
      const log = (message: string) => messages.push(message);
      const migrateFrom = (folder: string) => () =>
        migratePglite(drizzlePglite(client), { migrationsFolder: folder });

      // A new database: everything is applied.
      expect(
        await applyAndCount(client, migrateFrom(olderFolder(scratch)), log),
      ).toBe("applied");
      expect(messages).toEqual([`applied ${JOURNAL_LENGTH - 1} migration(s)`]);

      // The update: only the missing one is counted.
      messages.length = 0;
      expect(await applyAndCount(client, migrateFrom(MIGRATIONS), log)).toBe(
        "applied",
      );
      expect(messages).toEqual(["applied 1 migration(s)"]);

      // Nothing new: no count, and the other line.
      messages.length = 0;
      expect(await applyAndCount(client, migrateFrom(MIGRATIONS), log)).toBe(
        "nothing-to-apply",
      );
      expect(messages).toEqual([
        "nothing to apply: the database is up to date",
      ]);
    } finally {
      await client.close();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it("counts every migration on a new database", async () => {
    const client = new PGlite({ extensions: { pg_trgm } });
    try {
      const messages: string[] = [];
      await applyAndCount(
        client,
        () =>
          migratePglite(drizzlePglite(client), {
            migrationsFolder: MIGRATIONS,
          }),
        (message) => messages.push(message),
      );
      expect(messages).toEqual([`applied ${JOURNAL_LENGTH} migration(s)`]);
    } finally {
      await client.close();
    }
  });
});

/**
 * A stand-in for PostgreSQL that asks for a clear-text password, keeps what it
 * is given, then refuses it with 28P01. It is enough to see what the driver
 * sends, with no server installed.
 */
function passwordCatcher(): Promise<{
  port: number;
  password: () => string | null;
  close: () => Promise<void>;
}> {
  const received: string[] = [];
  const server: Server = createServer((socket) => {
    socket.on("error", () => {});
    let stage = 0;
    socket.on("data", (chunk) => {
      if (stage === 0) {
        stage = 1;
        // AuthenticationCleartextPassword.
        socket.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 3]));
      } else if (stage === 1 && chunk[0] === 0x70) {
        stage = 2;
        received.push(chunk.subarray(5, chunk.length - 1).toString("utf8"));
        const fields = Buffer.from(
          "SFATAL\0VFATAL\0C28P01\0Mpassword authentication failed\0\0",
        );
        const header = Buffer.alloc(5);
        header.write("E", 0);
        header.writeInt32BE(fields.length + 4, 1);
        socket.end(Buffer.concat([header, fields]));
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({
        port: typeof address === "object" && address ? address.port : 0,
        password: () => received[0] ?? null,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

describe("a database URL without a password, as Compose sets it up", () => {
  it("sends PGPASSWORD to the server exactly as typed", async () => {
    const password = "p@ss/w:rd#1 $x";
    const catcher = await passwordCatcher();
    vi.stubEnv("PGPASSWORD", password);
    try {
      await expect(
        runMigrations({
          url: `postgres://bindex@127.0.0.1:${catcher.port}/bindex`,
          folder: MIGRATIONS,
          waitSeconds: 0,
          log: quiet,
        }),
      ).rejects.toThrow(/the password was refused/);
      expect(catcher.password()).toBe(password);
    } finally {
      vi.unstubAllEnvs();
      await catcher.close();
    }
  });
});

describe("runMigrations", () => {
  it("fails with a readable message when the database is unreachable", async () => {
    await expect(
      runMigrations({
        url: UNREACHABLE,
        folder: MIGRATIONS,
        waitSeconds: 0,
        log: quiet,
      }),
    ).rejects.toThrow(/database not reachable after 0s/);
  });

  describe.skipIf(!serverUrl)("against a real server", () => {
    const name = `bindex_mig_${process.pid}_${Date.now()}`;
    const url = serverUrl ? withDatabase(serverUrl, name) : "";
    let scratch: string;

    beforeAll(async () => {
      scratch = mkdtempSync(join(tmpdir(), "bindex-migrate-"));
      const admin = new Client({ connectionString: serverUrl });
      await admin.connect();
      try {
        await admin.query(`CREATE DATABASE "${name}"`);
      } finally {
        await admin.end();
      }
    });

    afterAll(async () => {
      rmSync(scratch, { recursive: true, force: true });
      const admin = new Client({ connectionString: serverUrl });
      await admin.connect();
      try {
        await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      } finally {
        await admin.end();
      }
    });

    const tableCount = async () => {
      const client = new Client({ connectionString: url });
      await client.connect();
      try {
        const { rows } = await client.query(
          "select count(*)::int as n from pg_tables where schemaname = 'public'",
        );
        return rows[0].n as number;
      } finally {
        await client.end();
      }
    };

    it("fails at once for a database that does not exist, not after the whole wait", async () => {
      const started = Date.now();
      await expect(
        runMigrations({
          url: withDatabase(serverUrl ?? "", `${name}_missing`),
          folder: MIGRATIONS,
          waitSeconds: 30,
          log: quiet,
        }),
      ).rejects.toThrow(/does not exist/);
      expect(Date.now() - started).toBeLessThan(5000);
    });

    it("does nothing, successfully, for an empty migrations folder", async () => {
      const empty = join(scratch, "empty");
      mkdirSync(empty);
      const messages: string[] = [];
      const outcome = await runMigrations({
        url,
        folder: empty,
        waitSeconds: 5,
        log: (message) => messages.push(message),
      });
      expect(outcome).toBe("nothing-to-apply");
      expect(messages.join("\n")).toContain("nothing to apply");
      expect(await tableCount()).toBe(0);
    });

    it("applies every migration to a new database", async () => {
      const name3 = `${name}_new`;
      const admin = new Client({ connectionString: serverUrl });
      await admin.connect();
      try {
        await admin.query(`CREATE DATABASE "${name3}"`);
      } finally {
        await admin.end();
      }
      try {
        const first = runEntry({
          DATABASE_URL: withDatabase(serverUrl ?? "", name3),
          MIGRATIONS_DIR: MIGRATIONS,
          DB_WAIT_SECONDS: "5",
        });
        expect(first.status, first.stdout + first.stderr).toBe(0);
        expect(first.stdout).toContain(
          `applied ${JOURNAL_LENGTH} migration(s)`,
        );
        expect(first.stdout).not.toContain("nothing to apply");
      } finally {
        const cleanup = new Client({ connectionString: serverUrl });
        await cleanup.connect();
        try {
          await cleanup.query(
            `DROP DATABASE IF EXISTS "${name3}" WITH (FORCE)`,
          );
        } finally {
          await cleanup.end();
        }
      }
    });

    it("reports that there was nothing to apply, whatever ran before it", async () => {
      // Stands alone: it makes its own database current first, so it does not
      // depend on another test having run.
      await runMigrations({
        url,
        folder: MIGRATIONS,
        waitSeconds: 5,
        log: quiet,
      });
      const tables = await tableCount();
      expect(tables).toBeGreaterThan(10);

      const second = runEntry({
        DATABASE_URL: url,
        MIGRATIONS_DIR: MIGRATIONS,
        DB_WAIT_SECONDS: "5",
      });
      expect(second.status, second.stdout + second.stderr).toBe(0);
      expect(second.stdout).toContain(
        "nothing to apply: the database is up to date",
      );
      expect(second.stdout).not.toContain("migration(s)");
      expect(await tableCount()).toBe(tables);
    });

    it("returns what happened, and counts only the migrations still missing", async () => {
      const name2 = `${name}_part`;
      const admin = new Client({ connectionString: serverUrl });
      await admin.connect();
      try {
        await admin.query(`CREATE DATABASE "${name2}"`);
      } finally {
        await admin.end();
      }
      try {
        const url2 = withDatabase(serverUrl ?? "", name2);
        const messages: string[] = [];
        const log = (message: string) => messages.push(message);
        const run = (folder: string) =>
          runMigrations({ url: url2, folder, waitSeconds: 5, log });

        // An older release: the same folder without the newest migration.
        const older = join(scratch, "older");
        cpSync(MIGRATIONS, older, { recursive: true });
        const journalPath = join(older, "meta", "_journal.json");
        const journal = JSON.parse(readFileSync(journalPath, "utf8"));
        journal.entries.pop();
        writeFileSync(journalPath, JSON.stringify(journal));

        expect(await run(older)).toBe("applied");
        expect(messages).toContain(
          `applied ${JOURNAL_LENGTH - 1} migration(s)`,
        );

        // The update: only the missing one is counted.
        messages.length = 0;
        expect(await run(MIGRATIONS)).toBe("applied");
        expect(messages).toContain("applied 1 migration(s)");

        messages.length = 0;
        expect(await run(MIGRATIONS)).toBe("nothing-to-apply");
        expect(messages).toContain(
          "nothing to apply: the database is up to date",
        );
        expect(messages.join("\n")).not.toMatch(/applied \d+ migration/);
      } finally {
        const cleanup = new Client({ connectionString: serverUrl });
        await cleanup.connect();
        try {
          await cleanup.query(
            `DROP DATABASE IF EXISTS "${name2}" WITH (FORCE)`,
          );
        } finally {
          await cleanup.end();
        }
      }
    });
  });
});

describe("scripts/migrate.ts as a process", () => {
  it("exits 1 when DATABASE_URL is not set", () => {
    const result = runEntry({});
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("FAILED: DATABASE_URL is not set");
  });

  it("exits 1 straight away for a DB_WAIT_SECONDS that is not a number", () => {
    const result = runEntry({
      DATABASE_URL: UNREACHABLE,
      DB_WAIT_SECONDS: "soon",
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      "DB_WAIT_SECONDS must be a non-negative integer",
    );
  });

  it("exits 1 when the database stays unreachable for the whole wait", () => {
    const result = runEntry({
      DATABASE_URL: UNREACHABLE,
      DB_WAIT_SECONDS: "0",
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("database not reachable after 0s");
  });
});
