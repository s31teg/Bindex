import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * GitHub runs the end-to-end suite as parts: one job per number in the matrix,
 * each running `npm run e2e -- --shard=<number>/<total>`. If the matrix lists
 * fewer parts than the total says, the tests of the missing part run nowhere
 * and every job stays green. This reads .github/workflows/ci.yml as text (no
 * YAML package) and fails on that, and on the other settings the parts need.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const WORKFLOW = readFileSync(
  join(ROOT, ".github", "workflows", "ci.yml"),
  "utf8",
);

/** GitHub's expression for the part's number, written so it is not a template. */
const SHARD = "$" + "{{ matrix.shard }}";

/** The lines of the job `e2e`: from its key to the next key at the same depth. */
function e2eJobLines(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => /^ {2}e2e:\s*$/.test(line));
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {0,2}\S/.test(line));
  return end < 0 ? rest : rest.slice(0, end);
}

/** A line's text without a trailing comment. */
function code(line: string): string {
  return line.replace(/^(\s*)#.*$/, "").replace(/\s+#\s.*$/, "");
}

/** The step around line `index`: from its `- ` line to the next step's. */
function stepRange(lines: string[], index: number): [number, number] {
  let first = index;
  while (first > 0 && !/^ {6}- /.test(lines[first])) first--;
  let last = index + 1;
  while (last < lines.length && !/^ {6}- /.test(lines[last])) last++;
  return [first, last];
}

/** What is wrong with the e2e job's parts, in words; empty when all is well. */
function problemsWithParts(text: string): string[] {
  const job = e2eJobLines(text);
  if (job.length === 0) return ["the workflow has no job named e2e"];
  const lines = job.map(code);
  const problems: string[] = [];

  // The matrix: `shard: [1, 2, 3]` on one line.
  const lists = lines.flatMap((line) => {
    const match = /^ {8}shard:\s*\[([^\]]*)\]\s*$/.exec(line);
    return match ? [match[1]] : [];
  });
  let parts: number[] = [];
  if (lists.length !== 1) {
    problems.push(
      "the matrix must have one line `shard: [1, 2, 3]` (numbers in square brackets on one line)",
    );
  } else {
    const items = lists[0].split(",").map((item) => item.trim());
    parts = items.map(Number);
    if (items.some((item) => !/^[1-9]\d*$/.test(item))) {
      problems.push(`the matrix lists something that is not a part number`);
    } else if (parts.some((part, index) => part !== index + 1)) {
      problems.push(
        `the matrix must list 1 to N in order with no gap and no repeat, it lists ${parts.join(", ")}`,
      );
    }
  }

  // The command: every call of `npm run e2e` in the job names its part and the total.
  const commands = lines.filter((line) => /\bnpm run e2e\b/.test(line));
  if (commands.length !== 1) {
    problems.push(
      `the job must call npm run e2e exactly once, it calls it ${commands.length} times`,
    );
  } else {
    const match = /--shard=\$\{\{\s*matrix\.shard\s*\}\}\/(\d+)\b/.exec(
      commands[0],
    );
    if (!match) {
      problems.push(`the command must pass --shard=${SHARD}/N to playwright`);
    } else if (Number(match[1]) !== parts.length) {
      problems.push(
        `the command's total is ${match[1]} but the matrix lists ${parts.length} parts`,
      );
    }
    // A condition on the step, or on the job, can skip a part without a failure.
    const [from, to] = stepRange(lines, lines.indexOf(commands[0]));
    const skipsStep = lines
      .slice(from, to)
      .some((line) =>
        /^ {6}- (if|continue-on-error):|^ {8}(if|continue-on-error):/.test(
          line,
        ),
      );
    const skipsJob = lines.some((line) =>
      /^ {4}(if|continue-on-error):/.test(line),
    );
    if (skipsStep || skipsJob) {
      problems.push(
        "the step that runs npm run e2e and its job must have no if: or continue-on-error: (a part could be skipped, or fail, without the check failing)",
      );
    }
  }

  // Another way to drop a part is to exclude it from the matrix.
  if (lines.some((line) => /^ {8}(exclude|include):/.test(line))) {
    problems.push("the matrix must not use exclude or include");
  }

  // One part failing must not cancel the others.
  if (!lines.some((line) => /^ {6}fail-fast:\s*false\s*$/.test(line))) {
    problems.push("strategy.fail-fast must be false");
  }

  // The job's name carries the part, so the three results can be told apart.
  const jobName = lines.find((line) => /^ {4}name:/.test(line));
  if (!jobName || !/\$\{\{\s*matrix\.shard\s*\}\}/.test(jobName)) {
    problems.push(`the job's name must carry ${SHARD}`);
  } else {
    // "part 2 of 3": the total in the name is the matrix's length.
    const of = /\bof (\d+)\b/.exec(jobName)?.[1];
    if (of !== undefined && Number(of) !== parts.length) {
      problems.push(
        `the job's name says "of ${of}" but the matrix lists ${parts.length} parts`,
      );
    }
  }

  // The report: two jobs may not upload an artifact of the same name.
  const uses = lines.findIndex((line) =>
    /uses:\s*actions\/upload-artifact@/.test(line),
  );
  if (uses < 0) {
    problems.push("the job has no upload-artifact step");
  } else {
    // That step's own lines.
    const [first, last] = stepRange(lines, uses);
    // Its `name:` under `with:` is one level deeper than the step's own keys.
    const name = lines
      .slice(first, last)
      .find((line) => /^ {10}name:/.test(line));
    if (!name || !/\$\{\{\s*matrix\.shard\s*\}\}/.test(name)) {
      problems.push(`the artifact's name must carry ${SHARD}`);
    }
  }

  return problems;
}

