import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * scripts/check-pictures.sh in a throwaway git repository, with vitest and npm
 * replaced by stubs, so that no picture is drawn. The stub vitest writes what
 * it was called with, and where, to a log, so these tests can say which tree
 * the base was recorded in, which files that tree held and which tree the head
 * was checked in. (The real run is what the workflow does; the engine's own
 * tests and test/helpers/picture-record.test.ts cover the rest.)
 */

const SCRIPT = fileURLToPath(
  new URL("../scripts/check-pictures.sh", import.meta.url),
);
const SHELLS = ["/bin/sh", "/bin/dash"].filter((shell) => existsSync(shell));

const GUARD = [
  "test/picture-baseline.test.ts",
  "test/helpers/picture-record.ts",
  "test/helpers/picture-samples.ts",
];

let root: string;
let repo: string;
let scratch: string;
let log: string;

function git(...args: string[]) {
  const result = spawnSync(
    "git",
    [
      "-c",
      "commit.gpgsign=false",
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      ...args,
    ],
    {
      cwd: repo,
      encoding: "utf8",
      env: {
        NODE_ENV: "test",
        PATH: process.env.PATH ?? "",
        HOME: root,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
      },
    },
  );
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.trim();
}

function write(path: string, text: string, base = repo) {
  mkdirSync(join(base, path, ".."), { recursive: true });
  writeFileSync(join(base, path), text);
}

/**
 * A stand-in for vitest. For PICTURE_BASELINE=write:<file> it writes a record;
 * for check:<file> it reads it. STUB_FAIL=write or check makes that call fail.
 * It logs the call: the mode, the folder, and the guard's files as found there.
 */
const VITEST_STUB = `#!/bin/sh
mode=\${PICTURE_BASELINE%%:*}
file=\${PICTURE_BASELINE#*:}
{
  echo "call $mode in $(pwd -P)"
  echo "runner $0"
  echo "args $*"
  echo "database \${TEST_DATABASE_URL:-unset} \${DATABASE_URL:-unset}"
  echo "test $(cat test/picture-baseline.test.ts)"
  echo "engine $(cat src/engine.txt)"
  echo "file $file"
} >> "$LOG"
if [ "\${STUB_FAIL:-}" = "$mode" ]; then
  echo "stub vitest: $mode failed" >&2
  exit 1
fi
if [ "$mode" = write ]; then
  printf 'picture-version 2\\n' > "$file"
else
  [ -f "$file" ] || exit 3
  echo "stub vitest: checked against $(head -1 "$file")"
fi
`;

