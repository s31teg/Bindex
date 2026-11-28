import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Builds the bundle with the exact esbuild command of `npm run build:scripts`
 * (only the output path differs), then runs it with plain `node`, outside
 * Next.js and with the native modules made unloadable.
 */

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
let dir: string;
let bundle: string;
let blocker: string;

function buildCommand(): string[] {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const script: string = pkg.scripts["build:scripts"];
  const command = script
    .split("&&")
    .map((part) => part.trim())
    .find((part) => part.includes("scripts/cli.ts"));
  if (!command) throw new Error("build:scripts does not build scripts/cli.ts");
  return command.split(/\s+/);
}

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "bindex-cli-"));
  bundle = path.join(dir, "cli.cjs");
  // Makes require("sharp") and zxing-wasm throw, as if they were not installed.
  blocker = path.join(dir, "block-native.cjs");
  writeFileSync(
    blocker,
    `const Module = require("node:module");
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === "sharp" || request.startsWith("zxing-wasm")) {
    throw new Error("BLOCKED native module " + request);
  }
  return load.call(this, request, ...rest);
};
`,
  );
  const [binary, ...args] = buildCommand();
  expect(binary).toBe("esbuild");
  const rewritten = args.map((arg) =>
    arg.startsWith("--outfile=") ? `--outfile=${bundle}` : arg,
  );
  execFileSync(path.join(ROOT, "node_modules", ".bin", "esbuild"), rewritten, {
    cwd: ROOT,
    stdio: "pipe",
  });
}, 60_000);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function run(args: string[], env: Record<string, string> = {}) {
  return spawnSync(process.execPath, ["--require", blocker, bundle, ...args], {
    cwd: dir,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH ?? "",
      ...env,
    } as unknown as NodeJS.ProcessEnv,
    timeout: 30_000,
  });
}

describe("dist/cli.cjs", () => {
  it("the build script bundles scripts/cli.ts with the react-server condition and native modules external", () => {
    const args = buildCommand();
    expect(args).toContain("--bundle");
    expect(args).toContain("--conditions=react-server");
    expect(args).toContain("--external:sharp");
    expect(args).toContain("--external:pg-native");
    expect(args).toContain("--outfile=dist/cli.cjs");
  });

  it("runs outside Next.js: --help prints the commands and exits 0", () => {
    const result = run(["--help"]);
    expect(result.status).toBe(0);
    for (const command of [
      "reset-password",
      "setup-code",
      "housekeeping",
      "seed-demo",
    ]) {
      expect(result.stdout).toContain(command);
    }
  });

  it("does not load a native module for the commands other than housekeeping", () => {
    // No DATABASE_URL: the command gets as far as opening the database, which
    // fails with a clear message, and never as far as a native module.
    for (const args of [
      ["setup-code"],
      ["seed-demo"],
      ["reset-password", "x"],
    ]) {
      const result = run(args, { DATABASE_URL: "" });
      expect(result.stderr).not.toContain("BLOCKED");
      expect(result.status).not.toBe(0);
    }
  });

  it("reports a missing DATABASE_URL clearly and exits 1", () => {
    const result = run(["setup-code"], { DATABASE_URL: "" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DATABASE_URL");
  });

  it("an unknown command exits 2 and prints the usage", () => {
    const result = run(["nope"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Unknown command "nope"');
  });

  it("loads the photo libraries only for housekeeping", () => {
    const result = run(["housekeeping"], {
      DATABASE_URL: "postgres://bindex@127.0.0.1:1/none",
    });
    // Blocked here on purpose: this is the one command that needs sharp.
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("BLOCKED native module sharp");
  });
});