describe("the end-to-end job in .github/workflows/ci.yml", () => {
  it("runs the suite as parts that add up to all of it", () => {
    expect(problemsWithParts(WORKFLOW)).toEqual([]);
  });

  it("lists parts 1 to N and passes the same N to playwright", () => {
    const job = e2eJobLines(WORKFLOW).join("\n");
    const list = /shard:\s*\[([^\]]*)\]/.exec(job)?.[1] ?? "";
    const total = /--shard=\$\{\{\s*matrix\.shard\s*\}\}\/(\d+)/.exec(job)?.[1];
    expect(list.split(",").map((item) => Number(item))).toEqual(
      Array.from({ length: Number(total) }, (_, index) => index + 1),
    );
  });

  describe("the check itself", () => {
    // What the file says now, read from it: these tests follow the file when
    // the number of parts changes.
    const job = e2eJobLines(WORKFLOW).join("\n");
    const LIST = /shard: \[[^\]]*\]/.exec(job)?.[0] ?? "";
    const TOTAL = Number(
      /--shard=\$\{\{\s*matrix\.shard\s*\}\}\/(\d+)/.exec(job)?.[1],
    );
    const COMMAND = `npm run e2e -- --shard=${SHARD}/${TOTAL}`;
    const NAME = `part ${SHARD} of ${TOTAL}`;
    const list = (count: number) =>
      `shard: [${Array.from({ length: count }, (_, i) => i + 1).join(", ")}]`;

    const broken = (from: string | RegExp, to: string): string[] => {
      const text = WORKFLOW.replace(from, to);
      expect(text, "the edit changed the workflow text").not.toBe(WORKFLOW);
      return problemsWithParts(text);
    };

    it("reads the parts and the total out of the file", () => {
      expect(LIST).toMatch(/^shard: \[1, 2/);
      expect(TOTAL).toBeGreaterThanOrEqual(2);
      expect(WORKFLOW).toContain(COMMAND);
      expect(WORKFLOW).toContain(NAME);
    });

    it("accepts one more part when the matrix, the command and the name agree", () => {
      const text = WORKFLOW.replace(LIST, list(TOTAL + 1))
        .replace(COMMAND, `npm run e2e -- --shard=${SHARD}/${TOTAL + 1}`)
        .replace(NAME, `part ${SHARD} of ${TOTAL + 1}`);
      expect(text).not.toBe(WORKFLOW);
      expect(problemsWithParts(text)).toEqual([]);
    });

    it("fails when a part is missing from the matrix", () => {
      const problems = broken(LIST, list(TOTAL - 1));
      expect(problems.join("\n")).toMatch(
        new RegExp(`total is ${TOTAL} but the matrix lists ${TOTAL - 1}`),
      );
    });

    it("fails when the matrix has more parts than the command's total", () => {
      const problems = broken(LIST, list(TOTAL + 1));
      expect(problems.join("\n")).toMatch(
        new RegExp(`total is ${TOTAL} but the matrix lists ${TOTAL + 1}`),
      );
    });

    it("fails when the total is changed and the matrix is not", () => {
      const problems = broken(
        COMMAND,
        `npm run e2e -- --shard=${SHARD}/${TOTAL + 1}`,
      );
      expect(problems.join("\n")).toMatch(
        new RegExp(`total is ${TOTAL + 1} but the matrix lists ${TOTAL}`),
      );
    });

    it("fails when the job's name says another total than the matrix", () => {
      const problems = broken(NAME, `part ${SHARD} of ${TOTAL + 1}`);
      expect(problems.join("\n")).toMatch(
        new RegExp(`says "of ${TOTAL + 1}" but the matrix lists ${TOTAL}`),
      );
    });

    it("fails when the list has a gap, a repeat or does not start at 1", () => {
      for (const bad of ["[1, 3]", "[1, 2, 2]", "[0, 1, 2]", "[2, 3]"]) {
        expect(broken(LIST, `shard: ${bad}`)).not.toEqual([]);
      }
    });

    it("fails when the matrix is written any other way", () => {
      const problems = broken(
        LIST,
        `shard:\n${Array.from({ length: TOTAL }, (_, i) => `          - ${i + 1}`).join("\n")}`,
      );
      expect(problems.join("\n")).toMatch(/one line `shard:/);
    });

    it("fails when the matrix excludes a part", () => {
      const problems = broken(
        LIST,
        `${LIST}\n        exclude:\n          - shard: ${TOTAL}`,
      );
      expect(problems.join("\n")).toMatch(/exclude or include/);
    });

    it("fails when fail-fast is on or missing", () => {
      expect(broken("fail-fast: false", "fail-fast: true").join()).toMatch(
        /fail-fast/,
      );
      expect(
        broken(
          / {6}# One part failing[^\n]*\n {6}fail-fast: false\n/,
          "",
        ).join(),
      ).toMatch(/fail-fast/);
    });

    it("fails when the command does not name its part", () => {
      expect(broken(COMMAND, "npm run e2e").join()).toMatch(
        /must pass --shard/,
      );
    });

    it("fails when a condition can skip the step that runs a part", () => {
      const step = `      - run: ${COMMAND}`;
      expect(WORKFLOW).toContain(step);
      for (const text of [
        `      - if: matrix.shard != ${TOTAL}\n        run: ${COMMAND}`,
        `${step}\n        if: matrix.shard != ${TOTAL}`,
        `${step}\n        continue-on-error: true`,
      ]) {
        expect(broken(step, text).join()).toMatch(
          /no if: or continue-on-error:/,
        );
      }
    });

    it("fails when a condition can skip the whole job", () => {
      for (const key of ["if: matrix.shard != 1", "continue-on-error: true"]) {
        expect(
          broken("    strategy:", `    ${key}\n    strategy:`).join(),
        ).toMatch(/no if: or continue-on-error:/);
      }
    });

    it("fails when the artifact's name does not carry the part", () => {
      expect(
        broken(
          `name: playwright-report-${SHARD}`,
          "name: playwright-report",
        ).join(),
      ).toMatch(/artifact's name/);
    });

    it("fails when the job's name does not carry the part", () => {
      expect(broken(NAME, "part").join()).toMatch(/job's name/);
    });

    it("is not fooled by a comment that holds the right words", () => {
      const text = WORKFLOW.replace(
        LIST,
        `${list(TOTAL - 1)}\n        # ${LIST}`,
      );
      expect(problemsWithParts(text).join()).toMatch(
        new RegExp(`lists ${TOTAL - 1}`),
      );
    });
  });
});