function setUpRepo() {
  git("init", "-q", "-b", "main");
  write(".gitignore", "node_modules\n");
  write("package-lock.json", '{"lockfileVersion":3}\n');
  write("src/engine.txt", "base engine\n");
  for (const file of GUARD) write(file, `base ${file}\n`);
  write("test/other.test.ts", "other\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
}

function run(
  shell: string,
  args: string[],
  extra: Record<string, string> = {},
) {
  return spawnSync(shell, [SCRIPT, ...args], {
    cwd: repo,
    encoding: "utf8",
    timeout: 30_000,
    env: {
      NODE_ENV: "test",
      PATH: `${join(root, "bin")}:${process.env.PATH ?? ""}`,
      HOME: root,
      TMPDIR: scratch,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      LOG: log,
      ...extra,
    },
  });
}

const calls = () => (existsSync(log) ? readFileSync(log, "utf8") : "");
const leftovers = () => readdirSync(scratch);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "bindex-pictures-"));
  repo = join(root, "repo");
  scratch = join(root, "tmp");
  log = join(root, "log.txt");
  for (const dir of [repo, scratch, join(root, "bin")]) mkdirSync(dir);
  setUpRepo();
  // The packages: a vitest and an npm that only log.
  const stub = join(repo, "node_modules/.bin/vitest");
  write("node_modules/.bin/vitest", VITEST_STUB);
  spawnSync("chmod", ["+x", stub]);
  // `npm ci` in the copy of the base installs a runner of its own: the same stub.
  write("stub-vitest", VITEST_STUB, root);
  spawnSync("chmod", ["+x", join(root, "stub-vitest")]);
  write(
    "bin/npm",
    `#!/bin/sh\necho "npm $* in $(pwd -P)" >> "${log}"\nmkdir -p node_modules/.bin && cp "${join(root, "stub-vitest")}" node_modules/.bin/vitest\n`,
    root,
  );
  spawnSync("chmod", ["+x", join(root, "bin/npm")]);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe.each(SHELLS)("scripts/check-pictures.sh under %s", (shell) => {
  it("asks for a base commit", () => {
    const result = run(shell, []);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Usage: sh scripts/check-pictures.sh");
    expect(calls()).toBe("");
  });

  it("does not take an option for a commit", () => {
    const result = run(shell, ["--help"]);
    expect(result.status).toBe(2);
    expect(calls()).toBe("");
  });

  it("says so in a sentence and passes when the base is forty zeros, what GitHub gives for a branch's first push", () => {
    const base = "0".repeat(40);
    const result = run(shell, [base]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("There is no commit before this push");
    expect(result.stdout).toContain("passes without comparing");
    expect(calls()).toBe("");
    expect(leftovers()).toEqual([]);
  });

  it.each([
    ["a typo in a branch name", "mian"],
    ["a branch that was not fetched", "origin/main"],
    ["a tag that does not exist", "v9.9.9"],
    ["a made-up hash", "1".repeat(40)],
    ["a hash of another length", "0".repeat(39)],
    ["forty zeros with something after them", `${"0".repeat(40)}0`],
  ])("fails with a sentence, exit 2 and nothing left behind when the base is %s", (_name, base) => {
    const result = run(shell, [base]);
    expect(result.status, result.stdout).toBe(2);
    expect(result.stderr).toContain(`There is no commit "${base}"`);
    expect(result.stderr).toContain("Fetch it");
    expect(result.stderr).toContain("check the name");
    expect(result.stderr).toContain("The pictures check did not run.");
    expect(result.stdout).not.toContain("passes");
    expect(calls()).toBe("");
    expect(leftovers()).toEqual([]);
  });

  it("records the base in a clean copy of the base commit that holds this tree's guard, then checks this tree", () => {
    const base = git("rev-parse", "HEAD");
    // The head: another engine, another guard, and an uncommitted change.
    write("src/engine.txt", "head engine\n");
    for (const file of GUARD) write(file, `head ${file}\n`);
    git("add", "-A");
    git("commit", "-q", "-m", "head");
    write("src/engine.txt", "head engine, not committed\n");
    write("src/untracked.txt", "only in the working tree\n");

    const result = run(shell, [base]);
    expect(result.status, result.stderr).toBe(0);

    const lines = calls().split("\n");
    const written = lines.indexOf(
      lines.find((l) => l.startsWith("call write")) ?? "",
    );
    expect(written).toBeGreaterThanOrEqual(0);
    const writeCall = lines.slice(written, written + 7).join("\n");
    // In a folder outside the repository, which is under TMPDIR.
    const folder = /call write in (.+)\n/.exec(writeCall)?.[1] ?? "";
    expect(folder.startsWith(realpathSync(scratch)), folder).toBe(true);
    expect(folder.startsWith(realpathSync(repo))).toBe(false);
    // The base's engine, this tree's test.
    expect(writeCall).toContain("engine base engine");
    expect(writeCall).toContain("test head test/picture-baseline.test.ts");
    // Run as the guard expects: only that test, no database, console not swallowed.
    expect(writeCall).toContain(
      "args run test/picture-baseline.test.ts --disableConsoleIntercept",
    );
    expect(writeCall).toContain("database unset unset");

    // The head is checked in the repository, as the working tree is.
    const checked = lines.findIndex((l) => l.startsWith("call check"));
    const checkCall = lines.slice(checked, checked + 7).join("\n");
    expect(checkCall).toContain(`call check in ${realpathSync(repo)}\n`);
    expect(checkCall).toContain("engine head engine, not committed");
    expect(checkCall).toContain("test head test/picture-baseline.test.ts");
    expect(checkCall).toMatch(/file .*base-record\.txt/);
    expect(result.stdout).toContain(
      "stub vitest: checked against picture-version 2",
    );

    // The summary: the time of both drawings, and the verdict.
    expect(result.stdout).toMatch(
      /Drawing took \d+ s for the base and \d+ s for this tree/,
    );
    expect(result.stdout).toContain("The pictures check passed.");
    // Nothing left behind, and nothing written in the repository.
    expect(leftovers()).toEqual([]);
    expect(git("status", "--porcelain")).toBe(
      "M src/engine.txt\n?? src/untracked.txt",
    );
  });

  it("takes any name for the base commit that git resolves", () => {
    const base = git("rev-parse", "HEAD");
    git("tag", "base-tag");
    write("src/engine.txt", "head engine\n");
    git("commit", "-q", "-am", "head");
    for (const name of ["base-tag", base.slice(0, 8), "HEAD~1"]) {
      const result = run(shell, [name]);
      expect(result.status, `${name}: ${result.stderr}`).toBe(0);
      expect(result.stdout, name).toContain("The pictures check passed.");
    }
  });

  it("uses this tree's packages when the base asks for the same, and installs the base's own when it does not", () => {
    const base = git("rev-parse", "HEAD");
    expect(run(shell, [base]).status).toBe(0);
    expect(calls()).not.toContain("npm ");

    write("package-lock.json", '{"lockfileVersion":3,"changed":true}\n');
    git("commit", "-q", "-am", "new packages");
    const result = run(shell, [base]);
    expect(result.status, result.stderr).toBe(0);
    expect(calls()).toMatch(/npm ci --no-audit --no-fund in .*base\n/);
    expect(leftovers()).toEqual([]);
  });

  it("draws the base with this tree's runner when the packages are the same", () => {
    const base = git("rev-parse", "HEAD");
    expect(run(shell, [base]).status).toBe(0);
    const runners = [...calls().matchAll(/^runner (.*)$/gm)].map((m) => m[1]);
    const own = join(repo, "node_modules/.bin/vitest");
    expect(runners.map((r) => realpathSync(r))).toEqual([
      realpathSync(own),
      realpathSync(own),
    ]);
  });

  it("draws the base with the runner installed in its copy, and this tree with its own, when the base's lockfile differs", () => {
    const base = git("rev-parse", "HEAD");
    write("package-lock.json", '{"lockfileVersion":3,"changed":true}\n');
    git("commit", "-q", "-am", "new packages");
    const result = run(shell, [base]);
    expect(result.status, result.stderr).toBe(0);
    const log = calls();
    const writeRunner = /call write in .*\nrunner (.*)\n/.exec(log)?.[1] ?? "";
    const checkRunner = /call check in .*\nrunner (.*)\n/.exec(log)?.[1] ?? "";
    // The base: the copy's own node_modules, installed there by npm ci.
    expect(writeRunner).toMatch(/\/base\/node_modules\/\.bin\/vitest$/);
    expect(
      [scratch, realpathSync(scratch)].some((dir) =>
        writeRunner.startsWith(dir),
      ),
    ).toBe(true);
    // The head: this tree's.
    expect(checkRunner).toBe(
      join(realpathSync(repo), "node_modules/.bin/vitest"),
    );
    // npm ci ran before the base was drawn.
    expect(log.indexOf("npm ci")).toBeLessThan(log.indexOf("call write"));
  });

  it("fails when npm ci leaves no runner in the base's copy", () => {
    const base = git("rev-parse", "HEAD");
    write("package-lock.json", '{"lockfileVersion":3,"changed":true}\n');
    git("commit", "-q", "-am", "new packages");
    write("bin/npm", "#!/bin/sh\nexit 0\n", root);
    spawnSync("chmod", ["+x", join(root, "bin/npm")]);
    const result = run(shell, [base]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("no vitest in the copy");
    expect(calls()).not.toContain("call");
    expect(leftovers()).toEqual([]);
  });

  it("fails when the base's pictures cannot be drawn, and leaves nothing behind", () => {
    const base = git("rev-parse", "HEAD");
    const result = run(shell, [base], { STUB_FAIL: "write" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "base commit's pictures could not be drawn",
    );
    expect(calls()).not.toContain("call check");
    expect(leftovers()).toEqual([]);
  });

  it("fails when the check fails, and leaves nothing behind", () => {
    const base = git("rev-parse", "HEAD");
    const result = run(shell, [base], { STUB_FAIL: "check" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("stub vitest: check failed");
    expect(result.stderr).toContain("FAILED: the pictures check did not pass");
    expect(result.stdout).toMatch(/Drawing took \d+ s for the base/);
    expect(result.stdout).not.toContain("The pictures check passed.");
    expect(leftovers()).toEqual([]);
  });

  it("refuses a temporary folder inside the repository", () => {
    const base = git("rev-parse", "HEAD");
    const inside = join(repo, "scratch");
    mkdirSync(inside);
    const result = run(shell, [base], { TMPDIR: inside });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("inside the repository");
    expect(readdirSync(inside)).toEqual([]);
  });

  it("asks for npm ci when there is no node_modules", () => {
    const base = git("rev-parse", "HEAD");
    rmSync(join(repo, "node_modules"), { recursive: true });
    const result = run(shell, [base]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("run npm ci first");
  });
});

describe("scripts/check-pictures.sh", () => {
  const script = readFileSync(SCRIPT, "utf8");

  it("names the files the guard is made of, and each exists", () => {
    const listed = /^GUARD_FILES="([^"]*)"/m.exec(script)?.[1]?.split(" ");
    expect(listed).toEqual(GUARD);
    for (const file of GUARD) {
      expect(
        existsSync(fileURLToPath(new URL(`../${file}`, import.meta.url))),
        file,
      ).toBe(true);
    }
  });

  it("makes no network request of its own and reads no secret", () => {
    const code = script
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("#"))
      .join("\n");
    expect(code).not.toMatch(
      /\b(curl|wget|ssh)\b|git (fetch|clone|pull|push)|https?:\/\//,
    );
    expect(code).not.toMatch(/TOKEN|SECRET|PASSWORD|secrets\./i);
  });
});
