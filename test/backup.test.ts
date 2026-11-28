import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * scripts/backup.sh with pg_dump replaced by a stub on PATH. The script runs
 * under every POSIX shell available here, because the bug this guards against
 * (`set -e` being switched off inside a function called on the left of `||`)
 * is POSIX behaviour and differs not at all between them.
 */

const SCRIPT = fileURLToPath(new URL("../scripts/backup.sh", import.meta.url));
const SHELLS = ["/bin/sh", "/bin/dash"].filter((shell) => existsSync(shell));

let root: string;
let bin: string;
let backups: string;
let media: string;

function stubPgDump(body: string) {
  const path = join(bin, "pg_dump");
  writeFileSync(path, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
}

/** A pg_dump that writes `content` to the -f file, then exits with `status`. */
function pgDumpWrites(content: string, status: number) {
  stubPgDump(`
while [ $# -gt 0 ]; do
  if [ "$1" = "-f" ]; then out=$2; fi
  shift
done
printf '%s' '${content}' > "$out"
exit ${status}`);
}

function env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    BACKUP_DIR: backups,
    MEDIA_DIR: media,
    BACKUP_KEEP: "2",
    BACKUP_ONCE: "1",
    ...extra,
  };
}

function run(shell: string, extra: Record<string, string> = {}) {
  return spawnSync(shell, [SCRIPT], {
    env: env(extra),
    encoding: "utf8",
    timeout: 20_000,
  });
}

/** An old artefact whose modification time orders it before any new one. */
function seed(name: string, ageSeconds: number) {
  const path = join(backups, name);
  writeFileSync(path, "old");
  const when = new Date(Date.now() - ageSeconds * 1000);
  utimesSync(path, when, when);
}

const listing = () => readdirSync(backups).sort();

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "bindex-backup-"));
  bin = join(root, "bin");
  backups = join(root, "backups");
  media = join(root, "media");
  for (const dir of [bin, backups, media]) mkdirSync(dir);
  writeFileSync(join(media, "photo.jpg"), "jpeg");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("scripts/backup.sh keeps its files private", () => {
  const script = readFileSync(SCRIPT, "utf8");

  it("sets umask 077 after set -u and before anything is written", () => {
    // Comments left out, so a word in one cannot count as a use.
    const code = script
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("#"))
      .join("\n");
    const setU = code.indexOf("set -u\n");
    const umask = code.indexOf("umask 077\n");
    expect(setU).toBeGreaterThan(-1);
    expect(umask).toBeGreaterThan(setU);
    for (const write of ["pg_dump -Fc", "tar -czf", "mv ", "rm -f "]) {
      expect(code.indexOf(write), write).toBeGreaterThan(umask);
    }
  });
});

