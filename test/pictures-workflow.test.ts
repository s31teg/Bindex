import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * .github/workflows/pictures.yml, read as text (the repository has no YAML
 * package), the way test/ci-workflow.test.ts reads ci.yml. The workflow is the
 * pixel guard's trigger: if it stops running, or runs with more than it needs,
 * nothing else says so. These tests pin what it triggers on, what it may do,
 * which commit it compares with and that it calls the one script a person runs.
 */

/** GitHub's expression, written so that it is not taken for a template. */
const expr = (inner: string) => `\${{ ${inner} }}`;

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const TEXT = read(".github/workflows/pictures.yml");
const LINES = TEXT.split("\n");

/** The workflow without its comments, so that a word in one cannot count as a use. */
const CODE = LINES.map((line) =>
  line.replace(/^(\s*)#.*$/, "$1").replace(/\s+#\s.*$/, ""),
)
  .filter((line) => line.trim() !== "")
  .join("\n");

/** The list items under `key:` at an indent, up to the next line that is not deeper or not a list item. */
function listUnder(text: string, header: RegExp): string[] {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => header.test(line));
  if (start < 0) return [];
  const indent = /^ */.exec(lines[start])?.[0].length ?? 0;
  const items: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const match = new RegExp(`^ {${indent + 2}}- (.*)$`).exec(line);
    if (!match) break;
    items.push(match[1].replace(/^"(.*)"$/, "$1"));
  }
  return items;
}

/** The text of one top-level block: from `key:` to the next key at column 0. */
function topLevel(text: string, key: string): string {
  const lines = text.split("\n");
  const start = lines.indexOf(`${key}:`);
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^\S/.test(line));
  return (end < 0 ? rest : rest.slice(0, end)).join("\n");
}