describe.each(SHELLS)("scripts/backup.sh under %s", (shell) => {
  it("writes files only the owner can read, even from a permissive umask", () => {
    pgDumpWrites("dump", 0);
    // The caller's umask is 000. The script must not depend on it.
    const result = spawnSync(
      "/bin/sh",
      ["-c", 'umask 000; exec "$0" "$@"', shell, SCRIPT],
      { env: env(), encoding: "utf8", timeout: 20_000 },
    );

    expect(result.status, result.stderr).toBe(0);
    const files = listing();
    expect(files).toHaveLength(2);
    for (const name of files) {
      const mode = statSync(join(backups, name)).mode & 0o777;
      expect(mode.toString(8), name).toBe("600");
    }
  });

  it("makes the dumps and archives from before the umask change private too", () => {
    pgDumpWrites("dump", 0);
    // Written by an older script: readable by everyone.
    seed("db-20200101T000000Z.dump", 300);
    seed("media-20200101T000000Z.tar.gz", 300);
    seed("notes.txt", 300);
    for (const name of listing()) chmodSync(join(backups, name), 0o644);

    const result = run(shell, { BACKUP_KEEP: "5" });

    expect(result.status, result.stderr).toBe(0);
    const modeOf = (name: string) =>
      (statSync(join(backups, name)).mode & 0o777).toString(8);
    expect(modeOf("db-20200101T000000Z.dump")).toBe("600");
    expect(modeOf("media-20200101T000000Z.tar.gz")).toBe("600");
    // Every dump and archive in the folder, new ones included.
    for (const name of listing().filter((f) => /^(db|media)-/.test(f))) {
      expect(modeOf(name), name).toBe("600");
    }
    // Only the names the script writes are touched.
    expect(modeOf("notes.txt")).toBe("644");
  });

  it("makes old files private even when this run's backup fails", () => {
    pgDumpWrites("truncated", 1);
    seed("db-20200101T000000Z.dump", 300);
    chmodSync(join(backups, "db-20200101T000000Z.dump"), 0o644);

    const result = run(shell);

    expect(result.status).toBe(1);
    expect(
      statSync(join(backups, "db-20200101T000000Z.dump")).mode & 0o777,
    ).toBe(0o600);
  });

  it("writes both artefacts and rotates to BACKUP_KEEP", () => {
    pgDumpWrites("dump", 0);
    seed("db-20200101T000000Z.dump", 300);
    seed("db-20200102T000000Z.dump", 200);
    seed("media-20200101T000000Z.tar.gz", 300);
    seed("media-20200102T000000Z.tar.gz", 200);

    const result = run(shell);

    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/backup \d{8}T\d{6}Z done/);
    const files = listing();
    expect(files).toHaveLength(4);
    expect(files.filter((f) => f.endsWith(".tmp"))).toEqual([]);
    expect(files).toContain("db-20200102T000000Z.dump");
    expect(files).not.toContain("db-20200101T000000Z.dump");
    expect(files).toContain("media-20200102T000000Z.tar.gz");
    expect(files).not.toContain("media-20200101T000000Z.tar.gz");
  });

  it("fails loudly and keeps every older backup when pg_dump fails part-way", () => {
    pgDumpWrites("truncated", 1);
    seed("db-20200101T000000Z.dump", 300);
    seed("db-20200102T000000Z.dump", 200);
    seed("media-20200101T000000Z.tar.gz", 300);
    seed("media-20200102T000000Z.tar.gz", 200);
    const before = listing();

    const result = run(shell, { BACKUP_KEEP: "1" });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("backup FAILED");
    expect(result.stdout).not.toContain("done");
    // No truncated dump promoted, no leftover temp file, nothing rotated away.
    expect(listing()).toEqual(before);
  });

  it("fails and removes the new dump when the media archive cannot be made", () => {
    pgDumpWrites("dump", 0);
    seed("db-20200101T000000Z.dump", 300);
    seed("media-20200101T000000Z.tar.gz", 300);
    const before = listing();

    const result = run(shell, {
      MEDIA_DIR: join(root, "does-not-exist"),
      BACKUP_KEEP: "1",
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("backup FAILED");
    expect(result.stdout).not.toContain("done");
    expect(listing()).toEqual(before);
  });

  it("removes stale .tmp files left by an interrupted run", () => {
    pgDumpWrites("dump", 0);
    seed("db-20200101T000000Z.dump.tmp", 300);
    seed("media-20200101T000000Z.tar.gz.tmp", 300);

    const result = run(shell);

    expect(result.status).toBe(0);
    expect(listing().filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("rejects a BACKUP_KEEP that is not a positive integer", () => {
    pgDumpWrites("dump", 0);
    for (const bad of ["0", "abc", "-1", "2.5"]) {
      const result = run(shell, { BACKUP_KEEP: bad });
      expect(result.status, `BACKUP_KEEP=${bad}`).toBe(2);
      expect(result.stderr).toContain("BACKUP_KEEP");
    }
    expect(listing()).toEqual([]);
  });

  it("keeps looping and reports the failure when run as the service does", async () => {
    // The service calls backup() on the left of `||` in a loop. That is the
    // call shape in which `set -e` is ignored, so this is the regression test.
    pgDumpWrites("truncated", 1);
    const child = spawn(shell, [SCRIPT], {
      env: env({ BACKUP_ONCE: "" }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    const deadline = Date.now() + 15_000;
    while (!stderr.includes("backup FAILED") && Date.now() < deadline) {
      await new Promise((done) => setTimeout(done, 50));
    }
    child.kill("SIGKILL");
    // Killing the shell can orphan its `sleep`; it is harmless and short-lived.

    expect(stderr).toContain("backup FAILED");
    expect(stdout).not.toContain("done");
    expect(listing()).toEqual([]);
  }, 30_000);
});