/** What may follow a block's marker: `|` or `>`, `+`/`-` and a digit 1 to 9 in either order, a comment. */
const BLOCK_MARKER = /^[|>](?:[+-][1-9]?|[1-9][+-]?)?(?:\s+#.*)?\s*$/;

/**
 * The value of a one-line `run:`: a quoted value up to its closing quote, a
 * plain one without its trailing ` # comment` (a comment is a comment only
 * there; in a block `#` is content and is never cut).
 */
function oneLineValue(first: string): string {
  const quoted = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')\s*(?:#.*)?$/.exec(first);
  if (quoted) return quoted[1];
  return first.replace(/\s+#.*$/, "");
}

/**
 * The values of every `run:` in a workflow as written, one string each: the
 * text after `run:` on its line, and for a block (`|`, `>`, with `+`, `-` and
 * an indentation digit, and a comment after the marker) the lines indented
 * deeper than the key, up to the first line that is not. Nothing is stripped
 * from a block's lines: GitHub fills in an expression in a `#` line too.
 */
function runValues(text: string): string[] {
  const lines = text.split("\n");
  const values: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    const match = /^(\s*)(?:- )?run:\s*(.*)$/.exec(lines[index]);
    if (!match) continue;
    // The key's own column: a list item's `run:` sits two columns after its dash.
    const indent = lines[index].indexOf("run:");
    const first = match[2];
    if (BLOCK_MARKER.test(first)) {
      const body: string[] = [];
      for (const line of lines.slice(index + 1)) {
        const depth = /^ */.exec(line)?.[0].length ?? 0;
        if (line.trim() !== "" && depth <= indent) break;
        body.push(line.trim());
      }
      values.push(body.filter((line) => line !== "").join("\n"));
    } else {
      values.push(oneLineValue(first));
    }
  }
  return values;
}

/** The run values that hold a GitHub expression. */
function expressionsInCommands(text: string): string[] {
  return runValues(text).filter((value) => value.includes("${{"));
}

const PATHS = [
  "src/lib/part-picture/**",
  "src/server/part-pictures/**",
  "package-lock.json",
  "test/picture-baseline.test.ts",
  "test/helpers/picture-record.ts",
  "test/helpers/picture-samples.ts",
  "scripts/check-pictures.sh",
  ".github/workflows/pictures.yml",
  "parts/**",
];

describe("the pictures workflow file is one GitHub can read", () => {
  it("writes no one-line value that holds a colon and a space", () => {
    const offending = LINES.map((line, index) => ({ line, number: index + 1 }))
      .filter(({ line }) => {
        const value = /^\s*(?:-\s+)?[A-Za-z_-]+:\s+(.*)$/.exec(line)?.[1];
        if (value === undefined) return false;
        const plain = value.trim();
        if (/^[|>'"[{#]/.test(plain) || plain === "") return false;
        return /:\s/.test(plain.replace(/\s+#.*$/, ""));
      })
      .map(({ line, number }) => `${number}: ${line.trim()}`);
    expect(offending).toEqual([]);
  });

  it("indents with spaces only, in steps of two", () => {
    expect(TEXT).not.toContain("\t");
    for (const line of LINES) {
      expect((/^ */.exec(line)?.[0].length ?? 0) % 2, line).toBe(0);
    }
  });
});

describe("what triggers the pictures workflow", () => {
  const on = topLevel(CODE, "on");

  it("is a pull request (opened, pushed to, reopened) and a push to main, and nothing else", () => {
    expect(on).toMatch(
      /^ {2}pull_request:\n {4}types: \[opened, synchronize, reopened\]\n {4}paths:\n/,
    );
    expect(on).toMatch(/\n {2}push:\n {4}branches:\n {6}- main\n {4}paths:\n/);
    expect(on.match(/^ {2}[a-z_]+:/gm)).toEqual(["  pull_request:", "  push:"]);
  });

  it("is never pull_request_target, nor started by another workflow, a schedule or by hand", () => {
    for (const word of [
      "pull_request_target",
      "workflow_run",
      "workflow_dispatch",
      "workflow_call",
      "schedule",
      "issue_comment",
    ]) {
      expect(CODE, word).not.toContain(word);
    }
  });

  it("runs only when the engine, the guard or the library changes, the same paths for a pull request and a push", () => {
    const forPull = listUnder(
      on,
      /^ {4}paths:$/, // the first `paths:` is the pull request's
    );
    const pushStart = on.indexOf("\n  push:");
    const forPush = listUnder(on.slice(pushStart + 1), /^ {4}paths:$/);
    expect(forPull).toEqual(PATHS);
    expect(forPush).toEqual(PATHS);
  });

  it("names the files that the script copies into the base, and files that exist", () => {
    const script = read("scripts/check-pictures.sh");
    const guard = /^GUARD_FILES="([^"]*)"/m.exec(script)?.[1]?.split(" ") ?? [];
    expect(guard.length).toBeGreaterThan(0);
    for (const file of guard) expect(PATHS, file).toContain(file);
    for (const path of PATHS.filter((p) => !p.includes("*"))) {
      expect(existsSync(join(ROOT, path)), path).toBe(true);
    }
    for (const folder of ["src/lib/part-picture", "src/server/part-pictures"]) {
      expect(existsSync(join(ROOT, folder)), folder).toBe(true);
    }
  });
});

describe("what the pictures workflow may do", () => {
  it("has the permission to read the code, stated once at the top, and no other", () => {
    expect(topLevel(CODE, "permissions")).toBe("  contents: read");
    expect(CODE.match(/\bpermissions:/g)).toHaveLength(1);
  });

  it("uses no secret and no token", () => {
    expect(CODE).not.toMatch(/\bsecrets\b|GITHUB_TOKEN|\bgithub\.token\b/);
    expect(CODE).not.toMatch(/\btoken:/);
  });

  it("leaves no credentials in the checkout, and fetches the history the base commit is in", () => {
    expect(CODE).toMatch(
      /- uses: actions\/checkout@v7\n {8}with:\n {10}fetch-depth: 0\n {10}persist-credentials: false\n/,
    );
  });

  it("uses only actions that ci.yml uses, at the same version", () => {
    const uses = (text: string) =>
      [...text.matchAll(/^\s*(?:- )?uses:\s*(\S+)/gm)].map((m) => m[1]);
    const ci = new Set(uses(read(".github/workflows/ci.yml")));
    const mine = uses(CODE);
    expect(mine.length).toBeGreaterThan(0);
    for (const action of mine) expect(ci.has(action), action).toBe(true);
    expect(mine).toEqual(["actions/checkout@v7", "actions/setup-node@v7"]);
  });

  it("has a time limit of 30 minutes", () => {
    const limit = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(CODE)?.[1]);
    expect(limit).toBe(30);
  });

  it("lets a newer run of the same pull request cancel an older one, and never cancels the run of a push to main", () => {
    // Only the pull_request event cancels. A group runs one at a time and
    // drops a waiting run for a newer one, so a push has a group of its own:
    // its commit's.
    expect(topLevel(CODE, "concurrency")).toBe(
      `  group: pictures-${expr("github.workflow")}-${expr("github.event_name == 'pull_request' && github.ref || github.sha")}\n  cancel-in-progress: ${expr("github.event_name == 'pull_request'")}`,
    );
    expect(CODE).not.toMatch(/cancel-in-progress: true/);
  });

  it("has one job, on a hosted runner", () => {
    expect(topLevel(CODE, "jobs").match(/^ {2}[a-z-]+:$/gm)).toEqual([
      "  pictures:",
    ]);
    expect(CODE).toContain("runs-on: ubuntu-latest");
    expect(CODE).not.toContain("self-hosted");
  });

  it("puts no expression into a command, in a one-line run or a block", () => {
    // A value from an event reaches a shell only through env:, never as text of a command.
    // The file as written, comments included: `#` inside a block is content.
    expect(runValues(TEXT).length).toBeGreaterThan(0);
    expect(expressionsInCommands(TEXT)).toEqual([]);
  });
});

describe("the check that no expression is put into a command", () => {
  const step = (run: string) =>
    `jobs:\n  a:\n    steps:\n      - name: x\n${run}\n`;
  const title = expr("github.event.pull_request.title");
  const sha = expr("github.sha");

  it("finds an expression in a one-line run", () => {
    const text = step(`        run: echo ${expr("github.head_ref")}`);
    expect(expressionsInCommands(text)).toHaveLength(1);
  });

  it("finds one in a block run (|), on any line of it", () => {
    const text = step(
      `        run: |\n          echo one\n          echo ${title}\n          echo three`,
    );
    expect(expressionsInCommands(text)).toHaveLength(1);
  });

  it("finds one in a folded run (>), and in the |-, |+, >- and >+ forms", () => {
    for (const marker of [">", "|-", ">+", "|+", ">-"]) {
      const text = step(
        `        run: ${marker}\n          sh scripts/x.sh\n            "${expr("github.ref_name")}"`,
      );
      expect(expressionsInCommands(text), marker).toHaveLength(1);
    }
  });

  it("finds one after ' # ' on a line inside a block, where # is content", () => {
    const text = step(
      `        run: |\n          echo one\n          echo two # ${title}\n          echo three`,
    );
    expect(expressionsInCommands(text)).toHaveLength(1);
  });

  it("finds one on a line that starts with # inside a block", () => {
    const text = step(
      `        run: |\n          echo one\n          # ${title}\n          echo three`,
    );
    expect(expressionsInCommands(text)).toHaveLength(1);
  });

  it("finds one in a block with an indentation indicator (|2, >1-, |+2) and a comment after the marker", () => {
    for (const marker of ["|2", ">1-", "|+2", "|2 # note"]) {
      const text = step(
        `        run: ${marker}\n            echo one\n            echo ${sha}`,
      );
      expect(expressionsInCommands(text), marker).toHaveLength(1);
    }
  });

  it("finds one in a run that starts a list item", () => {
    expect(
      expressionsInCommands(`steps:\n  - run: echo ${sha}\n`),
    ).toHaveLength(1);
    expect(
      expressionsInCommands(`steps:\n  - run: |\n      echo ${sha}\n`),
    ).toHaveLength(1);
  });

  it("finds one in a run whose value is quoted", () => {
    expect(
      expressionsInCommands(`steps:\n  - run: "echo ${sha}"\n`),
    ).toHaveLength(1);
  });

  it("accepts an expression in env: beside a run that uses the variable", () => {
    const text = step(
      `        env:\n          BASE: ${expr("github.event.before")}\n        run: |\n          sh scripts/x.sh "$BASE"\n          echo done`,
    );
    expect(expressionsInCommands(text)).toEqual([]);
  });

  it("stops a block where the next key starts, so an expression after it is not a command", () => {
    const text = step(
      `        run: |\n          echo one\n        env:\n          BASE: ${sha}`,
    );
    expect(runValues(text)).toEqual(["echo one"]);
    expect(expressionsInCommands(text)).toEqual([]);
  });
});

describe("which commit the pictures workflow compares with", () => {
  const base = /^ {6}BASE: (.*)$/m.exec(CODE)?.[1] ?? "";

  it("is the pull request's base commit for a pull request, and the commit before for a push", () => {
    expect(base).toBe(
      expr(
        "github.event_name == 'pull_request' && github.event.pull_request.base.sha || github.event.before",
      ),
    );
  });

  it("is the one the script is given, as a quoted variable", () => {
    expect(CODE).toMatch(/^ {8}run: sh scripts\/check-pictures\.sh "\$BASE"$/m);
    expect(CODE.match(/run: .*check-pictures\.sh/g)).toHaveLength(1);
  });

  it("is run after the packages are installed, with the Node the other workflows use", () => {
    expect(CODE.indexOf("run: npm ci")).toBeGreaterThan(-1);
    expect(CODE.indexOf("run: npm ci")).toBeLessThan(
      CODE.indexOf("run: sh scripts/check-pictures.sh"),
    );
    const node = (text: string) => /node-version: (\d+)/.exec(text)?.[1];
    expect(node(CODE)).toBe(node(read(".github/workflows/ci.yml")));
  });
});
